import type { ItemFlag, RawItem, SearchMode, SearchQuery } from '../core/types';
import { detectCommonBlockedPage, extractFirstYenPrice, type SiteAdapter } from './adapter';

export const amazonAdapter: SiteAdapter = {
  site: 'amazon',
  parserVersion: '2026-12-20.1',

  matchesUrl(url: URL) {
    if (url.hostname !== 'www.amazon.co.jp' || !url.pathname.startsWith('/s')) {
      return { matched: false, mode: null };
    }
    return { matched: true, mode: 'active' };
  },

  buildSearchUrl(query: SearchQuery, mode: SearchMode): string | null {
    if (mode === 'sold') return null;
    const params = new URLSearchParams();
    params.set('k', query.keyword.trim());
    if (query.priceMin !== null) params.set('low-price', String(query.priceMin));
    if (query.priceMax !== null) params.set('high-price', String(query.priceMax));
    if (query.freeShippingOnly) {
      params.set('rh', 'p_n_free_shipping_eligible:8070708051');
    }
    return `https://www.amazon.co.jp/s?${params.toString()}`;
  },

  detectPageStatus(doc: Document) {
    if (detectCommonBlockedPage(doc)) return 'blocked';
    const cards = doc.querySelectorAll('div[role="listitem"][data-component-type="s-search-result"][data-asin]');
    if (cards.length > 0) return 'ready';
    const text = doc.body?.textContent ?? '';
    if (text.includes('検索に一致する商品はありませんでした')) return 'empty';
    return 'loading';
  },

  extractItems(doc: Document) {
    const cards = Array.from(
      doc.querySelectorAll<HTMLElement>(
        'div[role="listitem"][data-component-type="s-search-result"][data-asin]',
      ),
    );
    const items: RawItem[] = [];
    const warnings: string[] = [];
    let skippedAdCount = 0;

    for (const card of cards) {
      const asin = (card.getAttribute('data-asin') ?? '').trim();
      if (!asin) continue;

      const cardText = card.textContent ?? '';
      if (card.classList.contains('AdHolder') || cardText.includes('スポンサー')) {
        skippedAdCount += 1;
        continue;
      }

      const titleEl =
        card.querySelector('[data-cy="title-recipe"] h2') ??
        card.querySelector('h2');
      const img = card.querySelector<HTMLImageElement>('img.s-image');
      const title =
        (titleEl?.textContent ?? '').trim() || (img?.getAttribute('alt') ?? '').trim();
      if (!title) continue;

      const canonicalUrl = `https://www.amazon.co.jp/dp/${asin}`;
      const isFreeShipping = cardText.includes('無料配送') || cardText.includes('通常配送無料');

      const priceWholeEl = card.querySelector('.a-price .a-price-whole');
      const mainPrice = priceWholeEl
        ? extractFirstYenPrice(`¥${priceWholeEl.textContent ?? ''}`)
        : null;

      const usedOfferMatch = cardText.match(
        /(?:¥|￥)\s*([\d,]+)\s*\(\d+点の中古品/,
      );
      const usedPrice = usedOfferMatch
        ? Number(usedOfferMatch[1].replace(/,/g, ''))
        : null;

      if (mainPrice !== null) {
        items.push({
          site: 'amazon',
          siteItemId: asin,
          mode: 'active',
          listingFormat: 'fixed',
          title,
          url: canonicalUrl,
          priceJpy: mainPrice,
          buyoutPriceJpy: null,
          shippingJpy: isFreeShipping ? 0 : null,
          condition: 'new',
          flags: [],
        });
      }

      if (usedPrice !== null) {
        const usedFlags: ItemFlag[] = ['amazon_used_offer_summary'];
        items.push({
          site: 'amazon',
          siteItemId: `${asin}#used`,
          mode: 'active',
          listingFormat: 'fixed',
          title: `${title} [中古/他出品最安]`,
          url: canonicalUrl,
          priceJpy: usedPrice,
          buyoutPriceJpy: null,
          shippingJpy: null,
          condition: 'used',
          flags: usedFlags,
        });
      }
    }

    return {
      items,
      detectedTotalCount: cards.length > 0 ? cards.length : null,
      skippedAdCount,
      warnings,
    };
  },
};
