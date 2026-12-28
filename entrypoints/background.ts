import { cleanProductKeyword } from '../src/core/deals';
import { applyCrossSiteDeduplication, normalizeRawItem } from '../src/core/normalize';
import { computeSiteStats } from '../src/core/stats';
import type { ExtensionMessage, PriceSnapshot, SearchMode, SearchQuery, SearchSessionRecord, SiteKey, SiteRunStatus } from '../src/core/types';
import { SITE_ADAPTERS } from '../src/sites';
import { db, purgeOldSessionItems } from '../src/storage/db';
import {
  clearSiteBlocked,
  getBlockedSitesToday,
  getUserPreferences,
  markSiteBlockedToday,
} from '../src/storage/settings';

interface TabSessionEntry {
  sessionId: string;
  queryId: string;
  site: SiteKey;
  mode: SearchMode;
  createdAt: number;
}

const SESSION_MAP_KEY = 'tab_session_map';
const LAST_OPEN_KEY = 'last_site_open_at';
const CONTEXT_MENU_ID = 'pce-search-selection';
const PENDING_SEARCH_KEY = 'pending_context_search';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomJitter(minMs: number, maxMs: number): number {
  return Math.floor(minMs + Math.random() * (maxMs - minMs));
}

async function getTabSessionMap(): Promise<Record<string, TabSessionEntry>> {
  const res = await browser.storage.session.get(SESSION_MAP_KEY);
  return (res[SESSION_MAP_KEY] as Record<string, TabSessionEntry>) ?? {};
}

async function setTabSessionEntry(tabId: number, entry: TabSessionEntry): Promise<void> {
  const map = await getTabSessionMap();
  map[String(tabId)] = entry;
  await browser.storage.session.set({ [SESSION_MAP_KEY]: map });
}

async function getLastOpenMap(): Promise<Partial<Record<SiteKey, number>>> {
  const res = await browser.storage.session.get(LAST_OPEN_KEY);
  return (res[LAST_OPEN_KEY] as Partial<Record<SiteKey, number>>) ?? {};
}

async function setLastOpen(site: SiteKey, ts: number): Promise<void> {
  const map = await getLastOpenMap();
  map[site] = ts;
  await browser.storage.session.set({ [LAST_OPEN_KEY]: map });
}

function notifySessionUpdated(sessionId: string): void {
  const msg: ExtensionMessage = {
    type: 'SESSION_UPDATED',
    sessionId,
    updatedAt: Date.now(),
  };
  browser.runtime.sendMessage(msg).catch(() => {
    // Side panel might be closed.
  });
}

async function handleSearchStart(
  query: SearchQuery,
  sites: SiteKey[],
  modes: SearchMode[],
  openInBackground: boolean,
): Promise<{ sessionId: string }> {
  const sessionId = crypto.randomUUID();
  const now = Date.now();
  await db.search_queries.put({ ...query, lastRunAt: now });
  await purgeOldSessionItems(30);

  const blocked = await getBlockedSitesToday();
  const siteStatuses: Record<string, SiteRunStatus> = {};
  const siteUrls: Record<string, string> = {};

  interface OpenTask {
    key: string;
    site: SiteKey;
    mode: SearchMode;
    url: string;
  }
  const tasks: OpenTask[] = [];

  for (const site of sites) {
    for (const mode of modes) {
      const key = `${site}:${mode}`;
      const url = SITE_ADAPTERS[site].buildSearchUrl(query, mode);
      if (!url) {
        siteStatuses[key] = 'unsupported';
        continue;
      }
      siteUrls[key] = url;
      if (blocked[site]) {
        siteStatuses[key] = 'skipped_blocked_today';
        continue;
      }
      siteStatuses[key] = 'queued';
      tasks.push({ key, site, mode, url });
    }
  }

  const sessionRecord: SearchSessionRecord = {
    sessionId,
    queryId: query.id,
    keyword: query.keyword,
    startedAt: now,
    siteStatuses,
    siteUrls,
  };
  await db.search_sessions.put(sessionRecord);
  notifySessionUpdated(sessionId);

  (async () => {
    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      if (i > 0) {
        await sleep(randomJitter(800, 1500));
      }
      const lastMap = await getLastOpenMap();
      const elapsed = Date.now() - (lastMap[task.site] ?? 0);
      if (elapsed < 10_000) {
        await sleep(10_000 - elapsed);
      }

      const current = await db.search_sessions.get(sessionId);
      if (!current) return;
      await updateSessionSiteStatus(sessionId, task.key, 'opening', true);

      const tab = await browser.tabs.create({
        url: task.url,
        active: !openInBackground && i === 0,
      });
      await setLastOpen(task.site, Date.now());

      if (tab.id !== undefined) {
        await setTabSessionEntry(tab.id, {
          sessionId,
          queryId: query.id,
          site: task.site,
          mode: task.mode,
          createdAt: Date.now(),
        });
      }

      await updateSessionSiteStatus(sessionId, task.key, 'parsing', true);
    }
  })().catch(() => {
    // Non-fatal tab opening failure.
  });

  return { sessionId };
}

