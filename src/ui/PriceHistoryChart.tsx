import React, { useMemo } from 'react';
import {
  type PriceSnapshot,
  type SearchMode,
  SITE_LABELS,
  type SiteKey,
} from '../core/types';

interface Props {
  snapshots: PriceSnapshot[];
  modeFilter: SearchMode;
  targetPriceJpy?: number | null;
}

const SITE_COLORS: Record<SiteKey, string> = {
  mercari: '#ef4444',
  yahoo_auctions: '#f59e0b',
  yahoo_fleamarket: '#10b981',
  amazon: '#3b82f6',
  rakuten: '#ec4899',
  yahoo_shopping: '#a855f7',
  surugaya: '#06b6d4',
  lashinbang: '#f97316',
  janpara: '#eab308',
  pc_koubou: '#22c55e',
  dospara: '#0ea5e9',
  melonbooks: '#84cc16',
};

const SITES: SiteKey[] = [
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

function formatYenShort(val: number | null): string {
  if (val === null) return '-';
  return `${val.toLocaleString('ja-JP')}円`;
}

export function PriceHistoryChart({ snapshots, modeFilter, targetPriceJpy }: Props) {
  const { activeLatest, soldLatest } = useMemo(() => {
    const activeMap = new Map<SiteKey, PriceSnapshot>();
    const soldMap = new Map<SiteKey, PriceSnapshot>();
    const sorted = [...snapshots].sort((a, b) => a.capturedAt - b.capturedAt);
    for (const snap of sorted) {
      if (snap.mode === 'active') activeMap.set(snap.site, snap);
      if (snap.mode === 'sold') soldMap.set(snap.site, snap);
    }
    return { activeLatest: activeMap, soldLatest: soldMap };
  }, [snapshots]);

  const seriesData = useMemo(() => {
    const scoped = snapshots
      .filter((s) => s.mode === modeFilter && s.medianTotalJpy !== null)
      .sort((a, b) => a.capturedAt - b.capturedAt);

    const days = Array.from(
      new Set(scoped.map((s) => new Date(s.capturedAt).toISOString().slice(0, 10))),
    ).sort();

    const bySite = new Map<SiteKey, Array<{ day: string; value: number }>>();
    for (const site of SITES) {
      const pts = scoped
        .filter((s) => s.site === site && s.medianTotalJpy !== null)
        .map((s) => ({
          day: new Date(s.capturedAt).toISOString().slice(0, 10),
          value: s.medianTotalJpy as number,
        }));
      if (pts.length > 0) bySite.set(site, pts);
    }

    const allVals = scoped
      .map((s) => s.medianTotalJpy)
      .filter((v): v is number => v !== null);
    const valsWithTarget = targetPriceJpy && targetPriceJpy > 0 ? [...allVals, targetPriceJpy] : allVals;
    const minVal = valsWithTarget.length > 0 ? Math.min(...valsWithTarget) : 0;
    const maxVal = valsWithTarget.length > 0 ? Math.max(...valsWithTarget) : 100000;

    return { days, bySite, minVal, maxVal };
  }, [snapshots, modeFilter, targetPriceJpy]);

  const width = 320;
  const height = 130;
  const padL = 48;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const yMin = Math.max(0, Math.floor((seriesData.minVal * 0.9) / 1000) * 1000);
  const yMax = Math.max(
    yMin + 1000,
    Math.ceil((seriesData.maxVal * 1.1) / 1000) * 1000,
  );

  const xPos = (day: string): number => {
    if (seriesData.days.length <= 1) return padL + plotW / 2;
    const idx = seriesData.days.indexOf(day);
    return padL + (idx / (seriesData.days.length - 1)) * plotW;
  };

  const yPos = (val: number): number => {
    const ratio = (val - yMin) / (yMax - yMin);
    return padT + plotH - ratio * plotH;
  };

  return (
    <section className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5 space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-slate-200">相場比較・推移ログ</h2>
        <span className="text-[10px] text-slate-400">
          表示中: {modeFilter === 'active' ? '出品中中央値' : '売却・落札中央値'}
        </span>
      </div>

      <div className="space-y-1">
        {SITES.map((site) => {
          const act = activeLatest.get(site);
          const sld = soldLatest.get(site);
          if (!act && !sld) return null;
          let diffPct: number | null = null;
          if (
            act?.minTotalJpy !== null &&
            act?.minTotalJpy !== undefined &&
            sld?.medianTotalJpy !== null &&
            sld?.medianTotalJpy !== undefined &&
            sld.medianTotalJpy > 0
          ) {
            diffPct = Math.round(
              ((act.minTotalJpy - sld.medianTotalJpy) / sld.medianTotalJpy) * 100,
            );
          }
          return (
            <div
              key={site}
              className="flex items-center justify-between text-[11px] bg-slate-950/60 rounded px-2 py-1 border border-slate-800/70"
            >
              <span className="inline-flex items-center gap-1.5 text-slate-200">
                <span
                  className="inline-block w-2 h-2 rounded-full"
                  style={{ backgroundColor: SITE_COLORS[site] }}
                />
                {SITE_LABELS[site]}
              </span>
              <span className="text-slate-300">
                出品最安 {formatYenShort(act?.minTotalJpy ?? null)} / 相場中央{' '}
                {formatYenShort(sld?.medianTotalJpy ?? null)}
                {diffPct !== null && (
                  <span
                    className={`ml-1 font-medium ${
                      diffPct <= 0 ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    ({diffPct > 0 ? `+${diffPct}%` : `${diffPct}%`})
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>

      {seriesData.days.length > 0 ? (
        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto bg-slate-950/80 rounded border border-slate-800/80"
          >
            {[0, 0.5, 1].map((r) => {
              const val = Math.round(yMin + (yMax - yMin) * r);
              const y = yPos(val);
              return (
                <g key={r}>
                  <line
                    x1={padL}
                    x2={width - padR}
                    y1={y}
                    y2={y}
                    stroke="#1e293b"
                    strokeWidth="1"
                  />
                  <text
                    x={padL - 4}
                    y={y + 3}
                    textAnchor="end"
                    fill="#94a3b8"
                    fontSize="8"
                  >
                    {Math.round(val / 1000)}k
                  </text>
                </g>
              );
            })}

            {seriesData.days.map((day, idx) => {
              const showLabel =
                idx === 0 ||
                idx === seriesData.days.length - 1 ||
                seriesData.days.length <= 4;
              if (!showLabel) return null;
              return (
                <text
                  key={day}
                  x={xPos(day)}
                  y={height - 6}
                  textAnchor="middle"
                  fill="#94a3b8"
                  fontSize="8"
                >
                  {day.slice(5)}
                </text>
              );
            })}

            {targetPriceJpy && targetPriceJpy > 0 && (
              <g>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={yPos(targetPriceJpy)}
                  y2={yPos(targetPriceJpy)}
                  stroke="#10b981"
                  strokeWidth="1.2"
                  strokeDasharray="4 3"
                />
                <text
                  x={width - padR - 2}
                  y={Math.max(padT + 8, yPos(targetPriceJpy) - 3)}
                  textAnchor="end"
                  fill="#34d399"
                  fontSize="8"
                >
                  目標 {Math.round(targetPriceJpy / 1000)}k
                </text>
              </g>
            )}

            {Array.from(seriesData.bySite.entries()).map(([site, pts]) => {
              const color = SITE_COLORS[site];
              const poly = pts
                .map((p) => `${xPos(p.day)},${yPos(p.value)}`)
                .join(' ');
              return (
                <g key={site}>
                  {pts.length >= 2 && (
                    <polyline
                      fill="none"
                      stroke={color}
                      strokeWidth="1.8"
                      points={poly}
                    />
                  )}
                  {pts.map((p) => (
                    <circle
                      key={`${site}-${p.day}`}
                      cx={xPos(p.day)}
                      cy={yPos(p.value)}
                      r="3"
                      fill={color}
                    >
                      <title>{`${SITE_LABELS[site]} ${p.day}: ${p.value.toLocaleString('ja-JP')}円`}</title>
                    </circle>
                  ))}
                </g>
              );
            })}
          </svg>
        </div>
      ) : (
        <p className="text-[11px] text-slate-500">
          この条件のスナップショットはまだありません。検索を実行すると日別推移が記録されます。
        </p>
      )}
    </section>
  );
}
