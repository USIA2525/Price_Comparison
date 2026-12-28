import {
  type NormalizedItem,
  type PointRates,
  SITE_LABELS,
  type SiteStats,
} from './types';

export interface DealEvaluation {
  vsMedianPct: number | null;
  vsSoldDiffJpy: number | null;
  isUnderTarget: boolean;
  isInstantBuy: boolean;
  badges: Array<{ label: string; tone: 'emerald' | 'sky' | 'amber' }>;
}

export interface SupplyDemandSummary {
  activeCount: number;
  soldCount: number;
  turnoverRatio: number | null;
  label: '回転速い' | 'バランス良好' | '在庫多め' | 'データ不足';
}

export interface HistogramBin {
  min: number;
  max: number;
  count: number;
}

export function computeEffectivePrice(
  item: Pick<NormalizedItem, 'site' | 'totalJpy' | 'priceJpy'>,
  pointRates: PointRates,
  useEffectivePrice: boolean,
): number {
  const base = item.totalJpy ?? item.priceJpy;
  if (!useEffectivePrice) return base;
  const rate = pointRates[item.site] ?? 0;
  if (rate <= 0) return base;
  return Math.max(0, Math.round(base * (1 - Math.min(rate, 50) / 100)));
}

export function evaluateDeal(
  priceJpy: number,
  activeMedianJpy: number | null,
  soldMedianJpy: number | null,
  targetPriceJpy: number | null | undefined,
): DealEvaluation {
  const badges: Array<{ label: string; tone: 'emerald' | 'sky' | 'amber' }> = [];

  const isUnderTarget =
    targetPriceJpy !== null &&
    targetPriceJpy !== undefined &&
    targetPriceJpy > 0 &&
    priceJpy <= targetPriceJpy;

  if (isUnderTarget) {
    badges.push({ label: '目標以下!', tone: 'emerald' });
  }

  let vsSoldDiffJpy: number | null = null;
  if (soldMedianJpy !== null && soldMedianJpy > 0) {
    vsSoldDiffJpy = priceJpy - soldMedianJpy;
    if (vsSoldDiffJpy <= -500) {
      badges.push({
        label: `売切相場より -${Math.abs(vsSoldDiffJpy).toLocaleString('ja-JP')}円`,
        tone: 'emerald',
      });
    }
  }

  let vsMedianPct: number | null = null;
  if (activeMedianJpy !== null && activeMedianJpy > 0) {
    vsMedianPct = Math.round(((priceJpy - activeMedianJpy) / activeMedianJpy) * 100);
    if (vsMedianPct <= -10) {
      badges.push({ label: `中央値 ${vsMedianPct}%`, tone: 'sky' });
    }
  }

  const isInstantBuy =
    isUnderTarget ||
    (vsSoldDiffJpy !== null && vsSoldDiffJpy <= -500) ||
    (vsMedianPct !== null && vsMedianPct <= -15);

  return {
    vsMedianPct,
    vsSoldDiffJpy,
    isUnderTarget,
    isInstantBuy,
    badges,
  };
}

export function computeSupplyDemand(
  activeCount: number,
  soldCount: number,
): SupplyDemandSummary {
  if (activeCount === 0 && soldCount === 0) {
    return { activeCount, soldCount, turnoverRatio: null, label: 'データ不足' };
  }
  if (soldCount === 0) {
    return { activeCount, soldCount, turnoverRatio: 0, label: activeCount >= 5 ? '在庫多め' : 'データ不足' };
  }
  const ratio = Number((soldCount / Math.max(1, activeCount)).toFixed(2));
  let label: SupplyDemandSummary['label'] = 'バランス良好';
  if (ratio >= 1.5) label = '回転速い';
  else if (ratio < 0.5) label = '在庫多め';
  return { activeCount, soldCount, turnoverRatio: ratio, label };
}

export function computeResaleNet(
  soldMedianJpy: number | null,
  feePct = 10,
  shippingJpy = 750,
): number | null {
  if (soldMedianJpy === null || soldMedianJpy <= 0) return null;
  const fee = Math.round((soldMedianJpy * Math.max(0, Math.min(30, feePct))) / 100);
  return Math.max(0, soldMedianJpy - fee - Math.max(0, shippingJpy));
}