const TERMINAL_SITE_STATUSES = new Set<SiteStatus>(['ready', 'empty', 'blocked', 'parse_failed']);

async function updateSessionSiteStatus(
  sessionId: string,
  statusKey: string,
  nextStatus: SiteStatus,
  onlyIfNotTerminal = false,
): Promise<boolean> {
  let changed = false;
  await db.transaction('rw', db.search_sessions, async () => {
    const fresh = await db.search_sessions.get(sessionId);
    if (!fresh) return;
    const prev = fresh.siteStatuses[statusKey];
    if (onlyIfNotTerminal && prev && TERMINAL_SITE_STATUSES.has(prev)) {
      return;
    }
    if (prev === nextStatus) return;
    fresh.siteStatuses[statusKey] = nextStatus;
    await db.search_sessions.put(fresh);
    changed = true;
  });
  if (changed) {
    notifySessionUpdated(sessionId);
  }
  return changed;
}

async function handlePageParsed(
  msg: Extract<ExtensionMessage, { type: 'PAGE_PARSED' }>,
  senderTabId?: number,
): Promise<void> {
  if (msg.pageStatus === 'blocked') {
    await markSiteBlockedToday(msg.site);
  }

  const tabMap = await getTabSessionMap();
  let sessionEntry = senderTabId !== undefined ? tabMap[String(senderTabId)] : undefined;

  if (!sessionEntry) {
    const latestSession = await db.search_sessions.orderBy('startedAt').last();
    if (!latestSession) return;
    sessionEntry = {
      sessionId: latestSession.sessionId,
      queryId: latestSession.queryId,
      site: msg.site,
      mode: msg.mode,
      createdAt: Date.now(),
    };
  }

  const session = await db.search_sessions.get(sessionEntry.sessionId);
  const query = await db.search_queries.get(sessionEntry.queryId);
  if (!session || !query) return;

  const statusKey = `${msg.site}:${sessionEntry.mode}`;
  if (msg.pageStatus === 'blocked') {
    await updateSessionSiteStatus(session.sessionId, statusKey, 'blocked');
    return;
  }

  if (msg.pageStatus === 'empty') {
    await updateSessionSiteStatus(session.sessionId, statusKey, 'empty');
    return;
  }

  const { items, detectedTotalCount } = msg.parseResult;
  if ((detectedTotalCount ?? 0) > 0 && items.length === 0) {
    await updateSessionSiteStatus(session.sessionId, statusKey, 'parse_failed');
    return;
  }

  const now = Date.now();
  const normalized = items.map((raw) =>
    normalizeRawItem(raw, session.sessionId, query, now),
  );
  await db.session_items.bulkPut(normalized);

  const allSessionItems = await db.session_items
    .where('sessionId')
    .equals(session.sessionId)
    .toArray();
  const deduped = applyCrossSiteDeduplication(allSessionItems);
  await db.session_items.bulkPut(deduped);

  const stats = computeSiteStats(deduped, msg.site, sessionEntry.mode);
  const dayBucket = new Date(now).toISOString().slice(0, 10);
  const snapshot: PriceSnapshot = {
    id: `${query.id}:${msg.site}:${sessionEntry.mode}:all_valid:${dayBucket}`,
    queryId: query.id,
    site: msg.site,
    mode: sessionEntry.mode,
    condition: 'all_valid',
    minTotalJpy: stats.minTotalJpy,
    medianTotalJpy: stats.medianTotalJpy,
    p25TotalJpy: stats.p25TotalJpy,
    p75TotalJpy: stats.p75TotalJpy,
    sampleCount: stats.sampleCount,
    isReferenceOnly: stats.isReferenceOnly,
    capturedAt: now,
  };
  await db.price_snapshots.put(snapshot);

  await updateSessionSiteStatus(session.sessionId, statusKey, 'ready');

  if (senderTabId !== undefined && tabMap[String(senderTabId)]) {
    const prefs = await getUserPreferences();
    if (prefs.autoCloseSearchTabs) {
      browser.tabs.remove(senderTabId).catch(() => {});
    }
  }
}

