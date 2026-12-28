import { describe, expect, it } from 'vitest';
import {
  buildPriceHistogram,
  cleanProductKeyword,
  computeEffectivePrice,
  computeResaleNet,
  computeSupplyDemand,
  evaluateDeal,
  extractClickableTokens,
  formatMarketReportMarkdown,
} from '../src/core/deals';
import type { NormalizedItem, SiteStats } from '../src/core/types';

describe('deals & analytics core (v1.4.0)', () => {
  it('computes effective price with site point rates', () => {
    const item = { site: 'rakuten' as const, totalJpy: 10000, priceJpy: 10000 };
    expect(computeEffectivePrice(item, { rakuten: 10 }, false)).toBe(10000);
    expect(computeEffectivePrice(item, { rakuten: 10 }, true)).toBe(9000);
  });

  it('evaluates deals against median, sold median, and target price', () => {
    const res = evaluateDeal(28000, 35000, 32000, 30000);
    expect(res.isUnderTarget).toBe(true);
    expect(res.isInstantBuy).toBe(true);
    expect(res.vsMedianPct).toBe(-20);
    expect(res.vsSoldDiffJpy).toBe(-4000);
    expect(res.badges.length).toBeGreaterThanOrEqual(2);
  });

  it('computes supply/demand turnover label', () => {
    expect(computeSupplyDemand(10, 20).label).toBe('回転速い');
    expect(computeSupplyDemand(30, 5).label).toBe('在庫多め');
    expect(computeSupplyDemand(10, 10).label).toBe('バランス良好');
  });

  it('computes resale net after fee and shipping', () => {
    expect(computeResaleNet(20000, 10, 750)).toBe(17250);
    expect(computeResaleNet(null, 10, 750)).toBeNull();
  });

  it('builds price histogram bins', () => {
    const bins = buildPriceHistogram([1000, 1500, 2000, 2500, 5000, 6000], 4);
    expect(bins.length).toBe(4);
    expect(bins.reduce((acc, b) => acc + b.count, 0)).toBe(6);
  });

  it('cleans noisy product titles and extracts JAN', () => {
    expect(cleanProductKeyword('【美品】RTX 3070 8GB 送料無料 動作確認済 | メルカリ')).toBe('RTX 3070 8GB');
    expect(cleanProductKeyword('ソニー ワイヤレスヘッドホン 4548736132566 新品未開封')).toBe('4548736132566');
  });

  it('extracts clickable exclude tokens', () => {
    const tokens = extractClickableTokens('【美品】RTX 3070 ファン交換済 ケース付き 30000円');
    expect(tokens).toContain('RTX');
    expect(tokens).toContain('3070');
    expect(tokens).not.toContain('30000円');
  });

  it('formats markdown market report', () => {
    const active: SiteStats[] = [
      {
        site: 'mercari',
        mode: 'active',
        minTotalJpy: 30000,
        medianTotalJpy: 34000,
        p25TotalJpy: 31000,
        p75TotalJpy: 36000,
        sampleCount: 12,
        excludedCount: 2,
        isReferenceOnly: false,
      },
    ];
    const sold: SiteStats[] = [
      {
        site: 'mercari',
        mode: 'sold',
        minTotalJpy: 29000,
        medianTotalJpy: 33000,
        p25TotalJpy: 30000,
        p75TotalJpy: 35000,
        sampleCount: 15,
        excludedCount: 1,
        isReferenceOnly: false,
      },
    ];
    const md = formatMarketReportMarkdown('RTX 3070', active, sold, [] as NormalizedItem[], 28950);
    expect(md).toContain('## RTX 3070 相場レポート');
    expect(md).toContain('メルカリ');
    expect(md).toContain('28,950');
  });
});
