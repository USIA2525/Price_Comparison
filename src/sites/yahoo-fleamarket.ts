import { parseYahooClParams } from '../core/yahoo-cl-params';
import type {
  ConditionNormalized,
  ItemFlag,
  RawItem,
  SearchMode,
  SearchQuery,
} from '../core/types';
import {
  detectCommonBlockedPage,
  extractFirstYenPrice,
  type SiteAdapter,
} from './adapter';

function detectCardSold(card: Element, clRaw: string | null): boolean {
  const text = card.textContent ?? '';
  if (/\bSOLD\b/i.test(text) || text.includes('売り切れ') || text.includes('売却済')) {
    return true;
  }
  if (
    card.querySelector(
      '[aria-label*="SOLD" i], [aria-label*="売り切れ"], img[alt*="SOLD" i], img[alt*="売り切れ"], img[src*="sold" i], svg[aria-label*="SOLD" i]',
    )
  ) {
    return true;
  }
  const cl = parseYahooClParams(clRaw);
  if (cl.get('sold') === '1' || cl.get('open') === '0') {
    return true;
  }
  return false;
}

function inferCondition(pageUrl: URL, title: string): ConditionNormalized {
  const conds = (pageUrl.searchParams.get('conditions') ?? '').toUpperCase();
  if (conds === 'NEW') return 'new';
  if (conds && !conds.includes('NEW')) return 'used';
  if (/(?:新品|未使用|未開封)/.test(title)) return 'new';
  if (/中古/.test(title)) return 'used';
  return 'unknown';
}

export const yahooFleamarketAdapter: SiteAdapter = {
  site: 'yahoo_fleamarket',
  parserVersion: '2026-12-20.3',

  matchesUrl(url: URL) {
    if (url.hostname !== 'paypayfleamarket.yahoo.co.jp') {
      return { matched: false, mode: null };
    }
    if (!url.pathname.startsWith('/search/')) {
      return { matched: false, mode: null };
    }
    const isSoldOnly =
      url.searchParams.get('sold') === '1' && url.searchParams.get('open') !== '1';
    return { matched: true, mode: isSoldOnly ? 'sold' : 'active' };
  },

  buildSearchUrl(query: SearchQuery, mode: SearchMode): string {
    const encoded = encodeURIComponent(query.keyword.trim());
    const params = new URLSearchParams();
    params.set('withSpeller', '0');
    params.set('sort', 'openTime');
    params.set('order', 'desc');
    if (mode === 'active') {
      params.set('open', '1');
    } else {
      params.set('sold', '1');
    }
    if (query.conditionFilter === 'new') {
      params.set('conditions', 'NEW');
    } else if (query.conditionFilter === 'used') {
      params.set('conditions', 'USED10,USED20,USED40,USED60');
    }
    if (query.priceMin !== null) params.set('minPrice', String(query.priceMin));
    if (query.priceMax !== null) params.set('maxPrice', String(query.priceMax));
    return `https://paypayfleamarket.yahoo.co.jp/search/${encoded}?${params.toString()}`;
  },

  detectPageStatus(doc: Document) {
    if (detectCommonBlockedPage(doc)) return 'blocked';
    const container = doc.querySelector('#itm');
    if (container && container.querySelectorAll('a[href^="/item/"]').length > 0) {
      return 'ready';
    }
    const text = doc.body?.textContent ?? '';
    if (text.includes('該当する商品がありません') || text.includes('0件')) {
      return 'empty';
    }
    return 'loading';
  },

  extractItems(doc: Document, pageUrl: URL) {
    const container = doc.querySelector('#itm');
    const warnings: string[] = [];
    const items: RawItem[] = [];
    if (!container) {
      return { items, detectedTotalCount: null, skippedAdCount: 0, warnings: ['#itm not found'] };
    }

    const urlSoldOnly =
      pageUrl.searchParams.get('sold') === '1' && pageUrl.searchParams.get('open') !== '1';
    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('a[href^="/item/"]'));
    const seen = new Set<string>();

    for (const a of links) {
      const href = a.getAttribute('href') ?? '';
      const idMatch = href.match(/\/item\/([a-zA-Z0-9]+)/);
      const clRaw = a.getAttribute('data-cl-params');
      const cl = parseYahooClParams(clRaw);
      const siteItemId = idMatch?.[1] ?? cl.get('cconid');
      if (!siteItemId || seen.has(siteItemId)) continue;
      seen.add(siteItemId);

      const card = a.parentElement ?? a;
      const cardText = card.textContent ?? '';
      const img = a.querySelector('img');
      const title =
        (img?.getAttribute('alt') ?? '').trim() ||
        cardText.replace(/[\d,]+円/g, '').trim();
      const priceJpy =
        cl.getInt('price') ?? cl.getInt('pprice') ?? extractFirstYenPrice(cardText);
      if (!title || priceJpy === null) continue;

      const isSold = urlSoldOnly || detectCardSold(card, clRaw);
      const itemMode: SearchMode = isSold ? 'sold' : 'active';
      const flags: ItemFlag[] = [];

      items.push({
        site: 'yahoo_fleamarket',
        siteItemId,
        mode: itemMode,
        listingFormat: 'fixed',
        title,
        url: new URL(`/item/${siteItemId}`, pageUrl.origin).toString(),
        priceJpy,
        buyoutPriceJpy: null,
        shippingJpy: 0,
        condition: inferCondition(pageUrl, title),
        flags,
      });
    }

    return {
      items,
      detectedTotalCount: items.length > 0 ? items.length : null,
      skippedAdCount: 0,
      warnings,
    };
  },
};
