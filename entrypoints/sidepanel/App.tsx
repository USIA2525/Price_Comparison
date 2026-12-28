import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildPriceHistogram,
  computeEffectivePrice,
  computeResaleNet,
  computeSupplyDemand,
  evaluateDeal,
  extractClickableTokens,
  formatMarketReportMarkdown,
  type HistogramBin,
} from '../../src/core/deals';
import { evaluateFilterFlags, isItemExcluded, parseExcludeInput } from '../../src/core/filter';
import { SEARCH_PRESETS, type SearchPreset } from '../../src/core/presets';
import { computePreviousMinDiff } from '../../src/core/price-diff';
import { computeSiteStats } from '../../src/core/stats';
import {
  type ConditionFilter,
  type ConditionNormalized,
  type ExtensionMessage,
  type ItemFlag,
  type NormalizedItem,
  type PriceSnapshot,
  type SearchMode,
  type SearchQuery,
  type SearchSessionRecord,
  SITE_LABELS,
  type SiteKey,
  type SiteRunStatus,
  type UserPreferences,
} from '../../src/core/types';
import { db } from '../../src/storage/db';
import {
  DEFAULT_USER_PREFERENCES,
  getUserPreferences,
  saveUserPreferences,
} from '../../src/storage/settings';
import { BasketPanel } from '../../src/ui/BasketPanel';
import { PriceHistoryChart } from '../../src/ui/PriceHistoryChart';
import { SettingsPanel } from '../../src/ui/SettingsPanel';
import { WatchDashboard } from '../../src/ui/WatchDashboard';

const ALL_SITES: SiteKey[] = [
  'mercari',
  'yahoo_auctions',
  'yahoo_fleamarket',
  'amazon',
  'rakuten',
  'yahoo_shopping',
  'surugaya',
  'lashinbang',
  'janpara',
  'pc_koubou',
  'dospara',
  'melonbooks',
];

const DYNAMIC_FILTER_FLAGS: ItemFlag[] = [
  'model_mismatch',
  'variant_mismatch',
  'excluded_by_rule',
];

type ModeSelection = 'active' | 'sold' | 'both';
type SortOrder = 'price_asc' | 'price_desc' | 'site';
type MainTab = 'search' | 'watch' | 'basket';

const STATUS_LABELS: Record<SiteRunStatus, string> = {
  queued: '待機中',
  opening: '開いています',
  parsing: '解析中',
  ready: '完了',
  empty: '0件',
  parse_failed: '解析失敗',
  blocked: 'ブロック停止',
  skipped_blocked_today: '本日スキップ',
  unsupported: '対象外',
};

const CONDITION_LABELS: Record<ConditionFilter, string> = {
  all: 'すべて',
  new: '新品のみ',
  used: '中古のみ',
};

function formatYen(value: number | null): string {
  if (value === null) return '-';
  return `¥${value.toLocaleString('ja-JP')}`;
}

