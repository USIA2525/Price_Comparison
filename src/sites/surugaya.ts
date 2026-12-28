import type { RawItem, SearchMode, SearchQuery } from '../core/types';
import { detectCommonBlockedPage, type SiteAdapter } from './adapter';

export const surugayaAdapter: SiteAdapter = {
  site: 'surugaya',
  parserVersion: '2026-12-20.1',

  matchesUrl(url: URL) {
    if (url.hostname !== 'www.suruga-ya.jp' || !url.pathname.startsWith('/search')) {
      return { matched: false, mode: null };
    }
    return { matched: true, mode: 'active' };
  },

  buildSearchUrl(query: SearchQuery, mode: SearchMode): string | null {
    if (mode === 'sold') return null;
    const params = new URLSearchParams();
    params.set('category', '');
    params.set('search_word', query.keyword.trim());
    params.set('adult_s', query.includeR18 ? '3' : '1');
    if (query.conditionFilter === 'new') {
      params.set('sale_classified', '1');
    } else if (query.conditionFilter === 'used') {
      params.set('sale_classified', '2');
    }
    return `https://www.suruga-ya.jp/search?${params.toString()}`;
  },

  detectPageStatus(doc: Document) {
    if (detectCommonBlockedPage(doc)) return 'blocked';
    const hasItems =
      doc.querySelectorAll('.item_box, a[href*="/product/detail/"]').length > 0;
    if (hasItems) return 'ready';
    const text = doc.body?.textContent ?? '';
    if (text.includes('該当件数：0件') || text.includes('見つかりませんでした')) {
      return 'empty';
    }
    return 'loading';
  },

  extractItems(doc: Document, pageUrl: URL) {
    const boxes = Array.from(doc.querySelectorAll<HTMLElement>('.item_box'));
    const fallbackContainers =
      boxes.length > 0
        ? boxes
        : Array.from(
            doc.querySelectorAll<HTMLAnchorElement>('a[href*="/product/detail/"]'),
          )
            .map((a) => a.closest('div, li'))
            .filter((el): el is HTMLElement => el !== null);

    const items: RawItem[] = [];
    const warnings: string[] = [];
    const seen = new Set<string>();

    for (const box of fallbackContainers) {
      const link = box.querySelector<HTMLAnchorElement>('a[href*="/product/detail/"]');
      if (!link) continue;
      const href = link.getAttribute('href') ?? '';
      const idMatch = href.match(/\/product\/detail\/([a-zA-Z0-9]+)/);
      if (!idMatch) continue;
      const prodId = idMatch[1];

      const titleEl = box.querySelector('.title a, .title, h2, h3') ?? link;
      const title = (titleEl.textContent ?? '').trim();
      if (!title) continue;

      const boxText = box.textContent ?? '';
      const canonicalUrl = new URL(`/product/detail/${prodId}`, pageUrl.origin).toString();

      const newMatch = boxText.match(/新品\s*[：:]\s*(?:￥|¥)\s*([\d,]+)/);
      const usedMatch = boxText.match(/中古\s*[：:]\s*(?:￥|¥)\s*([\d,]+)/);

      if (newMatch && !seen.has(`${prodId}#new`)) {
        seen.add(`${prodId}#new`);
        items.push({
          site: 'surugaya',
          siteItemId: `${prodId}#new`,
          mode: 'active',
          listingFormat: 'fixed',
          title: `${title} [新品]`,
          url: canonicalUrl,
          priceJpy: Number(newMatch[1].replace(/,/g, '')),
          buyoutPriceJpy: null,
          shippingJpy: null,
          condition: 'new',
          flags: [],
        });
      }

      if (usedMatch && !seen.has(`${prodId}#used`)) {
        seen.add(`${prodId}#used`);
        items.push({
          site: 'surugaya',
          siteItemId: `${prodId}#used`,
          mode: 'active',
          listingFormat: 'fixed',
          title: `${title} [中古]`,
          url: canonicalUrl,
          priceJpy: Number(usedMatch[1].replace(/,/g, '')),
          buyoutPriceJpy: null,
          shippingJpy: null,
          condition: 'used',
          flags: [],
        });
      }
    }

    return {
      items,
      detectedTotalCount: fallbackContainers.length > 0 ? fallbackContainers.length : null,
      skippedAdCount: 0,
      warnings,
    };
  },
};
