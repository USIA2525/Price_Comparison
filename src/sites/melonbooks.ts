import type { RawItem, SearchMode, SearchQuery } from '../core/types';
import { detectCommonBlockedPage, extractFirstYenPrice, type SiteAdapter } from './adapter';

export const melonbooksAdapter: SiteAdapter = {
  site: 'melonbooks',
  parserVersion: '2026-12-28.1',

  matchesUrl(url: URL) {
    if (
      url.hostname !== 'www.melonbooks.co.jp' ||
      (!url.pathname.startsWith('/search/search.php') && !url.pathname.startsWith('/products/list.php'))
    ) {
      return { matched: false, mode: null };
    }
    return { matched: true, mode: 'active' };
  },

  buildSearchUrl(query: SearchQuery, mode: SearchMode): string | null {
    if (mode === 'sold' || query.conditionFilter === 'used') return null;
    const params = new URLSearchParams();
    params.set('mode', 'search');
    params.set('name', query.keyword.trim());
    params.set('adult_view', query.includeR18 ? '1' : '0');
    return `https://www.melonbooks.co.jp/search/search.php?${params.toString()}`;
  },

  detectPageStatus(doc: Document) {
    if (detectCommonBlockedPage(doc)) return 'blocked';
    const hasItems = doc.querySelectorAll('a[href*="/detail/detail.php?product_id="]').length > 0;
    if (hasItems) return 'ready';
    const text = doc.body?.textContent ?? '';
    if (text.includes('該当する作品が見つかりませんでした') || text.includes('0件') || text.includes('見つかりませんでした')) {
      return 'empty';
    }
    return 'loading';
  },

  extractItems(doc: Document, pageUrl: URL) {
    const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href*="/detail/detail.php?product_id="]'));
    const items: RawItem[] = [];
    const seen = new Set<string>();

    for (const link of links) {
      const href = link.getAttribute('href') ?? '';
      const idMatch = href.match(/product_id=(\d+)/);
      if (!idMatch?.[1]) continue;
      const siteItemId = idMatch[1];
      if (seen.has(siteItemId)) continue;

      const card =
        link.closest<HTMLElement>('[data-np-itemid], li, article, .product_item, [class*="item"]') ??
        link.parentElement?.parentElement ??
        link;
      const cardText = card.textContent ?? '';
      if (cardText.includes('売り切れ') || cardText.includes('在庫なし') || cardText.includes('販売終了')) continue;

      const titleEl = card.querySelector('.product_title, [class*="title"], h2, h3');
      const title = (
        link.getAttribute('title') ??
        titleEl?.textContent ??
        link.textContent ??
        ''
      ).replace(/\s+/g, ' ').trim();
      const priceElText = card.querySelector('.price, [class*="price"]')?.textContent ?? '';
      const priceJpy = extractFirstYenPrice(priceElText) ?? extractFirstYenPrice(cardText);
      if (!title || title.length < 2 || priceJpy === null || priceJpy <= 0) continue;

      seen.add(siteItemId);
      items.push({
        site: 'melonbooks',
        siteItemId,
        mode: 'active',
        listingFormat: 'fixed',
        title,
        url: new URL(`/detail/detail.php?product_id=${siteItemId}`, pageUrl.origin).toString(),
        priceJpy,
        buyoutPriceJpy: null,
        shippingJpy: null,
        condition: 'new',
        flags: [],
      });
    }

    return {
      items,
      detectedTotalCount: items.length > 0 ? items.length : null,
      skippedAdCount: 0,
      warnings: [],
    };
  },
};