async function closeSearchTabs(sessionId?: string): Promise<number> {
  const map = await getTabSessionMap();
  const targetIds: number[] = [];
  const nextMap: Record<string, TabSessionEntry> = {};
  for (const [k, entry] of Object.entries(map)) {
    if (!sessionId || entry.sessionId === sessionId) {
      const id = Number(k);
      if (Number.isFinite(id)) targetIds.push(id);
    } else {
      nextMap[k] = entry;
    }
  }
  await browser.storage.session.set({ [SESSION_MAP_KEY]: nextMap });
  if (targetIds.length > 0) {
    await browser.tabs.remove(targetIds).catch(() => {});
  }
  return targetIds.length;
}

async function getActiveTabInfo(): Promise<{ title: string; cleanedKeyword: string; url: string }> {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  const title = tab?.title ?? '';
  const url = tab?.url ?? '';
  return {
    title,
    cleanedKeyword: cleanProductKeyword(title),
    url,
  };
}

export default defineBackground(() => {
  const chromeGlobal = (globalThis as { chrome?: { sidePanel?: { setPanelBehavior?: (opts: { openPanelOnActionClick: boolean }) => Promise<void> } } }).chrome;
  chromeGlobal?.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

  interface MinimalContextMenus {
    removeAll: (cb?: () => void) => void;
    create: (opts: { id: string; title: string; contexts: string[] }) => void;
    onClicked: {
      addListener: (cb: (info: { menuItemId?: string | number; selectionText?: string }, tab?: { windowId?: number }) => void) => void;
    };
  }
  const ctxMenus = (globalThis as { chrome?: { contextMenus?: MinimalContextMenus } }).chrome?.contextMenus;
  if (ctxMenus) {
    browser.runtime.onInstalled.addListener(() => {
      ctxMenus.removeAll(() => {
        ctxMenus.create({
          id: CONTEXT_MENU_ID,
          title: '横断価格チェックで「%s」を検索',
          contexts: ['selection'],
        });
      });
    });
    ctxMenus.onClicked.addListener((info, tab) => {
      if (info.menuItemId !== CONTEXT_MENU_ID) return;
      const raw = (info.selectionText ?? '').trim();
      if (!raw) return;
      const cleaned = cleanProductKeyword(raw) || raw;
      browser.storage.session.set({ [PENDING_SEARCH_KEY]: { keyword: cleaned, ts: Date.now() } }).catch(() => {});
      const sp = (globalThis as { chrome?: { sidePanel?: { open?: (opts: { windowId?: number }) => Promise<void> } } }).chrome?.sidePanel;
      if (sp?.open && tab?.windowId !== undefined) {
        sp.open({ windowId: tab.windowId }).catch(() => {});
      }
      const msg: ExtensionMessage = { type: 'CONTEXT_SEARCH', keyword: cleaned };
      browser.runtime.sendMessage(msg).catch(() => {});
    });
  }

  browser.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
    if (message.type === 'SEARCH_START') {
      handleSearchStart(
        message.query,
        message.sites,
        message.modes,
        message.openInBackground,
      )
        .then((res) => sendResponse(res))
        .catch((err) => sendResponse({ error: String(err) }));
      return true;
    }
    if (message.type === 'PAGE_PARSED') {
      handlePageParsed(message, sender.tab?.id).catch(() => {});
      return false;
    }
    if (message.type === 'SITE_BLOCKED_RESET') {
      clearSiteBlocked(message.site).catch(() => {});
      return false;
    }
    if (message.type === 'CLOSE_SEARCH_TABS') {
      closeSearchTabs(message.sessionId)
        .then((closed) => sendResponse({ closed }))
        .catch((err) => sendResponse({ error: String(err) }));
      return true;
    }
    if (message.type === 'GET_ACTIVE_TAB_INFO') {
      getActiveTabInfo()
        .then((info) => sendResponse(info))
        .catch((err) => sendResponse({ error: String(err) }));
      return true;
    }
    return false;
  });
});