function parseOptionalNumber(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function matchesConditionFilter(
  cond: ConditionNormalized,
  filter: ConditionFilter,
): boolean {
  if (filter === 'all') return true;
  if (filter === 'new') return cond === 'new';
  return cond === 'used' || cond === 'like_new' || cond === 'junk';
}

function downloadCsv(filename: string, items: NormalizedItem[]): void {
  const header = [
    'サイト',
    'モード',
    '状態',
    '販売形式',
    '価格(円)',
    '即決価格(円)',
    '送料(円)',
    '合計(円)',
    'タイトル',
    'URL',
  ];
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const rows = items.map((i) =>
    [
      SITE_LABELS[i.site],
      i.mode === 'active' ? '出品中' : '売切・落札',
      i.condition,
      i.listingFormat === 'auction' ? 'オークション' : '定額',
      i.priceJpy,
      i.buyoutPriceJpy ?? '',
      i.shippingJpy ?? '',
      i.totalJpy ?? i.priceJpy,
      i.title,
      i.url,
    ]
      .map(esc)
      .join(','),
  );
  const bom = '﻿';
  const blob = new Blob([bom + [header.join(','), ...rows].join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export default function App() {
  const [mainTab, setMainTab] = useState<MainTab>('search');
  const [keyword, setKeyword] = useState('');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [targetPrice, setTargetPrice] = useState('');
  const [conditionFilter, setConditionFilter] = useState<ConditionFilter>('all');
  const [excludeInput, setExcludeInput] = useState('');
  const [freeShippingOnly, setFreeShippingOnly] = useState(false);
  const [strictModelMatch, setStrictModelMatch] = useState(true);
  const [excludePcBundle, setExcludePcBundle] = useState(true);
  const [includeR18, setIncludeR18] = useState(false);
  const [selectedSites, setSelectedSites] = useState<SiteKey[]>(ALL_SITES);
  const [activePresetId, setActivePresetId] = useState<string>('all');
  const [modeSelect, setModeSelect] = useState<ModeSelection>('active');
  const [viewMode, setViewMode] = useState<SearchMode>('active');
  const [siteFilter, setSiteFilter] = useState<SiteKey | 'all'>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('price_asc');
  const [fixedOnly, setFixedOnly] = useState(false);
  const [instantBuyOnly, setInstantBuyOnly] = useState(false);
  const [tokenExcludeMode, setTokenExcludeMode] = useState(false);
  const [histRange, setHistRange] = useState<{ min: number; max: number } | null>(null);
  const [showExcluded, setShowExcluded] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [session, setSession] = useState<SearchSessionRecord | null>(null);
  const [items, setItems] = useState<NormalizedItem[]>([]);
  const [snapshots, setSnapshots] = useState<PriceSnapshot[]>([]);
  const [savedQueries, setSavedQueries] = useState<SearchQuery[]>([]);

  const flashToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 2600);
  }, []);

  const loadSavedQueries = useCallback(async () => {
    const all = await db.search_queries.orderBy('lastRunAt').reverse().limit(25).toArray();
    all.sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.lastRunAt - a.lastRunAt);
    setSavedQueries(all);
  }, []);

  const loadSessionData = useCallback(
    async (sessionId: string) => {
      const [sess, list] = await Promise.all([
        db.search_sessions.get(sessionId),
        db.session_items.where('sessionId').equals(sessionId).toArray(),
      ]);
      if (sess) {
        setSession(sess);
        const snaps = await db.price_snapshots
          .where('[queryId+site+mode]')
          .between([sess.queryId, '', ''], [sess.queryId, '￿', '￿'])
          .toArray();
        setSnapshots(snaps);
      }
      setItems(list);
      await loadSavedQueries();
    },
    [loadSavedQueries],
  );

  const runSearchWithQuery = useCallback(
    async (query: SearchQuery, sites: SiteKey[], modes: SearchMode[]) => {
      if (modes.length === 1 && modes[0]) setViewMode(modes[0]);
      setSiteFilter('all');
      setHistRange(null);
      setMainTab('search');

      const msg: ExtensionMessage = {
        type: 'SEARCH_START',
        query,
        sites,
        modes,
        openInBackground: true,
      };
      const res = (await browser.runtime.sendMessage(msg)) as { sessionId?: string };
      if (res?.sessionId) {
        await loadSessionData(res.sessionId);
      }
    },
    [loadSessionData],
  );

  useEffect(() => {
    getUserPreferences().then(setPrefs).catch(() => {});
    loadSavedQueries().catch(() => {});
    db.search_sessions
      .orderBy('startedAt')
      .last()
      .then((latest) => {
        if (latest) loadSessionData(latest.sessionId);
      })
      .catch(() => {});

    // Check pending context-menu search
    browser.storage.session
      .get('pending_context_search')
      .then((res) => {
        const pending = res['pending_context_search'] as { keyword?: string; ts?: number } | undefined;
        if (pending?.keyword && Date.now() - (pending.ts ?? 0) < 15_000) {
          setKeyword(pending.keyword);
          browser.storage.session.remove('pending_context_search').catch(() => {});
          flashToast(`右クリック選択語をセット: ${pending.keyword}`);
        }
      })
      .catch(() => {});

    const listener = (msg: ExtensionMessage) => {
      if (msg.type === 'SESSION_UPDATED') {
        loadSessionData(msg.sessionId);
      } else if (msg.type === 'CONTEXT_SEARCH' && msg.keyword) {
        setMainTab('search');
        setKeyword(msg.keyword);
        flashToast(`右クリック選択語をセット: ${msg.keyword}`);
      }
    };
    browser.runtime.onMessage.addListener(listener);
    return () => browser.runtime.onMessage.removeListener(listener);
  }, [loadSavedQueries, loadSessionData, flashToast]);

  const toggleSite = (site: SiteKey) => {
    setActivePresetId('custom');
    setSelectedSites((prev) =>
      prev.includes(site) ? prev.filter((s) => s !== site) : [...prev, site],
    );
  };

  const applyPreset = (preset: SearchPreset) => {
    setActivePresetId(preset.id);
    setSelectedSites(preset.sites);
    setStrictModelMatch(preset.strictModelMatch);
    setExcludePcBundle(preset.excludePcBundle);
    setExcludeInput(preset.excludeKeywords.join(' '));
    flashToast(`プリセット適用: ${preset.label}`);
  };

  const handleGrabActiveTab = async () => {
    try {
      const info = (await browser.runtime.sendMessage({
        type: 'GET_ACTIVE_TAB_INFO',
      })) as { cleanedKeyword?: string; title?: string };
      if (info?.cleanedKeyword) {
        setKeyword(info.cleanedKeyword);
        flashToast(`閲覧中ページから取得: ${info.cleanedKeyword}`);
      } else {
        flashToast('ページタイトルから商品名を取得できませんでした');
      }
    } catch {
      flashToast('アクティブタブの取得に失敗しました');
    }
  };

  const handleCloseSearchTabs = async () => {
    try {
      const res = (await browser.runtime.sendMessage({
        type: 'CLOSE_SEARCH_TABS',
        sessionId: session?.sessionId,
      })) as { closed?: number };
      flashToast(`検索タブを ${res?.closed ?? 0} 件閉じました`);
    } catch {
      flashToast('タブのクローズに失敗しました');
    }
  };

  const applySavedQuery = async (q: SearchQuery) => {
    setKeyword(q.keyword);
    setPriceMin(q.priceMin !== null ? String(q.priceMin) : '');
    setPriceMax(q.priceMax !== null ? String(q.priceMax) : '');
    setTargetPrice(q.targetPriceJpy ? String(q.targetPriceJpy) : '');
    setConditionFilter(q.conditionFilter ?? 'all');
    setExcludeInput(q.excludeKeywords.join(' '));
    setFreeShippingOnly(q.freeShippingOnly);
    setStrictModelMatch(q.strictModelMatch);
    setExcludePcBundle(q.excludePcBundle);
    setIncludeR18(Boolean(q.includeR18));
    setSiteFilter('all');
    setHistRange(null);
    setMainTab('search');

    const latestSess = await db.search_sessions
      .where('queryId')
      .equals(q.id)
      .sortBy('startedAt');
    const lastSess = latestSess[latestSess.length - 1];
    if (lastSess) {
      await loadSessionData(lastSess.sessionId);
    }
  };

  const togglePinQuery = async (q: SearchQuery, e: React.MouseEvent) => {
    e.stopPropagation();
    await db.search_queries.update(q.id, { isPinned: !q.isPinned });
    await loadSavedQueries();
  };

  const deleteSavedQuery = async (q: SearchQuery, e: React.MouseEvent) => {
    e.stopPropagation();
    await db.search_queries.delete(q.id);
    await loadSavedQueries();
  };

  const handleStartSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = keyword.trim();
    if (!trimmed || selectedSites.length === 0) return;

    const queryId = `q:${trimmed.toLowerCase()}:${conditionFilter}${includeR18 ? ':r18' : ''}`;
    const existing = await db.search_queries.get(queryId);
    const query: SearchQuery = {
      id: queryId,
      keyword: trimmed,
      priceMin: parseOptionalNumber(priceMin),
      priceMax: parseOptionalNumber(priceMax),
      targetPriceJpy: parseOptionalNumber(targetPrice),
      includeR18,
      conditionFilter,
      freeShippingOnly,
      excludeKeywords: parseExcludeInput(excludeInput),
      strictModelMatch,
      excludePcBundle,
      isPinned: existing?.isPinned ?? false,
      createdAt: existing?.createdAt ?? Date.now(),
      lastRunAt: Date.now(),
    };

    const modes: SearchMode[] =
      modeSelect === 'both' ? ['active', 'sold'] : [modeSelect];
    await runSearchWithQuery(query, selectedSites, modes);
  };

  const addExcludeToken = (token: string) => {
    const existing = parseExcludeInput(excludeInput);
    if (existing.includes(token.toLowerCase())) return;
    setExcludeInput((prev) => (prev.trim() ? `${prev.trim()} ${token}` : token));
    flashToast(`除外ワードに追加: ${token}`);
  };

  const toggleEffectivePriceQuick = async () => {
    const next = { ...prefs, useEffectivePrice: !prefs.useEffectivePrice };
    setPrefs(next);
    await saveUserPreferences(next);
  };

  const targetPriceNum = useMemo(() => parseOptionalNumber(targetPrice), [targetPrice]);

  const liveItems = useMemo(() => {
    const minVal = parseOptionalNumber(priceMin);
    const maxVal = parseOptionalNumber(priceMax);
    const filterQuery = {
      keyword: session?.keyword ?? keyword,
      excludeKeywords: parseExcludeInput(excludeInput),
      strictModelMatch,
      excludePcBundle,
    };

    return items.map((item) => {
      const baseFlags = item.flags.filter((f) => !DYNAMIC_FILTER_FLAGS.includes(f));
      const dynamicFlags = evaluateFilterFlags(item.title, filterQuery);
      const effectivePrice = computeEffectivePrice(item, prefs.pointRates, prefs.useEffectivePrice);
      const outOfRange =
        (minVal !== null && effectivePrice < minVal) ||
        (maxVal !== null && effectivePrice > maxVal);
      const condMismatch = !matchesConditionFilter(item.condition, conditionFilter);
      if ((outOfRange || condMismatch) && !dynamicFlags.includes('excluded_by_rule')) {
        dynamicFlags.push('excluded_by_rule');
      }
      return {
        ...item,
        flags: Array.from(new Set([...baseFlags, ...dynamicFlags])),
      };
    });
  }, [
    items,
    session?.keyword,
    keyword,
    priceMin,
    priceMax,
    conditionFilter,
    excludeInput,
    strictModelMatch,
    excludePcBundle,
    prefs.pointRates,
    prefs.useEffectivePrice,
  ]);

  const statsList = useMemo(
    () => selectedSites.map((s) => computeSiteStats(liveItems, s, viewMode)),
    [liveItems, selectedSites, viewMode],
  );

  const activeStatsAll = useMemo(
    () => ALL_SITES.map((s) => computeSiteStats(liveItems, s, 'active')),
    [liveItems],
  );

  const soldStatsAll = useMemo(
    () => ALL_SITES.map((s) => computeSiteStats(liveItems, s, 'sold')),
    [liveItems],
  );

  // Global active & sold medians for deal badges
  const globalActiveMedian = useMemo(() => {
    const vals = liveItems
      .filter((i) => i.mode === 'active' && !isItemExcluded(i.flags))
      .map((i) => computeEffectivePrice(i, prefs.pointRates, prefs.useEffectivePrice))
      .sort((a, b) => a - b);
    if (vals.length === 0) return null;
    return vals[Math.floor(vals.length / 2)] ?? null;
  }, [liveItems, prefs.pointRates, prefs.useEffectivePrice]);

  const globalSoldMedian = useMemo(() => {
    const vals = liveItems
      .filter((i) => i.mode === 'sold' && !isItemExcluded(i.flags))
      .map((i) => i.totalJpy ?? i.priceJpy)
      .sort((a, b) => a - b);
    if (vals.length > 0) return vals[Math.floor(vals.length / 2)] ?? null;
    const snapVals = snapshots
      .filter((s) => s.mode === 'sold' && s.medianTotalJpy !== null)
      .map((s) => s.medianTotalJpy as number)
      .sort((a, b) => a - b);
    return snapVals.length > 0 ? (snapVals[Math.floor(snapVals.length / 2)] ?? null) : null;
  }, [liveItems, snapshots]);

  const supplyDemand = useMemo(() => {
    const activeCount = liveItems.filter((i) => i.mode === 'active' && !isItemExcluded(i.flags)).length;
    const soldCount = liveItems.filter((i) => i.mode === 'sold' && !isItemExcluded(i.flags)).length;
    return computeSupplyDemand(activeCount, soldCount);
  }, [liveItems]);

  const resaleNetJpy = useMemo(
    () => computeResaleNet(globalSoldMedian, prefs.resaleFeePct, prefs.resaleShippingJpy),
    [globalSoldMedian, prefs.resaleFeePct, prefs.resaleShippingJpy],
  );

  const prevMinDiffMap = useMemo(() => {
    const map = new Map<SiteKey, number>();
    for (const st of statsList) {
      const diff = computePreviousMinDiff(snapshots, st.site, viewMode, st.minTotalJpy);
      if (diff) map.set(st.site, diff.diffJpy);
    }
    return map;
  }, [snapshots, statsList, viewMode]);

  const siteCounts = useMemo(() => {
    const counts = new Map<SiteKey, number>();
    for (const item of liveItems) {
      if (item.mode !== viewMode) continue;
      if (!showExcluded && isItemExcluded(item.flags)) continue;
      if (fixedOnly && item.listingFormat === 'auction' && !item.buyoutPriceJpy) continue;
      counts.set(item.site, (counts.get(item.site) ?? 0) + 1);
    }
    return counts;
  }, [liveItems, viewMode, showExcluded, fixedOnly]);

  const totalMatchingAllSites = useMemo(() => {
    let sum = 0;
    for (const c of siteCounts.values()) sum += c;
    return sum;
  }, [siteCounts]);

  const baseVisibleItems = useMemo(() => {
    const scoped = liveItems.filter(
      (i) => i.mode === viewMode && (siteFilter === 'all' || i.site === siteFilter),
    );
    return scoped.filter((i) => {
      if (!showExcluded && isItemExcluded(i.flags)) return false;
      if (fixedOnly && i.listingFormat === 'auction' && !i.buyoutPriceJpy) return false;
      return true;
    });
  }, [liveItems, viewMode, siteFilter, showExcluded, fixedOnly]);

  const histogramBins = useMemo<HistogramBin[]>(() => {
    const prices = baseVisibleItems.map((i) =>
      computeEffectivePrice(i, prefs.pointRates, prefs.useEffectivePrice),
    );
    return buildPriceHistogram(prices, 6);
  }, [baseVisibleItems, prefs.pointRates, prefs.useEffectivePrice]);

  const visibleItems = useMemo(() => {
    const filtered = baseVisibleItems.filter((item) => {
      const eff = computeEffectivePrice(item, prefs.pointRates, prefs.useEffectivePrice);
      if (histRange && (eff < histRange.min || eff > histRange.max)) return false;
      if (instantBuyOnly) {
        const deal = evaluateDeal(eff, globalActiveMedian, globalSoldMedian, targetPriceNum);
        if (!deal.isInstantBuy) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const pa = computeEffectivePrice(a, prefs.pointRates, prefs.useEffectivePrice);
      const pb = computeEffectivePrice(b, prefs.pointRates, prefs.useEffectivePrice);
      if (sortOrder === 'price_desc') return pb - pa;
      if (sortOrder === 'site') {
        const sa = ALL_SITES.indexOf(a.site);
        const sb = ALL_SITES.indexOf(b.site);
        if (sa !== sb) return sa - sb;
      }
      return pa - pb;
    });
  }, [
    baseVisibleItems,
    histRange,
    instantBuyOnly,
    globalActiveMedian,
    globalSoldMedian,
    targetPriceNum,
    sortOrder,
    prefs.pointRates,
    prefs.useEffectivePrice,
  ]);

  const validItemsForLlm = useMemo(
    () => visibleItems.filter((i) => !isItemExcluded(i.flags)),
    [visibleItems],
  );

  const excludedTotal = useMemo(
    () =>
      liveItems.filter(
        (i) =>
          i.mode === viewMode &&
          (siteFilter === 'all' || i.site === siteFilter) &&
          isItemExcluded(i.flags),
      ).length,
    [liveItems, viewMode, siteFilter],
  );

  const handleCopyReport = async () => {
    const kw = session?.keyword ?? keyword;
    if (!kw) return;
    const md = formatMarketReportMarkdown(
      kw,
      activeStatsAll,
      soldStatsAll,
      visibleItems,
      resaleNetJpy,
    );
    try {
      await navigator.clipboard.writeText(md);
      flashToast('相場レポート(Markdown)をコピーしました');
    } catch {
      flashToast('クリップボードへのコピーに失敗しました');
    }
  };

  const maxHistCount = useMemo(
    () => Math.max(1, ...histogramBins.map((b) => b.count)),
    [histogramBins],
  );

  return (
    <div className="min-h-screen p-3 space-y-3 text-xs">
      <header className="border-b border-slate-800 pb-2 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-slate-100">
            横断価格チェック <span className="text-[10px] font-normal text-sky-400">v1.5</span>
          </h1>
          <p className="text-[11px] text-slate-400">端末内のみで12サイトの相場・実質価格を比較します。</p>
        </div>
        <div className="flex items-center gap-1 shrink-0 flex-wrap justify-end">
          {visibleItems.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => void handleCopyReport()}
                className="rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2 py-1 text-[11px] text-slate-200 cursor-pointer"
                title="相場サマリーをMarkdownでコピー"
              >
                MD
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `price-compare-${(session?.keyword ?? keyword).replace(/\s+/g, '_')}-${conditionFilter}-${viewMode}.csv`,
                    visibleItems,
                  )
                }
                className="rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2 py-1 text-[11px] text-slate-200 cursor-pointer"
              >
                CSV
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => void handleCloseSearchTabs()}
            className="rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2 py-1 text-[11px] text-slate-300 cursor-pointer"
            title="この拡張機能が開いた検索タブをまとめて閉じます"
          >
            タブ閉
          </button>
          <button
            type="button"
            onClick={() => setShowSettings((prev) => !prev)}
            className={`rounded border px-2 py-1 text-[11px] cursor-pointer ${
              showSettings
                ? 'border-sky-500 bg-sky-950 text-sky-200'
                : 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200'
            }`}
          >
            設定
          </button>
        </div>
      </header>

      {toastMsg && (
        <div className="rounded border border-sky-700/80 bg-sky-950/70 px-2.5 py-1.5 text-[11px] text-sky-200">
          {toastMsg}
        </div>
      )}

      <nav className="grid grid-cols-3 gap-1">
        {(
          [
            ['search', '検索・比較'],
            ['watch', `ウォッチ (${savedQueries.filter((q) => q.isPinned).length})`],
            ['basket', '構成合計'],
          ] as Array<[MainTab, string]>
        ).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            onClick={() => setMainTab(tab)}
            className={`rounded py-1.5 text-[11px] font-medium border cursor-pointer ${
              mainTab === tab
                ? 'border-sky-500 bg-sky-600 text-white'
                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {showSettings && (
        <SettingsPanel
          keyword={session?.keyword ?? keyword}
          activeItems={validItemsForLlm}
          onItemsUpdated={async () => {
            if (session) await loadSessionData(session.sessionId);
            await loadSavedQueries();
          }}
          onAllDataCleared={() => {
            setSession(null);
            setItems([]);
            setSnapshots([]);
            setSavedQueries([]);
          }}
          onPreferencesChanged={setPrefs}
        />
      )}

      {mainTab === 'watch' && (
        <WatchDashboard
          queries={savedQueries}
          onSelectQuery={(q) => void applySavedQuery(q)}
          onRunQuery={(q) => void runSearchWithQuery(q, selectedSites, modeSelect === 'both' ? ['active', 'sold'] : [modeSelect])}
          onQueriesChanged={loadSavedQueries}
        />
      )}

      {mainTab === 'basket' && <BasketPanel queries={savedQueries} />}

      {mainTab === 'search' && (
        <>
          <form onSubmit={handleStartSearch} className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5 space-y-2">
            <div className="flex flex-wrap gap-1">
              {SEARCH_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className={`rounded-full px-2 py-0.5 text-[10px] border cursor-pointer ${
                    activePresetId === preset.id
                      ? 'border-sky-500 bg-sky-900/60 text-sky-200'
                      : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="商品名・型番・JAN (例: RTX 3070)"
                className="flex-1 min-w-0 rounded bg-slate-950 border border-slate-700 px-2 py-1.5 text-slate-100"
              />
              <button
                type="button"
                onClick={() => void handleGrabActiveTab()}
                className="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2 py-1 text-[11px] text-slate-200 shrink-0 cursor-pointer"
                title="閲覧中の商品ページタイトルからキーワードを抽出"
              >
                ページ取得
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <input
                type="text"
                inputMode="numeric"
                value={priceMin}
                onChange={(e) => setPriceMin(e.target.value)}
                placeholder="下限(円)"
                className="rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
              />
              <input
                type="text"
                inputMode="numeric"
                value={priceMax}
                onChange={(e) => setPriceMax(e.target.value)}
                placeholder="上限(円)"
                className="rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
              />
              <input
                type="text"
                inputMode="numeric"
                value={targetPrice}
                onChange={(e) => setTargetPrice(e.target.value)}
                placeholder="目標価格(円)"
                className="rounded bg-slate-950 border border-emerald-800/80 px-2 py-1 text-emerald-200"
              />
            </div>

            <input
              type="text"
              value={excludeInput}
              onChange={(e) => setExcludeInput(e.target.value)}
              placeholder="追加の除外ワード（スペース区切り）"
              className="w-full rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
            />

            <div className="flex flex-wrap gap-1.5 items-center">
              {(['all', 'new', 'used'] as ConditionFilter[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setConditionFilter(c)}
                  className={`rounded px-2 py-0.5 text-[11px] border cursor-pointer ${
                    conditionFilter === c
                      ? 'border-sky-500 bg-sky-900/60 text-sky-200'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  {CONDITION_LABELS[c]}
                </button>
              ))}
              <select
                value={modeSelect}
                onChange={(e) => setModeSelect(e.target.value as ModeSelection)}
                className="ml-auto rounded bg-slate-950 border border-slate-700 px-2 py-0.5 text-[11px] text-slate-200"
              >
                <option value="active">出品中のみ</option>
                <option value="sold">売切・落札のみ</option>
                <option value="both">出品中＋売切の両方</option>
              </select>
            </div>

            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-300">
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={strictModelMatch} onChange={(e) => setStrictModelMatch(e.target.checked)} />
                型番厳密一致
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={excludePcBundle} onChange={(e) => setExcludePcBundle(e.target.checked)} />
                PC本体除外
              </label>
              <label className="flex items-center gap-1 cursor-pointer">
                <input type="checkbox" checked={freeShippingOnly} onChange={(e) => setFreeShippingOnly(e.target.checked)} />
                送料込み優先
              </label>
              <label className="flex items-center gap-1 cursor-pointer text-pink-300">
                <input type="checkbox" checked={includeR18} onChange={(e) => setIncludeR18(e.target.checked)} />
                R18作品を含める
              </label>
            </div>

            <div className="flex flex-wrap gap-1">
              {ALL_SITES.map((site) => {
                const active = selectedSites.includes(site);
                return (
                  <button
                    key={site}
                    type="button"
                    onClick={() => toggleSite(site)}
                    className={`rounded px-1.5 py-0.5 text-[10px] border cursor-pointer ${
                      active
                        ? 'border-sky-600 bg-sky-950/70 text-sky-200'
                        : 'border-slate-800 bg-slate-950 text-slate-500'
                    }`}
                  >
                    {SITE_LABELS[site]}
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              disabled={!keyword.trim() || selectedSites.length === 0}
              className="w-full rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 py-1.5 font-semibold text-white cursor-pointer"
            >
              選択サイトで横断検索を開始
            </button>
          </form>

          {savedQueries.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {savedQueries.slice(0, 10).map((q) => (
                <div
                  key={q.id}
                  onClick={() => void applySavedQuery(q)}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 shrink-0 cursor-pointer"
                >
                  <button
                    type="button"
                    onClick={(e) => void togglePinQuery(q, e)}
                    className={q.isPinned ? 'text-amber-400 cursor-pointer' : 'text-slate-500 hover:text-amber-300 cursor-pointer'}
                    title="ウォッチにピン留め"
                  >
                    {q.isPinned ? '★' : '☆'}
                  </button>
                  <span className="max-w-[120px] truncate">{q.keyword}</span>
                  <button
                    type="button"
                    onClick={(e) => void deleteSavedQuery(q, e)}
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          {session && (
            <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-2 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200 truncate">検索中: {session.keyword}</span>
                <div className="flex gap-1">
                  {(['active', 'sold'] as SearchMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setViewMode(m)}
                      className={`rounded px-2 py-0.5 text-[10px] border cursor-pointer ${
                        viewMode === m
                          ? 'border-sky-500 bg-sky-600 text-white'
                          : 'border-slate-700 bg-slate-950 text-slate-400'
                      }`}
                    >
                      {m === 'active' ? '出品中' : '売切・落札'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1">
                {Object.entries(session.siteStatuses).map(([key, st]) => {
                  const [site, mode] = key.split(':') as [SiteKey, SearchMode];
                  if (mode !== viewMode) return null;
                  return (
                    <span
                      key={key}
                      className={`rounded px-1.5 py-0.5 text-[10px] border ${
                        st === 'ready'
                          ? 'border-emerald-800 bg-emerald-950/50 text-emerald-300'
                          : st === 'blocked' || st === 'parse_failed'
                            ? 'border-rose-800 bg-rose-950/50 text-rose-300'
                            : 'border-slate-700 bg-slate-950 text-slate-400'
                      }`}
                    >
                      {SITE_LABELS[site]}: {STATUS_LABELS[st]}
                    </span>
                  );
                })}
              </div>
            </section>
          )}

          {(supplyDemand.activeCount > 0 || supplyDemand.soldCount > 0) && (
            <section className="rounded-lg border border-slate-800 bg-slate-900/60 p-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-2">
                <span className="text-slate-400">需給:</span>
                <span className="text-slate-200">
                  出品 {supplyDemand.activeCount} / 売切 {supplyDemand.soldCount}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    supplyDemand.label === '回転速い'
                      ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                      : supplyDemand.label === '在庫多め'
                        ? 'bg-amber-950 text-amber-300 border border-amber-800'
                        : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {supplyDemand.label}
                </span>
              </div>
              {resaleNetJpy !== null && (
                <div className="text-slate-300">
                  想定手取り目安: <strong className="text-amber-300">{formatYen(resaleNetJpy)}</strong>
                </div>
              )}
            </section>
          )}

          {statsList.some((s) => s.sampleCount > 0) && (
            <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-2 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span className="font-semibold text-slate-200">サイト別サマリー</span>
                <span>最安 / 中央値 (件数)</span>
              </div>
              {statsList
                .filter((s) => s.sampleCount > 0)
                .map((s) => {
                  const diff = prevMinDiffMap.get(s.site);
                  return (
                    <div
                      key={s.site}
                      className="flex items-center justify-between text-[11px] bg-slate-950/60 rounded px-2 py-1 border border-slate-800/70"
                    >
                      <span className="text-slate-200">{SITE_LABELS[s.site]}</span>
                      <span className="text-slate-300">
                        <strong className="text-slate-100">{formatYen(s.minTotalJpy)}</strong>
                        {diff !== undefined && diff !== 0 && (
                          <span className={`ml-1 text-[10px] ${diff < 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            ({diff > 0 ? `+${diff.toLocaleString('ja-JP')}` : diff.toLocaleString('ja-JP')})
                          </span>
                        )}
                        {' / '}
                        {formatYen(s.medianTotalJpy)} ({s.sampleCount}件)
                      </span>
                    </div>
                  );
                })}
            </section>
          )}

          {histogramBins.length > 0 && (
            <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-200">価格帯分布（クリックで絞込）</span>
                {histRange && (
                  <button
                    type="button"
                    onClick={() => setHistRange(null)}
                    className="text-[10px] text-sky-400 hover:underline cursor-pointer"
                  >
                    レンジ解除 ({formatYen(histRange.min)}〜{formatYen(histRange.max)})
                  </button>
                )}
              </div>
              <div className="grid grid-cols-6 gap-1 pt-1">
                {histogramBins.map((bin, idx) => {
                  const active = histRange?.min === bin.min && histRange?.max === bin.max;
                  const pct = Math.max(10, Math.round((bin.count / maxHistCount) * 100));
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setHistRange(active ? null : { min: bin.min, max: bin.max })}
                      title={`${formatYen(bin.min)}〜${formatYen(bin.max)}: ${bin.count}件`}
                      className="flex flex-col items-center gap-1 cursor-pointer group"
                    >
                      <span className="text-[9px] text-slate-400 leading-none">{bin.count}</span>
                      <div className="w-full h-11 flex items-end">
                        <div
                          className={`w-full rounded-t transition-colors ${
                            active ? 'bg-emerald-500' : 'bg-sky-600/80 group-hover:bg-sky-400'
                          }`}
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span className="text-[9px] text-slate-400 leading-none truncate w-full text-center">
                        {Math.round(bin.min / 1000)}k
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {snapshots.length > 0 && (
            <PriceHistoryChart
              snapshots={snapshots}
              modeFilter={viewMode}
              targetPriceJpy={targetPriceNum}
            />
          )}

          <section className="space-y-2">
            <div className="flex flex-wrap gap-1 items-center">
              <button
                type="button"
                onClick={() => setSiteFilter('all')}
                className={`rounded px-2 py-0.5 text-[10px] border cursor-pointer ${
                  siteFilter === 'all'
                    ? 'border-sky-500 bg-sky-600 text-white'
                    : 'border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                全サイト ({totalMatchingAllSites})
              </button>
              {ALL_SITES.map((s) => {
                const cnt = siteCounts.get(s) ?? 0;
                if (cnt === 0) return null;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSiteFilter(s)}
                    className={`rounded px-2 py-0.5 text-[10px] border cursor-pointer ${
                      siteFilter === s
                        ? 'border-sky-500 bg-sky-600 text-white'
                        : 'border-slate-700 bg-slate-900 text-slate-300'
                    }`}
                  >
                    {SITE_LABELS[s]} ({cnt})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              <select
                value={sortOrder}
                onChange={(e) => setSortOrder(e.target.value as SortOrder)}
                className="rounded bg-slate-950 border border-slate-700 px-1.5 py-0.5 text-slate-200"
              >
                <option value="price_asc">安い順</option>
                <option value="price_desc">高い順</option>
                <option value="site">サイト順</option>
              </select>
              <button
                type="button"
                onClick={() => setFixedOnly((v) => !v)}
                className={`rounded px-1.5 py-0.5 border cursor-pointer ${
                  fixedOnly
                    ? 'border-sky-500 bg-sky-900/70 text-sky-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                即決・定額のみ
              </button>
              <button
                type="button"
                onClick={() => setInstantBuyOnly((v) => !v)}
                className={`rounded px-1.5 py-0.5 border cursor-pointer ${
                  instantBuyOnly
                    ? 'border-emerald-500 bg-emerald-900/70 text-emerald-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                即買い候補のみ
              </button>
              <button
                type="button"
                onClick={() => void toggleEffectivePriceQuick()}
                className={`rounded px-1.5 py-0.5 border cursor-pointer ${
                  prefs.useEffectivePrice
                    ? 'border-amber-500 bg-amber-900/60 text-amber-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                実質価格(pt込)
              </button>
              <button
                type="button"
                onClick={() => setTokenExcludeMode((v) => !v)}
                className={`rounded px-1.5 py-0.5 border cursor-pointer ${
                  tokenExcludeMode
                    ? 'border-rose-500 bg-rose-900/60 text-rose-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                単語で即除外
              </button>
              {excludedTotal > 0 && (
                <button
                  type="button"
                  onClick={() => setShowExcluded((v) => !v)}
                  className="ml-auto text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  {showExcluded ? '除外を隠す' : `除外を表示 (${excludedTotal})`}
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              {visibleItems.map((item) => {
                const basePrice = item.totalJpy ?? item.priceJpy;
                const effPrice = computeEffectivePrice(item, prefs.pointRates, prefs.useEffectivePrice);
                const deal = evaluateDeal(effPrice, globalActiveMedian, globalSoldMedian, targetPriceNum);
                const excluded = isItemExcluded(item.flags);
                const tokens = tokenExcludeMode ? extractClickableTokens(item.title) : [];

                return (
                  <article
                    key={item.pk}
                    className={`rounded-lg border p-2 space-y-1 ${
                      excluded
                        ? 'border-slate-800/60 bg-slate-950/40 opacity-55'
                        : deal.isUnderTarget
                          ? 'border-emerald-600/80 bg-emerald-950/20'
                          : 'border-slate-800 bg-slate-900/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-slate-100 hover:text-sky-300 font-medium leading-snug line-clamp-2"
                      >
                        {item.title}
                      </a>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-bold text-slate-100">
                          {formatYen(effPrice)}
                        </div>
                        {prefs.useEffectivePrice && effPrice < basePrice && (
                          <div className="text-[10px] text-amber-300">
                            本体 {formatYen(basePrice)}
                          </div>
                        )}
                        {item.listingFormat === 'auction' && item.buyoutPriceJpy && (
                          <div className="text-[10px] text-sky-300">
                            即決 {formatYen(item.buyoutPriceJpy)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 text-[10px]">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                        {SITE_LABELS[item.site]}
                      </span>
                      {item.listingFormat === 'auction' && (
                        <span className="rounded bg-amber-950/70 border border-amber-800/60 px-1.5 py-0.5 text-amber-300">
                          オークション
                        </span>
                      )}
                      {deal.badges.map((b, idx) => (
                        <span
                          key={idx}
                          className={`rounded px-1.5 py-0.5 font-medium ${
                            b.tone === 'emerald'
                              ? 'bg-emerald-950 text-emerald-300 border border-emerald-700/80'
                              : b.tone === 'sky'
                                ? 'bg-sky-950 text-sky-300 border border-sky-700/80'
                                : 'bg-amber-950 text-amber-300 border border-amber-700/80'
                          }`}
                        >
                          {b.label}
                        </span>
                      ))}
                      {item.flags.includes('shipping_unknown') && (
                        <span className="text-slate-500">送料別途</span>
                      )}
                    </div>

                    {tokenExcludeMode && tokens.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1 border-t border-slate-800/70">
                        {tokens.map((tok) => (
                          <button
                            key={tok}
                            type="button"
                            onClick={() => addExcludeToken(tok)}
                            className="rounded border border-rose-800/70 bg-rose-950/40 hover:bg-rose-900/60 px-1.5 py-0.5 text-[10px] text-rose-200 cursor-pointer"
                            title={`「${tok}」を除外ワードに追加`}
                          >
                            -{tok}
                          </button>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}

              {visibleItems.length === 0 && session && (
                <p className="text-center text-slate-500 py-4">
                  条件に一致する出品がありません。
                </p>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
