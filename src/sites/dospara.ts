import type { ConditionNormalized, RawItem, SearchMode, SearchQuery } from '../core/types';
import { detectCommonBlockedPage, extractFirstYenPrice, type SiteAdapter } from './adapter';

function detectCondition(text: string): ConditionNormalized {
  if (text.includes('中古')) return 'used';
  if (text.includes('ジャンク')) return 'junk';
  return 'new';
}

export const dosparaAdapter: SiteAdapter = {
  site: 'dospara',
  parserVersion: '2026-12-28.1',

  matchesUrl(url: URL) {
    if (url.hostname !== 'www.dospara.co.jp' || !url.pathname.startsWith('/products/all-item')) {
      return { matched: false, mode: null };
    }
    return { matched: true, mode: 'active' };
  },

  buildSearchUrl(query: SearchQuery, mode: SearchMode): string | null {
    if (mode === 'sold') return null;
    const params = new URLSearchParams();
    params.set('q', query.keyword.trim());
    params.set('lang', 'ja_JP');
    return `https://www.dospara.co.jp/products/all-item?${params.toString()}`;
  },

  detectPageStatus(doc: Document) {
    if (detectCommonBlockedPage(doc)) return 'blocked';
    const hasItems = doc.querySelectorAll('a[href*="/IC"][href$=".html"]').length > 0;
    if (hasItems) return 'ready';
    const text = doc.body?.textContent ?? '';
    if (text.includes('該当する商品が見つかりませんでした') || text.includes('0件')) {
      return 'empty';
    }
    return 'loading';
  },

  extractItems(doc: Document, pageUrl: URL) {
    const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href*="/IC"][href$=".html"]'));
    const items: RawItem[] = [];
    const seen = new Set<string>();

    for (const link of links) {
      const href = link.getAttribute('href') ?? '';
      const idMatch = href.match(/\/(IC\d+)\.html/i);
      if (!idMatch?.[1]) continue;
      const siteItemId = idMatch[1];
      if (seen.has(siteItemId)) continue;

      const card = link.closest<HTMLElement>('li, article, [class*="p-products-all-item-product"], [class*="product"]') ?? link.parentElement?.parentElement ?? link;
      const cardText = card.textContent ?? '';
      if (cardText.includes('在庫なし') || cardText.includes('販売終了') || cardText.includes('完売')) continue;

      const titleEl = card.querySelector('[class*="name"], [class*="title"], h2, h3, h4') ?? link;
      const title = (titleEl.textContent ?? link.getAttribute('title') ?? '').replace(/\s+/g, ' ').trim();
      const priceElText = card.querySelector('.p-products-all-item-product__price, [class*="price"]')?.textContent ?? '';
      const priceJpy = extractFirstYenPrice(priceElText) ?? extractFirstYenPrice(cardText);
      if (!title || title.length < 2 || priceJpy === null || priceJpy <= 0) continue;

      seen.add(siteItemId);
      items.push({
        site: 'dospara',
        siteItemId,
        mode: 'active',
        listingFormat: 'fixed',
        title,
        url: new URL(href, pageUrl.origin).toString(),
        priceJpy,
        buyoutPriceJpy: null,
        shippingJpy: null,
        condition: detectCondition(`${title} ${cardText}`),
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
