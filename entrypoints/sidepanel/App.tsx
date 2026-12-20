import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  evaluateFilterFlags,
  isItemExcluded,
  parseExcludeInput,
} from '../../src/core/filter';
import { computePreviousMinDiff } from '../../src/core/price-diff';
import { computeSiteStats } from '../../src/core/stats';
import {
  type ConditionFilter,
  type ExtensionMessage,
  type ItemFlag,
  type NormalizedItem,
  type PriceSnapshot,
  type SearchMode,
  type SearchQuery,
  type SearchSessionRecord,
  SITE_LABELS,
  type SiteKey,
} from '../../src/core/types';
import { db } from '../../src/storage/db';
import { PriceHistoryChart } from '../../src/ui/PriceHistoryChart';
import { SettingsPanel } from '../../src/ui/SettingsPanel';

const ALL_SITES: SiteKey[] = [
  'mercari',
  'yahoo_auctions',
  'yahoo_fleamarket',
  'amazon',
  'rakuten',
  'yahoo_shopping',
  'surugaya',
  'lashinbang',
];

const DYNAMIC_FILTER_FLAGS: ItemFlag[] = [
  'excluded_by_rule',
  'model_mismatch',
  'variant_mismatch',
];

type ModeSelection = 'active' | 'sold' | 'both';
type SortOrder = 'price_asc' | 'price_desc' | 'site';

