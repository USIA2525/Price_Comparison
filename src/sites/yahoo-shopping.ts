import type {
  ConditionNormalized,
  RawItem,
  SearchMode,
  SearchQuery,
} from '../core/types';
import {
  detectCommonBlockedPage,
  extractFirstYenPrice,
  type SiteAdapter,
} from './adapter';

export const yahooShoppingAdapter: SiteAdapter = {
  site: 'yahoo_shopping',
  parserVersion: '2026-12-20.1',

  matchesUrl(url: URL) {
    if (url.hostname !== 'shopping.yahoo.co.jp' || !url.pathname.startsWith('/search')) {
      return { matched: false, mode: null };
    }
    return { matched: true, mode: 'active' };
  },

  buildSearchUrl(query: SearchQuery, mode: SearchMode): string | null {
    if (mode === 'sold') return null;
    const params = new URLSearchParams();
    params.set('p', query.keyword.trim());
    if (query.conditionFilter === 'new') params.set('ucond', '1');
    if (query.conditionFilter === 'used') params.set('ucond', '2');
    if (query.priceMin !== null) params.set('pf', String(query.priceMin));
    if (query.priceMax !== null) params.set('pt', String(query.priceMax));
    if (query.freeShippingOnly) params.set('ship', 'free');
    return `https://shopping.yahoo.co.jp/search?${params.toString()}`;
  },

  detectPageStatus(doc: Document) {
    if (detectCommonBlockedPage(doc)) return 'blocked';
    const links = doc.querySelectorAll('a[href*="store.shopping.yahoo.co.jp/"]');
    if (links.length > 0) return 'ready';
    const text = doc.body?.textContent ?? '';
    if (text.includes('該当する商品がありません') || text.includes('一致する商品はありません')) {
      return 'empty';
    }
    return 'loading';
  },

  extractItems(doc: Document, pageUrl: URL) {
    const links = Array.from(
      doc.querySelectorAll<HTMLAnchorElement>('a[href*="store.shopping.yahoo.co.jp/"]'),
    );
    const items: RawItem[] = [];
    const warnings: string[] = [];
    let skippedAdCount = 0;
    const seen = new Set<string>();
    const ucond = pageUrl.searchParams.get('ucond');

    for (const link of links) {
      const href = link.getAttribute('href') ?? '';
      const idMatch = href.match(/store\.shopping\.yahoo\.co\.jp\/([^/?#]+\/[^/?#]+)/);
      if (!idMatch) continue;
      const siteItemId = idMatch[1].replace(/\.html$/, '');
      if (seen.has(siteItemId)) continue;

      const card = link.closest('li, article') ?? link.parentElement?.parentElement ?? link;
      const cardText = card.textContent ?? '';
      if (/\bPR\b/.test(cardText) || cardText.includes('アイテムマッチ')) {
        skippedAdCount += 1;
        continue;
      }

      const img = card.querySelector('img');
      const title = (
        link.getAttribute('title') ??
        link.textContent ??
        img?.getAttribute('alt') ??
        ''
      ).trim();
      const priceJpy = extractFirstYenPrice(cardText);
      if (!title || title.length < 3 || priceJpy === null) continue;

      seen.add(siteItemId);
      const isFreeShipping = cardText.includes('送料無料');
      const isUsed = ucond === '2' || cardText.includes('中古') || title.includes('中古');
      const condition: ConditionNormalized = isUsed ? 'used' : 'new';

      items.push({
        site: 'yahoo_shopping',
        siteItemId,
        mode: 'active',
        listingFormat: 'fixed',
        title,
        url: `https://store.shopping.yahoo.co.jp/${idMatch[1]}`,
        priceJpy,
        buyoutPriceJpy: null,
        shippingJpy: isFreeShipping ? 0 : null,
        condition,
        flags: [],
      });
    }

    return {
      items,
      detectedTotalCount: items.length > 0 ? items.length : null,
      skippedAdCount,
      warnings,
    };
  },
};
