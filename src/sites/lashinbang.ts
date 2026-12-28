import type { RawItem, SearchMode, SearchQuery } from '../core/types';
import {
  detectCommonBlockedPage,
  extractFirstYenPrice,
  type SiteAdapter,
} from './adapter';

export const lashinbangAdapter: SiteAdapter = {
  site: 'lashinbang',
  parserVersion: '2026-12-20.1',

  matchesUrl(url: URL) {
    if (
      url.hostname !== 'shop.lashinbang.com' ||
      !url.pathname.startsWith('/products/list')
    ) {
      return { matched: false, mode: null };
    }
    return { matched: true, mode: 'active' };
  },

  buildSearchUrl(query: SearchQuery, mode: SearchMode): string | null {
    if (mode === 'sold' || query.conditionFilter === 'new') {
      return null;
    }
    const params = new URLSearchParams();
    params.set('keyword', query.keyword.trim());
    params.set('stock', '1');
    if (query.includeR18) params.set('adult', '1');
    if (query.priceMin !== null) params.set('pmin', String(query.priceMin));
    if (query.priceMax !== null) params.set('pmax', String(query.priceMax));
    return `https://shop.lashinbang.com/products/list?${params.toString()}`;
  },

  detectPageStatus(doc: Document) {
    if (detectCommonBlockedPage(doc)) return 'blocked';
    const links = doc.querySelectorAll('a[href*="/products/detail/"]');
    if (links.length > 0) return 'ready';
    const text = doc.body?.textContent ?? '';
    if (
      text.includes('該当する商品は見つかりませんでした') ||
      text.includes('お探しの商品は見つかりませんでした') ||
      text.includes('該当する商品がありません') ||
      /\b0\s*件/.test(text)
    ) {
      return 'empty';
    }
    return 'loading';
  },

  extractItems(doc: Document, pageUrl: URL) {
    const links = Array.from(
      doc.querySelectorAll<HTMLAnchorElement>('a[href*="/products/detail/"]'),
    );
    const items: RawItem[] = [];
    const warnings: string[] = [];
    const seen = new Set<string>();

    for (const link of links) {
      const href = link.getAttribute('href') ?? '';
      const idMatch = href.match(/\/products\/detail\/(\d+)/);
      if (!idMatch) continue;
      const siteItemId = idMatch[1];
      if (seen.has(siteItemId)) continue;

      const card =
        link.closest<HTMLElement>(
          'li, article, [class*="item"], [class*="product"], .list_item',
        ) ??
        link.parentElement?.parentElement ??
        link;
      const cardText = card.textContent ?? '';
      if (cardText.includes('品切れ') || /SOLD\s*OUT/i.test(cardText)) {
        continue;
      }

      const titleEl = card.querySelector(
        'h2, h3, h4, [class*="name"], [class*="title"]',
      );
      const img = card.querySelector('img');
      const title = (
        titleEl?.textContent ??
        link.getAttribute('title') ??
        link.textContent ??
        img?.getAttribute('alt') ??
        ''
      )
        .replace(/\s+/g, ' ')
        .trim();

      const priceElText =
        card.querySelector('[class*="price"]')?.textContent ?? '';
      const priceJpy =
        extractFirstYenPrice(priceElText) ?? extractFirstYenPrice(cardText);
      if (!title || title.length < 2 || priceJpy === null || priceJpy <= 0) {
        continue;
      }

      seen.add(siteItemId);
      items.push({
        site: 'lashinbang',
        siteItemId,
        mode: 'active',
        listingFormat: 'fixed',
        title,
        url: new URL(`/products/detail/${siteItemId}`, pageUrl.origin).toString(),
        priceJpy,
        buyoutPriceJpy: null,
        shippingJpy: null,
        condition: 'used',
        flags: [],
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