function formatYen(value: number | null): string {
  if (value === null) return '-';
  return `${value.toLocaleString('ja-JP')}円`;
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function matchesConditionFilter(
  itemCondition: NormalizedItem['condition'],
  filter: ConditionFilter,
): boolean {
  if (filter === 'all') return true;
  if (filter === 'new') return itemCondition !== 'used' && itemCondition !== 'junk';
  return itemCondition !== 'new';
}

function downloadCsv(filename: string, items: NormalizedItem[]): void {
  const header = [
    'site',
    'mode',
    'listingFormat',
    'totalJpy',
    'priceJpy',
    'shippingJpy',
    'condition',
    'flags',
    'title',
    'url',
  ];
  const escapeCell = (v: string | number | null) => {
    const s = v === null ? '' : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const rows = items.map((i) =>
    [
      i.site,
      i.mode,
      i.listingFormat,
      i.totalJpy,
      i.priceJpy,
      i.shippingJpy,
      i.condition,
      i.flags.join('|'),
      i.title,
      i.url,
    ]
      .map(escapeCell)
      .join(','),
  );
  const bom = '\uFEFF';
  const blob = new Blob([bom + [header.join(','), ...rows].join('\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [keyword, setKeyword] = useState('');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [conditionFilter, setConditionFilter] = useState<ConditionFilter>('all');
  const [excludeInput, setExcludeInput] = useState('');
  const [freeShippingOnly, setFreeShippingOnly] = useState(false);
  const [strictModelMatch, setStrictModelMatch] = useState(true);
  const [excludePcBundle, setExcludePcBundle] = useState(true);
  const [selectedSites, setSelectedSites] = useState<SiteKey[]>(ALL_SITES);
  const [modeSelect, setModeSelect] = useState<ModeSelection>('active');
  const [viewMode, setViewMode] = useState<SearchMode>('active');
  const [siteFilter, setSiteFilter] = useState<SiteKey | 'all'>('all');
  const [sortOrder, setSortOrder] = useState<SortOrder>('price_asc');
  const [showExcluded, setShowExcluded] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [session, setSession] = useState<SearchSessionRecord | null>(null);
  const [items, setItems] = useState<NormalizedItem[]>([]);
  const [snapshots, setSnapshots] = useState<PriceSnapshot[]>([]);
  const [savedQueries, setSavedQueries] = useState<SearchQuery[]>([]);

  const loadSavedQueries = useCallback(async () => {
    const all = await db.search_queries.orderBy('lastRunAt').reverse().limit(15).toArray();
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
          .between([sess.queryId, '', ''], [sess.queryId, '\uffff', '\uffff'])
          .toArray();
        setSnapshots(snaps);
      }
      setItems(list);
      await loadSavedQueries();
    },
    [loadSavedQueries],
  );

  useEffect(() => {
    loadSavedQueries().catch(() => {});
    db.search_sessions
      .orderBy('startedAt')
      .last()
      .then((latest) => {
        if (latest) loadSessionData(latest.sessionId);
      })
      .catch(() => {});

    const listener = (msg: ExtensionMessage) => {
      if (msg.type === 'SESSION_UPDATED') {
        loadSessionData(msg.sessionId);
      }
    };
    browser.runtime.onMessage.addListener(listener);
    return () => browser.runtime.onMessage.removeListener(listener);
  }, [loadSavedQueries, loadSessionData]);

  const toggleSite = (site: SiteKey) => {
    setSelectedSites((prev) =>
      prev.includes(site) ? prev.filter((s) => s !== site) : [...prev, site],
    );
  };

  const applySavedQuery = async (q: SearchQuery) => {
    setKeyword(q.keyword);
    setPriceMin(q.priceMin !== null ? String(q.priceMin) : '');
    setPriceMax(q.priceMax !== null ? String(q.priceMax) : '');
    setConditionFilter(q.conditionFilter ?? 'all');
    setExcludeInput(q.excludeKeywords.join(' '));
    setFreeShippingOnly(q.freeShippingOnly);
    setStrictModelMatch(q.strictModelMatch);
    setExcludePcBundle(q.excludePcBundle);
    setSiteFilter('all');

    const latestSess = await db.search_sessions
      .where('queryId')
      .equals(q.id)
      .sortBy('startedAt');
    if (latestSess.length > 0) {
      await loadSessionData(latestSess[latestSess.length - 1].sessionId);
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

    const queryId = `q:${trimmed.toLowerCase()}:${conditionFilter}`;
    const existing = await db.search_queries.get(queryId);
    const query: SearchQuery = {
      id: queryId,
      keyword: trimmed,
      priceMin: parseOptionalNumber(priceMin),
      priceMax: parseOptionalNumber(priceMax),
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
    if (modeSelect !== 'both') {
      setViewMode(modeSelect);
    }
    setSiteFilter('all');

    const msg: ExtensionMessage = {
      type: 'SEARCH_START',
      query,
      sites: selectedSites,
      modes,
      openInBackground: true,
    };
    const res = (await browser.runtime.sendMessage(msg)) as { sessionId?: string };
    if (res?.sessionId) {
      await loadSessionData(res.sessionId);
    }
  };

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
      const effectivePrice = item.totalJpy ?? item.priceJpy;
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
  ]);

  const statsList = useMemo(
    () => selectedSites.map((s) => computeSiteStats(liveItems, s, viewMode)),
    [liveItems, selectedSites, viewMode],
  );

  const siteCounts = useMemo(() => {
    const counts = new Map<SiteKey, number>();
    for (const item of liveItems) {
      if (item.mode !== viewMode) continue;
      if (!showExcluded && isItemExcluded(item.flags)) continue;
      counts.set(item.site, (counts.get(item.site) ?? 0) + 1);
    }
    return counts;
  }, [liveItems, viewMode, showExcluded]);

  const totalMatchingAllSites = useMemo(() => {
    let sum = 0;
    for (const c of siteCounts.values()) sum += c;
    return sum;
  }, [siteCounts]);

  const visibleItems = useMemo(() => {
    const scoped = liveItems.filter(
      (i) => i.mode === viewMode && (siteFilter === 'all' || i.site === siteFilter),
    );
    const filtered = showExcluded
      ? scoped
      : scoped.filter((i) => !isItemExcluded(i.flags));

    return [...filtered].sort((a, b) => {
      if (sortOrder === 'price_desc') {
        const pa = a.totalJpy ?? a.priceJpy;
        const pb = b.totalJpy ?? b.priceJpy;
        return pb - pa;
      }
      if (sortOrder === 'site') {
        const sa = ALL_SITES.indexOf(a.site);
        const sb = ALL_SITES.indexOf(b.site);
        if (sa !== sb) return sa - sb;
      }
      const pa = a.totalJpy ?? a.priceJpy + 10_000_000;
      const pb = b.totalJpy ?? b.priceJpy + 10_000_000;
      return pa - pb;
    });
  }, [liveItems, viewMode, siteFilter, showExcluded, sortOrder]);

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

  return (
    <div className="min-h-screen p-3 space-y-3 text-xs">
      <header className="border-b border-slate-800 pb-2 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-semibold text-slate-100">横断価格チェック（ローカル完結）</h1>
          <p className="text-slate-400">閲覧した公式検索結果のみを端末内で集計します。</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {visibleItems.length > 0 && (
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
          )}
          <button
            type="button"
            onClick={() => setShowSettings((prev) => !prev)}
            className={`rounded border px-2 py-1 text-[11px] cursor-pointer ${
              showSettings
                ? 'border-blue-500 bg-blue-950/60 text-blue-200'
                : 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200'
            }`}
          >
            設定
          </button>
        </div>
      </header>

      {showSettings && (
        <SettingsPanel
          keyword={session?.keyword ?? keyword}
          activeItems={validItemsForLlm}
          onItemsUpdated={async () => {
            if (session) await loadSessionData(session.sessionId);
          }}
          onAllDataCleared={() => {
            setSession(null);
            setItems([]);
            setSnapshots([]);
            setSavedQueries([]);
            setSiteFilter('all');
          }}
        />
      )}

      {savedQueries.length > 0 && (
        <section className="flex flex-wrap gap-1.5">
          {savedQueries.map((q) => (
            <div
              key={q.id}
              onClick={() => applySavedQuery(q)}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 cursor-pointer ${
                q.isPinned
                  ? 'border-blue-500/70 bg-blue-950/60 text-blue-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
              }`}
            >
              <span>
                {q.keyword}
                {q.conditionFilter === 'new'
                  ? ' [新品]'
                  : q.conditionFilter === 'used'
                    ? ' [中古]'
                    : ''}
              </span>
              <button
                type="button"
                onClick={(e) => togglePinQuery(q, e)}
                title={q.isPinned ? 'ピン解除' : 'ピン留め'}
                className="text-[10px] text-slate-400 hover:text-blue-300 px-0.5 cursor-pointer"
              >
                {q.isPinned ? '[固定]' : '[+]'}
              </button>
              <button
                type="button"
                onClick={(e) => deleteSavedQuery(q, e)}
                title="履歴から削除"
                className="text-[10px] text-slate-500 hover:text-rose-400 px-0.5 cursor-pointer"
              >
                x
              </button>
            </div>
          ))}
        </section>
      )}

      <form onSubmit={handleStartSearch} className="space-y-2.5 bg-slate-900/70 p-3 rounded-lg border border-slate-800">
        <div className="flex gap-2">
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="型番・キーワード (例: RTX 3060 12GB)"
            className="flex-1 rounded bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-slate-100"
          />
          <button
            type="submit"
            className="rounded bg-blue-600 hover:bg-blue-500 px-3 py-1.5 font-medium text-white cursor-pointer"
          >
            横断検索
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <select
            value={conditionFilter}
            onChange={(e) => setConditionFilter(e.target.value as ConditionFilter)}
            className="rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
          >
            <option value="all">状態: 新品・中古すべて</option>
            <option value="new">状態: 新品のみ</option>
            <option value="used">状態: 中古のみ</option>
          </select>
          <select
            value={modeSelect}
            onChange={(e) => {
              const v = e.target.value as ModeSelection;
              setModeSelect(v);
              if (v !== 'both') setViewMode(v);
            }}
            className="rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
          >
            <option value="active">出品中</option>
            <option value="sold">売り切れ・落札</option>
            <option value="both">両方比較</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <input
            type="number"
            value={priceMin}
            onChange={(e) => setPriceMin(e.target.value)}
            placeholder="下限 (円)"
            className="rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
          />
          <input
            type="number"
            value={priceMax}
            onChange={(e) => setPriceMax(e.target.value)}
            placeholder="上限 (円)"
            className="rounded bg-slate-950 border border-slate-700 px-2 py-1 text-slate-100"
          />
        </div>

        <input
          type="text"
          value={excludeInput}
          onChange={(e) => setExcludeInput(e.target.value)}
          placeholder="追加除外キーワード (スペース区切り: 例 8GB ジャンク)"
          className="w-full rounded bg-slate-950 border border-slate-700 px-2.5 py-1 text-slate-100"
        />

        <div className="flex flex-wrap gap-x-2.5 gap-y-1 pt-0.5">
          {ALL_SITES.map((s) => (
            <label key={s} className="inline-flex items-center gap-1 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={selectedSites.includes(s)}
                onChange={() => toggleSite(s)}
              />
              {SITE_LABELS[s]}
            </label>
          ))}
        </div>

        <div className="flex flex-wrap gap-3 text-slate-400 border-t border-slate-800 pt-2">
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={strictModelMatch}
              onChange={(e) => setStrictModelMatch(e.target.checked)}
            />
            型番厳密一致 (Ti等除外)
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={excludePcBundle}
              onChange={(e) => setExcludePcBundle(e.target.checked)}
            />
            PC本体除外
          </label>
          <label className="inline-flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={freeShippingOnly}
              onChange={(e) => setFreeShippingOnly(e.target.checked)}
            />
            送料無料のみ
          </label>
        </div>
      </form>

      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => setViewMode('active')}
          className={`flex-1 rounded py-1 font-medium cursor-pointer border ${
            viewMode === 'active'
              ? 'bg-slate-800 border-blue-500 text-slate-100'
              : 'bg-slate-900/40 border-slate-800 text-slate-400'
          }`}
        >
          出品中を表示
        </button>
        <button
          type="button"
          onClick={() => setViewMode('sold')}
          className={`flex-1 rounded py-1 font-medium cursor-pointer border ${
            viewMode === 'sold'
              ? 'bg-slate-800 border-blue-500 text-slate-100'
              : 'bg-slate-900/40 border-slate-800 text-slate-400'
          }`}
        >
          売り切れ・落札を表示
        </button>
      </div>

      <section className="grid grid-cols-2 gap-2">
        {statsList.map((st) => {
          const statusKey = `${st.site}:${viewMode}`;
          const runStatus = session?.siteStatuses[statusKey] ?? '-';
          const openUrl = session?.siteUrls[statusKey];
          const minDiff = computePreviousMinDiff(
            snapshots,
            st.site,
            viewMode,
            st.minTotalJpy,
          );
          const isSelectedCard = siteFilter === st.site;
          return (
            <div
              key={st.site}
              onClick={() =>
                setSiteFilter((prev) => (prev === st.site ? 'all' : st.site))
              }
              className={`rounded-lg border p-2.5 space-y-1 cursor-pointer transition-colors ${
                isSelectedCard
                  ? 'border-blue-500 bg-blue-950/30'
                  : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-medium text-slate-200 truncate">{SITE_LABELS[st.site]}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 shrink-0">
                  {runStatus}
                </span>
              </div>
              <div className="text-slate-300 flex flex-wrap items-baseline gap-1">
                <span>最安:</span>
                <span className="font-semibold text-emerald-400">{formatYen(st.minTotalJpy)}</span>
                {minDiff && (
                  <span
                    title={`前回最安: ${formatYen(minDiff.previousMinJpy)}`}
                    className={`text-[10px] font-medium ${
                      minDiff.diffJpy < 0 ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {minDiff.diffJpy > 0
                      ? `+${minDiff.diffJpy.toLocaleString('ja-JP')}円`
                      : `${minDiff.diffJpy.toLocaleString('ja-JP')}円`}
                    ({minDiff.diffPct > 0 ? `+${minDiff.diffPct}%` : `${minDiff.diffPct}%`})
                  </span>
                )}
              </div>
              <div className="text-slate-400">
                中央値: {formatYen(st.medianTotalJpy)} ({st.sampleCount}件{st.isReferenceOnly && st.sampleCount > 0 ? '・参考値' : ''})
              </div>
              {openUrl && (
                <a
                  href={openUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-block text-[11px] text-blue-400 hover:underline"
                >
                  公式検索を開く
                </a>
              )}
            </div>
          );
        })}
      </section>

      <PriceHistoryChart snapshots={snapshots} modeFilter={viewMode} />

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-200">
            候補一覧 ({visibleItems.length}件)
          </h2>
          <div className="flex items-center gap-2">
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              className="rounded bg-slate-950 border border-slate-700 px-1.5 py-0.5 text-[11px] text-slate-200"
            >
              <option value="price_asc">安い順</option>
              <option value="price_desc">高い順</option>
              <option value="site">サイト別</option>
            </select>
            <label className="inline-flex items-center gap-1 text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={showExcluded}
                onChange={(e) => setShowExcluded(e.target.checked)}
              />
              除外 ({excludedTotal})
            </label>
          </div>
        </div>

        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={() => setSiteFilter('all')}
            className={`rounded-full border px-2 py-0.5 text-[11px] cursor-pointer ${
              siteFilter === 'all'
                ? 'border-blue-500 bg-blue-950/60 text-blue-200'
                : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
            }`}
          >
            すべて ({totalMatchingAllSites})
          </button>
          {ALL_SITES.map((s) => {
            const count = siteCounts.get(s) ?? 0;
            if (count === 0 && siteFilter !== s) return null;
            return (
              <button
                key={s}
                type="button"
                onClick={() => setSiteFilter((prev) => (prev === s ? 'all' : s))}
                className={`rounded-full border px-2 py-0.5 text-[11px] cursor-pointer ${
                  siteFilter === s
                    ? 'border-blue-500 bg-blue-950/60 text-blue-200'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                }`}
              >
                {SITE_LABELS[s]} ({count})
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5">
          {visibleItems.map((item) => (
            <a
              key={item.pk}
              href={item.url}
              target="_blank"
              rel="noreferrer"
              className="block rounded border border-slate-800 bg-slate-900/40 hover:bg-slate-900 p-2 space-y-1"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold text-emerald-400 shrink-0">
                  {item.totalJpy !== null
                    ? formatYen(item.totalJpy)
                    : `${formatYen(item.priceJpy)} (送料不明)`}
                </span>
                <div className="flex items-center gap-1.5 truncate">
                  {item.condition !== 'unknown' && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded ${
                        item.condition === 'new'
                          ? 'bg-sky-950 text-sky-300'
                          : 'bg-amber-950 text-amber-300'
                      }`}
                    >
                      {item.condition === 'new' ? '新品' : '中古'}
                    </span>
                  )}
                  <span className="text-[10px] text-slate-400 truncate">
                    {SITE_LABELS[item.site]}
                  </span>
                </div>
              </div>
              <div className="text-slate-200 line-clamp-2">{item.title}</div>
              {item.flags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {item.flags.map((f) => (
                    <span
                      key={f}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-amber-300"
                    >
                      {f}
                    </span>
                  ))}
                </div>
              )}
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
