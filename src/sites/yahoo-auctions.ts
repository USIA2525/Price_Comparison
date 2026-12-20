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

function inferCondition(
  pageUrl: URL,
  cardText: string,
  title: string,
): ConditionNormalized {
  const istatus = pageUrl.searchParams.get('istatus') ?? '';
  if (istatus === '1') return 'new';
  if (istatus && !istatus.split(',').includes('1')) return 'used';
  if (cardText.includes('未使用') || /(?:新品|未開封)/.test(title)) return 'new';
  if (/中古/.test(cardText) || /中古/.test(title)) return 'used';
  return 'unknown';
}

export const yahooAuctionsAdapter: SiteAdapter = {
  site: 'yahoo_auctions',
  parserVersion: '2026-12-20.2',

  matchesUrl(url: URL) {
    if (url.hostname !== 'auctions.yahoo.co.jp') {
      return { matched: false, mode: null };
    }
    if (url.pathname.startsWith('/closedsearch/')) {
      return { matched: true, mode: 'sold' };
    }
    if (url.pathname.startsWith('/search/search')) {
      return { matched: true, mode: 'active' };
    }
    return { matched: false, mode: null };
  },

  buildSearchUrl(query: SearchQuery, mode: SearchMode): string {
    const kw = query.keyword.trim();
    const params = new URLSearchParams();
    params.set('fixed', '0');
    params.set('n', '50');
    if (query.freeShippingOnly) params.set('pstagefree', '1');
    if (query.conditionFilter === 'new') {
      params.set('istatus', '1');
    } else if (query.conditionFilter === 'used') {
      params.set('istatus', '3,4,5,6');
    }

    if (mode === 'sold') {
      params.set('p', kw);
      params.set('b', '1');
      return `https://auctions.yahoo.co.jp/closedsearch/closedsearch?${params.toString()}`;
    }

    const encoded = encodeURIComponent(kw);
    params.set('is_postage_mode', '1');
    params.set('select', '22');
    params.set('mode', '3');
    return `https://auctions.yahoo.co.jp/search/search/${encoded}/0?${params.toString()}`;
  },

  detectPageStatus(doc: Document) {
    if (detectCommonBlockedPage(doc)) return 'blocked';
    const hasGridItems = doc.querySelectorAll('[data-grid-item-title="true"]').length > 0;
    const hasClosedItems = doc.querySelectorAll('a[href*="/jp/auction/"], a[href*="paypayfleamarket.yahoo.co.jp/item/"]').length > 0;
    if (hasGridItems || hasClosedItems) return 'ready';
    const text = doc.body?.textContent ?? '';
    if (text.includes('一致する商品はありません') || text.includes('該当する商品はありません')) {
      return 'empty';
    }
    return 'loading';
  },

  extractItems(doc: Document, pageUrl: URL) {
    const mode: SearchMode = pageUrl.pathname.startsWith('/closedsearch/') ? 'sold' : 'active';
    const items: RawItem[] = [];
    const warnings: string[] = [];
    let skippedAdCount = 0;

    const totalMatch = (doc.body?.textContent ?? '').match(/([\d,]+)\s*件/);
    const detectedTotalCount = totalMatch
      ? Number(totalMatch[1].replace(/,/g, ''))
      : null;

    const candidates =
      mode === 'active'
        ? Array.from(doc.querySelectorAll('[data-grid-item-title="true"]'))
            .map((el) => el.closest('li'))
            .filter((el): el is HTMLLIElement => el !== null)
        : Array.from(doc.querySelectorAll<HTMLLIElement>('li')).filter((li) =>
            Boolean(
              li.querySelector(
                'a[href*="/jp/auction/"], a[href*="paypayfleamarket.yahoo.co.jp/item/"]',
              ),
            ),
          );

    const seen = new Set<string>();
    for (const card of candidates) {
      const cardText = card.textContent ?? '';
      if (/\bPR\b/.test(cardText)) {
        skippedAdCount += 1;
        continue;
      }

      const link = card.querySelector<HTMLAnchorElement>(
        'a[data-cl-params], a[href*="/jp/auction/"], a[href*="paypayfleamarket.yahoo.co.jp/item/"]',
      );
      if (!link) continue;

      const href = link.getAttribute('href') ?? '';
      const cl = parseYahooClParams(link.getAttribute('data-cl-params'));

      const fleaMatch = href.match(/paypayfleamarket\.yahoo\.co\.jp\/item\/([a-zA-Z0-9]+)/);
      const aucMatch = href.match(/\/(?:jp\/)?auction\/([a-zA-Z0-9]+)/);
      const siteItemId = fleaMatch?.[1] ?? aucMatch?.[1] ?? cl.get('cid');
      if (!siteItemId || seen.has(siteItemId)) continue;
      seen.add(siteItemId);

      const titleEl = card.querySelector<HTMLElement>('[data-grid-item-title="true"]');
      const title =
        (titleEl?.getAttribute('title') ?? titleEl?.textContent ?? link.textContent ?? '').trim();

      const currentMatch = cardText.match(/(?:現在|落札)\s*([\d,]+)\s*円/);
      const buyoutMatch = cardText.match(/即決\s*([\d,]+)\s*円/);
      const priceJpy =
        (currentMatch ? Number(currentMatch[1].replace(/,/g, '')) : null) ??
        (buyoutMatch ? Number(buyoutMatch[1].replace(/,/g, '')) : null) ??
        cl.getInt('oprice') ??
        cl.getInt('slctp') ??
        extractFirstYenPrice(cardText);

      if (!title || priceJpy === null) continue;

      const buyoutPriceJpy = buyoutMatch
        ? Number(buyoutMatch[1].replace(/,/g, ''))
        : null;
      const isCrossFlea =
        Boolean(fleaMatch) || cardText.includes('Yahoo!フリマ');
      const isFreeShipping = cardText.includes('送料無料') || isCrossFlea;
      const isFixedOnly =
        isCrossFlea || (Boolean(buyoutMatch) && !currentMatch) || mode === 'sold';

      const flags: ItemFlag[] = [];
      if (isCrossFlea) flags.push('cross_listed_yahoo_fleamarket');

      items.push({
        site: 'yahoo_auctions',
        siteItemId,
        mode,
        listingFormat: isFixedOnly ? 'fixed' : 'auction',
        title,
        url: href.startsWith('http') ? href : new URL(href, pageUrl.origin).toString(),
        priceJpy,
        buyoutPriceJpy,
        shippingJpy: isFreeShipping ? 0 : null,
        condition: inferCondition(pageUrl, cardText, title),
        flags,
        crossSource: isCrossFlea ? 'yahoo_fleamarket' : undefined,
        crossItemId: isCrossFlea ? siteItemId : undefined,
      });
    }

    return { items, detectedTotalCount, skippedAdCount, warnings };
  },
};
