import { isItemExcluded } from './filter';
import type { NormalizedItem, SearchMode, SiteKey, SiteStats } from './types';

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return Math.round(sorted[lo]);
  const frac = idx - lo;
  return Math.round(sorted[lo] * (1 - frac) + sorted[hi] * frac);
}

export function computeSiteStats(
  items: NormalizedItem[],
  site: SiteKey,
  mode: SearchMode,
): SiteStats {
  const scoped = items.filter((i) => i.site === site && i.mode === mode);
  let excludedCount = 0;
  const confirmedPrices: number[] = [];
  const fallbackPrices: number[] = [];

  for (const item of scoped) {
    if (isItemExcluded(item.flags)) {
      excludedCount += 1;
      continue;
    }
    if (item.listingFormat === 'fixed' && item.totalJpy !== null && item.totalJpy > 0) {
      confirmedPrices.push(item.totalJpy);
    }
    const base = item.totalJpy ?? item.buyoutPriceJpy ?? item.priceJpy;
    if (base > 0) {
      fallbackPrices.push(base);
    }
  }

  const useConfirmed = confirmedPrices.length > 0;
  const target = (useConfirmed ? confirmedPrices : fallbackPrices).sort((a, b) => a - b);

  return {
    site,
    mode,
    minTotalJpy: target.length > 0 ? target[0] : null,
    medianTotalJpy: percentile(target, 0.5),
    p25TotalJpy: percentile(target, 0.25),
    p75TotalJpy: percentile(target, 0.75),
    sampleCount: target.length,
    excludedCount,
    isReferenceOnly: !useConfirmed || target.length < 5,
  };
}