export function buildPriceHistogram(prices: number[], binCount = 6): HistogramBin[] {
  if (prices.length < 3) return [];
  const sorted = [...prices].sort((a, b) => a - b);
  const min = sorted[0] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  if (max <= min) return [];

  const step = Math.max(100, Math.ceil((max - min) / binCount / 100) * 100);
  const bins: HistogramBin[] = [];
  for (let i = 0; i < binCount; i += 1) {
    const bMin = min + i * step;
    const bMax = i === binCount - 1 ? Math.max(max, bMin + step) : bMin + step - 1;
    bins.push({ min: bMin, max: bMax, count: 0 });
  }
  for (const p of sorted) {
    const idx = Math.min(binCount - 1, Math.floor((p - min) / step));
    const targetBin = bins[idx];
    if (targetBin) targetBin.count += 1;
  }
  return bins;
}

const NOISE_BRACKETS = /[【\[（(][^】\]）)]{1,24}[】\]）)]/g;
const NOISE_WORDS = [
  '送料無料',
  '送料込',
  '新品未使用',
  '新品未開封',
  '美品',
  '極美品',
  '即購入OK',
  '即購入可',
  '匿名配送',
  '動作確認済',
  '動作確認済み',
  'Amazon.co.jp',
  'Amazon',
  '楽天市場',
  'メルカリ',
  'Yahoo!オークション',
  'Yahoo!ショッピング',
  '駿河屋',
  'らしんばん',
];

export function cleanProductKeyword(raw: string): string {
  // Normalize full-width alphanumerics & spaces
  let s = raw
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ');

  // Extract explicit JAN (13 digits) if present as standalone token
  const janMatch = s.match(/(?:^|\D)(4[59]\d{11})(?:\D|$)/);
  if (janMatch && janMatch[1]) return janMatch[1];

  // Strip site suffix separated by " | " or " - " or " : "
  s = s.replace(/\s*[|\-：:]\s*(Amazon\.co\.jp|楽天市場|メルカリ|Yahoo!.*|駿河屋.*|らしんばん.*)$/i, '');
  s = s.replace(NOISE_BRACKETS, ' ');
  for (const w of NOISE_WORDS) {
    s = s.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
  }
  s = s.replace(/\s+/g, ' ').trim();
  // Limit length so marketplace search stays clean
  const words = s.split(' ').filter(Boolean);
  return words.slice(0, 6).join(' ').slice(0, 80).trim();
}

export function extractClickableTokens(title: string): string[] {
  const normalized = title
    .replace(/[【】\[\]()（）「」『』/／|｜,、。・:：!！?？]/g, ' ')
    .replace(/　/g, ' ');
  const rawTokens = normalized
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && t.length <= 16 && !/^\d+円$/.test(t));
  return Array.from(new Set(rawTokens)).slice(0, 10);
}

export function formatMarketReportMarkdown(
  keyword: string,
  activeStats: SiteStats[],
  soldStats: SiteStats[],
  topItems: NormalizedItem[],
  resaleNetJpy: number | null,
): string {
  const today = new Date().toISOString().slice(0, 10);
  const lines: string[] = [];
  lines.push(`## ${keyword} 相場レポート (${today})`);
  lines.push('');

  const validActive = activeStats.filter((s) => s.sampleCount > 0 && s.minTotalJpy !== null);
  const validSold = soldStats.filter((s) => s.sampleCount > 0 && s.medianTotalJpy !== null);

  if (validActive.length > 0) {
    lines.push('### 出品中相場');
    for (const s of validActive) {
      lines.push(
        `- ${SITE_LABELS[s.site]}: 最安 ¥${s.minTotalJpy?.toLocaleString('ja-JP')} / 中央値 ¥${(s.medianTotalJpy ?? 0).toLocaleString('ja-JP')} (${s.sampleCount}件)`,
      );
    }
    lines.push('');
  }

  if (validSold.length > 0) {
    lines.push('### 売り切れ・落札相場');
    for (const s of validSold) {
      lines.push(
        `- ${SITE_LABELS[s.site]}: 中央値 ¥${s.medianTotalJpy?.toLocaleString('ja-JP')} / 最安 ¥${(s.minTotalJpy ?? 0).toLocaleString('ja-JP')} (${s.sampleCount}件)`,
      );
    }
    if (resaleNetJpy !== null) {
      lines.push(`- 想定売却手取り目安: ¥${resaleNetJpy.toLocaleString('ja-JP')}`);
    }
    lines.push('');
  }

  if (topItems.length > 0) {
    lines.push('### 注目出品 (上位5件)');
    for (const item of topItems.slice(0, 5)) {
      const price = item.totalJpy ?? item.priceJpy;
      lines.push(`- [${SITE_LABELS[item.site]}] ¥${price.toLocaleString('ja-JP')} ${item.title} (${item.url})`);
    }
  }

  return lines.join('\n');
}
