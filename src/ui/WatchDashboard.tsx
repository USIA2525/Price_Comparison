import React, { useEffect, useState } from 'react';
import type { PriceSnapshot, SearchQuery } from '../core/types';
import { db } from '../storage/db';

interface Props {
  queries: SearchQuery[];
  onRunQuery: (q: SearchQuery) => void;
  onSelectQuery: (q: SearchQuery) => void;
  onQueriesChanged: () => Promise<void>;
}

interface QuerySummary {
  query: SearchQuery;
  latestMin: number | null;
  prevMin: number | null;
  latestSoldMedian: number | null;
  lastUpdated: number | null;
}

function fmtYen(v: number | null): string {
  return v === null ? '-' : `¥${v.toLocaleString('ja-JP')}`;
}

export function WatchDashboard({ queries, onRunQuery, onSelectQuery, onQueriesChanged }: Props) {
  const [summaries, setSummaries] = useState<QuerySummary[]>([]);

  useEffect(() => {
    const pinned = queries.filter((q) => q.isPinned);
    Promise.all(
      pinned.map(async (q) => {
        const snaps: PriceSnapshot[] = await db.price_snapshots
          .where('[queryId+site+mode]')
          .between([q.id, '', ''], [q.id, '￿', '￿'])
          .toArray();

        const activeSnaps = snaps
          .filter((s) => s.mode === 'active' && s.minTotalJpy !== null)
          .sort((a, b) => a.capturedAt - b.capturedAt);
        const soldSnaps = snaps
          .filter((s) => s.mode === 'sold' && s.medianTotalJpy !== null)
          .sort((a, b) => a.capturedAt - b.capturedAt);

        // Group active min by day
        const byDay = new Map<string, number>();
        for (const s of activeSnaps) {
          const day = new Date(s.capturedAt).toISOString().slice(0, 10);
          const cur = byDay.get(day);
          const v = s.minTotalJpy as number;
          if (cur === undefined || v < cur) byDay.set(day, v);
        }
        const days = Array.from(byDay.keys()).sort();
        const lastDay = days[days.length - 1];
        const prevDay = days.length >= 2 ? days[days.length - 2] : undefined;
        const latestMin = lastDay !== undefined ? (byDay.get(lastDay) ?? null) : null;
        const prevMin = prevDay !== undefined ? (byDay.get(prevDay) ?? null) : null;

        const lastSold = soldSnaps[soldSnaps.length - 1];
        const latestSoldMedian = lastSold ? (lastSold.medianTotalJpy ?? null) : null;
        const lastUpdated =
          snaps.length > 0 ? Math.max(...snaps.map((s) => s.capturedAt)) : null;

        return { query: q, latestMin, prevMin, latestSoldMedian, lastUpdated };
      }),
    )
      .then(setSummaries)
      .catch(() => {});
  }, [queries]);

  const handleEditTarget = async (q: SearchQuery) => {
    const raw = window.prompt(
      `「${q.keyword}」の目標価格（円・空欄で解除）`,
      q.targetPriceJpy ? String(q.targetPriceJpy) : '',
    );
    if (raw === null) return;
    const num = raw.trim() ? Number(raw.replace(/,/g, '')) : null;
    await db.search_queries.update(q.id, {
      targetPriceJpy: num !== null && Number.isFinite(num) && num > 0 ? Math.round(num) : null,
    });
    await onQueriesChanged();
  };

  if (summaries.length === 0) {
    return (
      <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-4 text-center space-y-1">
        <p className="text-slate-300 font-medium">ピン留め中のウォッチ商品がありません</p>
        <p className="text-[11px] text-slate-400">
          検索履歴の「☆」をクリックしてピン留めすると、ここに最安・前回比・目標価格との差が一覧表示されます。
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-slate-200">ウォッチダッシュボード ({summaries.length}件)</h2>
      </div>
      <div className="space-y-2">
        {summaries.map(({ query, latestMin, prevMin, latestSoldMedian, lastUpdated }) => {
          const diff =
            latestMin !== null && prevMin !== null ? latestMin - prevMin : null;
          const underTarget =
            latestMin !== null &&
            query.targetPriceJpy !== null &&
            query.targetPriceJpy !== undefined &&
            latestMin <= query.targetPriceJpy;

          return (
            <div
              key={query.id}
              className={`rounded-lg border p-2.5 space-y-1.5 ${
                underTarget
                  ? 'border-emerald-600/80 bg-emerald-950/25'
                  : 'border-slate-800 bg-slate-900/60'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectQuery(query)}
                  className="text-left font-semibold text-slate-100 hover:text-sky-300 cursor-pointer"
                >
                  {query.keyword}
                </button>
                <div className="flex gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleEditTarget(query)}
                    className="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 px-1.5 py-0.5 text-[10px] text-slate-200 cursor-pointer"
                  >
                    目標設定
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunQuery(query)}
                    className="rounded bg-sky-600 hover:bg-sky-500 px-2 py-0.5 text-[10px] font-medium text-white cursor-pointer"
                  >
                    再チェック
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-300">
                <span>
                  最新最安: <strong className="text-slate-100">{fmtYen(latestMin)}</strong>
                  {diff !== null && diff !== 0 && (
                    <span className={`ml-1 ${diff < 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      ({diff > 0 ? `+${diff.toLocaleString('ja-JP')}` : diff.toLocaleString('ja-JP')}円)
                    </span>
                  )}
                </span>
                <span>売切中央: {fmtYen(latestSoldMedian)}</span>
                {query.targetPriceJpy ? (
                  <span className={underTarget ? 'text-emerald-300 font-semibold' : 'text-slate-400'}>
                    目標: {fmtYen(query.targetPriceJpy)} {underTarget ? '(達成!)' : ''}
                  </span>
                ) : null}
              </div>

              {lastUpdated && (
                <div className="text-[10px] text-slate-500">
                  最終更新: {new Date(lastUpdated).toLocaleString('ja-JP')}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
