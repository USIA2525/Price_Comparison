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

function inferConditionFromUrlOrTitle(
  pageUrl: URL,
  title: string,
): ConditionNormalized {
  const condParam = pageUrl.searchParams.get('item_condition_id') ?? '';
  if (condParam === '1') return 'new';
  if (condParam && !condParam.split(',').includes('1')) return 'used';
  if (/(?:新品|未使用|未開封)/.test(title)) return 'new';
  if (/中古/.test(title)) return 'used';
  return 'unknown';
}

export const mercariAdapter: SiteAdapter = {
  site: 'mercari',
  parserVersion: '2026-12-20.3',

  matchesUrl(url: URL) {
    if (url.hostname !== 'jp.mercari.com' || !url.pathname.startsWith('/search')) {
      return { matched: false, mode: null };
    }
    const status = url.searchParams.get('status') ?? '';
    const isSoldOnly = status.includes('sold_out') && !status.includes('on_sale');
    return { matched: true, mode: isSoldOnly ? 'sold' : 'active' };
  },

  buildSearchUrl(query: SearchQuery, mode: SearchMode): string {
    const params = new URLSearchParams();
    params.set('keyword', query.keyword.trim());
    params.set('status', mode === 'sold' ? 'sold_out|trading' : 'on_sale');
    if (query.priceMin !== null) params.set('price_min', String(query.priceMin));
    if (query.priceMax !== null) params.set('price_max', String(query.priceMax));
    if (query.conditionFilter === 'new') {
      params.set('item_condition_id', '1');
    } else if (query.conditionFilter === 'used') {
      params.set('item_condition_id', '2,3,4,5');
    }
    return `https://jp.mercari.com/search?${params.toString()}`;
  },

  detectPageStatus(doc: Document) {
    if (detectCommonBlockedPage(doc)) return 'blocked';
    const cells = doc.querySelectorAll('div[data-testid="search-item-grid"] li[data-testid="item-cell"]');
    if (cells.length > 0) return 'ready';
    const text = doc.body?.textContent ?? '';
    if (text.includes('該当する商品が見つかりません')) return 'empty';
    return 'loading';
  },

  extractItems(doc: Document, pageUrl: URL) {
    const grid = doc.querySelector('div[data-testid="search-item-grid"]');
    const items: RawItem[] = [];
    const warnings: string[] = [];
    if (!grid) {
      return { items, detectedTotalCount: null, skippedAdCount: 0, warnings: ['search-item-grid not found'] };
    }

    const urlStatus = pageUrl.searchParams.get('status') ?? '';
    const defaultSold = urlStatus.includes('sold_out') && !urlStatus.includes('on_sale');
    const cells = Array.from(grid.querySelectorAll<HTMLLIElement>('li[data-testid="item-cell"]'));

    for (const cell of cells) {
      const link =
        cell.querySelector<HTMLAnchorElement>('a[data-testid="thumbnail-link"]') ??
        cell.querySelector<HTMLAnchorElement>('a[href*="/item/"], a[href*="/shops/product/"]');
      if (!link) continue;

      const href = link.getAttribute('href') ?? '';
      const itemMatch = href.match(/\/item\/(m\d+)/);
      const shopMatch = href.match(/\/shops\/product\/([a-zA-Z0-9]+)/);
      const siteItemId = itemMatch?.[1] ?? shopMatch?.[1];
      if (!siteItemId) continue;

      const flags: ItemFlag[] = [];
      if (shopMatch) flags.push('mercari_shops');

      const cellText = cell.textContent ?? '';
      const img = cell.querySelector('img');
      const rawAlt = (img?.getAttribute('alt') ?? '').replace(/のサムネイル$/, '').trim();
      const titleEl = cell.querySelector('[data-testid="thumbnail-item-name"]');
      const title = (titleEl?.textContent ?? '').trim() || rawAlt;
      const priceJpy = extractFirstYenPrice(cellText);
      if (!title || priceJpy === null) continue;

      const isAuction = cellText.includes('現在');
      const isSold =
        defaultSold ||
        cell.querySelector(
          '[aria-label*="売り切れ"], [aria-label*="SOLD" i], [data-testid*="sold" i], img[alt*="売り切れ"], img[alt*="SOLD" i], [data-testid="thumbnail-sticker"]',
        ) !== null ||
        /\bSOLD\b/i.test(cellText);
      const isCod = cellText.includes('着払い');

      items.push({
        site: 'mercari',
        siteItemId,
        mode: isSold ? 'sold' : 'active',
        listingFormat: isAuction ? 'auction' : 'fixed',
        title,
        url: new URL(href, 'https://jp.mercari.com').toString(),
        priceJpy,
        buyoutPriceJpy: null,
        shippingJpy: isCod ? null : 0,
        condition: inferConditionFromUrlOrTitle(pageUrl, title),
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
