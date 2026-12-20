import { evaluateFilterFlags } from './filter';
import type { ItemFlag, NormalizedItem, RawItem, SearchQuery } from './types';

export function buildCanonicalMeta(item: RawItem): {
  canonicalKey: string;
  canonicalPriority: 1 | 2;
} {
  if (item.site === 'yahoo_fleamarket') {
    return {
      canonicalKey: `yahoo_fleamarket:${item.siteItemId}:${item.mode}`,
      canonicalPriority: 1,
    };
  }
  if (
    item.site === 'yahoo_auctions' &&
    item.crossSource === 'yahoo_fleamarket' &&
    item.crossItemId
  ) {
    return {
      canonicalKey: `yahoo_fleamarket:${item.crossItemId}:${item.mode}`,
      canonicalPriority: 2,
    };
  }
  return {
    canonicalKey: `${item.site}:${item.siteItemId}:${item.mode}`,
    canonicalPriority: 1,
  };
}

export function normalizeRawItem(
  raw: RawItem,
  sessionId: string,
  query: SearchQuery,
  capturedAt: number,
): NormalizedItem {
  const { canonicalKey, canonicalPriority } = buildCanonicalMeta(raw);
  const filterFlags = evaluateFilterFlags(raw.title, query);
  const flags: ItemFlag[] = Array.from(new Set([...raw.flags, ...filterFlags]));
  if (raw.shippingJpy === null && !flags.includes('shipping_unknown')) {
    flags.push('shipping_unknown');
  }
  if (raw.listingFormat === 'auction' && !flags.includes('auction_bidding')) {
    flags.push('auction_bidding');
  }

  const totalJpy =
    raw.shippingJpy !== null ? raw.priceJpy + raw.shippingJpy : null;

  return {
    ...raw,
    pk: `${sessionId}:${raw.site}:${raw.mode}:${raw.siteItemId}`,
    sessionId,
    queryId: query.id,
    canonicalKey,
    canonicalPriority,
    totalJpy,
    flags,
    capturedAt,
  };
}

export function applyCrossSiteDeduplication(
  items: NormalizedItem[],
): NormalizedItem[] {
  const hasPrimary = new Set<string>();
  for (const item of items) {
    if (item.canonicalPriority === 1) {
      hasPrimary.add(item.canonicalKey);
    }
  }

  return items.map((item) => {
    const filteredFlags = item.flags.filter((f) => f !== 'deduped_cross_list');
    if (item.canonicalPriority === 2 && hasPrimary.has(item.canonicalKey)) {
      filteredFlags.push('deduped_cross_list');
    }
    return { ...item, flags: filteredFlags };
  });
}
