import type { PriceSnapshot, SearchMode, SiteKey } from './types';

export interface MinPriceDiff {
  previousMinJpy: number;
  diffJpy: number;
  diffPct: number;
}

export function computePreviousMinDiff(
  snapshots: PriceSnapshot[],
  site: SiteKey,
  mode: SearchMode,
  currentMinJpy: number | null,
): MinPriceDiff | null {
  if (currentMinJpy === null || currentMinJpy <= 0) return null;

  const series = snapshots
    .filter((s) => s.site === site && s.mode === mode && s.minTotalJpy !== null && s.minTotalJpy > 0)
    .sort((a, b) => a.capturedAt - b.capturedAt);

  if (series.length === 0) return null;

  const latest = series[series.length - 1];
  let baseline: PriceSnapshot | null = null;

  if (latest.minTotalJpy !== currentMinJpy) {
    baseline = latest;
  } else if (series.length >= 2) {
    baseline = series[series.length - 2];
  }

  if (!baseline || baseline.minTotalJpy === null || baseline.minTotalJpy <= 0) {
    return null;
  }

  const diffJpy = currentMinJpy - baseline.minTotalJpy;
  if (diffJpy === 0) return null;

  const diffPct = Math.round((diffJpy / baseline.minTotalJpy) * 100);
  return {
    previousMinJpy: baseline.minTotalJpy,
    diffJpy,
    diffPct,
  };
}
