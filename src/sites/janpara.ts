import type { ConditionNormalized, RawItem, SearchMode, SearchQuery } from '../core/types';
import { detectCommonBlockedPage, extractFirstYenPrice, type SiteAdapter } from './adapter';

function detectCondition(text: string): ConditionNormalized {
  if (text.includes('未使用') || text.includes('新品')) return 'new';
  if (text.includes('ジャンク')) return 'junk';
  return 'used';
}

export const janparaAdapter: SiteAdapter = {
  site: 'janpara',
  parserVersion: '2026-12-28.1',

  matchesUrl(url: URL) {
    if (url.hostname !== 'www.janpara.co.jp') {
      return { matched: false, mode: null };
    }
    if (
      url.pathname.startsWith('/sale/search/result') ||
      url.pathname.includes('error') ||
      url.pathname.includes('maintenance')
    ) {
      return { matched: true, mode: 'active' };
    }
    return { matched: false, mode: null };
  },

  buildSearchUrl(query: SearchQuery, mode: SearchMode): string | null {
    if (mode === 'sold') return null;
    const params = new URLSearchParams();
    params.set('KEYWORDS', query.keyword.trim());
    if (query.priceMin !== null) params.set('MINPRICE', String(query.priceMin));
    if (query.priceMax !== null) params.set('MAXPRICE', String(query.priceMax));
    return `https://www.janpara.co.jp/sale/search/result/?${params.toString()}`;
  },

  detectPageStatus(doc: Document) {
    if (detectCommonBlockedPage(doc)) return 'blocked';
    const text = doc.body?.textContent ?? '';
    if (
      (text.includes('メンテナンス') || text.includes('システムエラー') || text.includes('ただいま')) &&
      !doc.querySelector('a[href*="/sale/search/detail/"]')
    ) {
      return 'blocked';
    }
    if (doc.querySelectorAll('a[href*="/sale/search/detail/"]').length > 0) return 'ready';
    if (text.includes('0件') || text.includes('見つかりませんでした') || text.includes('該当する商品はありません')) {
      return 'empty';
    }
    return 'loading';
  },

  extractItems(doc: Document, pageUrl: URL) {
    const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href*="/sale/search/detail/"]'));
    const items: RawItem[] = [];
    const seen = new Set<string>();

    for (const link of links) {
      const href = link.getAttribute('href') ?? '';
      const idMatch = href.match(/ITMCODE=([a-zA-Z0-9_-]+)/i) ?? href.match(/detail\/([a-zA-Z0-9_-]+)/i);
      const siteItemId = idMatch?.[1] ?? href;
      if (!siteItemId || seen.has(siteItemId)) continue;

      const card = link.closest<HTMLElement>('li, article, tr, [class*="search_item"], [class*="item"]') ?? link.parentElement ?? link;
      const cardText = card.textContent ?? '';
      if (cardText.includes('売切') || cardText.includes('在庫なし')) continue;

      const titleEl = card.querySelector('[class*="itemname"], [class*="title"], h2, h3') ?? link;
      const title = (titleEl.textContent ?? link.getAttribute('title') ?? '').replace(/\s+/g, ' ').trim();
      const priceElText = card.querySelector('[class*="price"]')?.textContent ?? '';
      const priceJpy = extractFirstYenPrice(priceElText) ?? extractFirstYenPrice(cardText);
      if (!title || title.length < 2 || priceJpy === null || priceJpy <= 0) continue;

      seen.add(siteItemId);
      items.push({
        site: 'janpara',
        siteItemId,
        mode: 'active',
        listingFormat: 'fixed',
        title,
        url: new URL(href, pageUrl.origin).toString(),
        priceJpy,
        buyoutPriceJpy: null,
        shippingJpy: null,
        condition: detectCondition(cardText),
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
