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

interface RakutenStateItem {
  id?: string | number;
  itemId?: string | number;
  manageNumber?: string;
  title?: string;
  name?: string;
  itemName?: string;
  price?: number | string | { value?: number | string };
  itemPrice?: number | string;
  url?: string;
  itemUrl?: string;
  originalUrl?: string;
  used?: boolean;
  isUsed?: boolean;
  isRpp?: boolean;
  adType?: string;
  isFreeShipping?: boolean;
  postageFlag?: number;
  shipping?: { price?: number | null };
  shop?: { urlCode?: string };
}

const ITEM_LINK_SELECTOR =
  'a[href*="item.rakuten.co.jp"], a[href*="books.rakuten.co.jp"], a[href*="product.rakuten.co.jp"], a[href*="hb.afl.rakuten.co.jp"]';

function parsePriceNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return Math.round(val);
  }
  if (typeof val === 'string') {
    const cleaned = val.replace(/[,円¥￥\s]/g, '');
    if (/^\d+$/.test(cleaned)) {
      const n = Number(cleaned);
      return n > 0 ? n : null;
    }
  }
  if (val && typeof val === 'object' && 'value' in val) {
    return parsePriceNumber((val as { value?: unknown }).value);
  }
  return null;
}

function parseJsonObjectAt(text: string, marker: string): Record<string, unknown> | null {
  let searchPos = 0;
  while (searchPos < text.length) {
    const idx = text.indexOf(marker, searchPos);
    if (idx === -1) return null;
    const eqIdx = text.indexOf('=', idx + marker.length);
    const braceStart = eqIdx === -1 ? -1 : text.indexOf('{', eqIdx);
    if (braceStart === -1) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;
    let braceEnd = -1;

    for (let i = braceStart; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          braceEnd = i;
          break;
        }
      }
    }

    if (braceEnd !== -1) {
      try {
        return JSON.parse(text.slice(braceStart, braceEnd + 1)) as Record<string, unknown>;
      } catch {
        // continue scanning
      }
    }
    searchPos = idx + marker.length;
  }
  return null;
}

function extractInitialStateItems(doc: Document): RakutenStateItem[] {
  const scripts = Array.from(doc.querySelectorAll('script'));
  for (const script of scripts) {
    const content = script.textContent ?? '';
    if (!content.includes('__INITIAL_STATE__')) continue;
    const parsed = parseJsonObjectAt(content, '__INITIAL_STATE__');
    if (!parsed) continue;
    const data = parsed.data as Record<string, unknown> | undefined;
    const ichibaSearch = (data?.ichibaSearch ?? parsed.ichibaSearch) as
      | Record<string, unknown>
      | undefined;
    if (ichibaSearch && Array.isArray(ichibaSearch.items) && ichibaSearch.items.length > 0) {
      return ichibaSearch.items as RakutenStateItem[];
    }
  }
  return [];
}

function extractProductKeyFromHref(href: string): string | null {
  if (!href || href.includes('redirect_rpp')) return null;
  const m = href.match(/(?:item|books|product)\.rakuten\.co\.jp\/([^?#]+)/);
  if (m) return m[1].replace(/\/+$/, '');
  if (href.includes('hb.afl.rakuten.co.jp')) {
    return href.split('?')[0];
  }
  return null;
}

function findSingleItemCard(link: HTMLAnchorElement): HTMLElement {
  const known = link.closest<HTMLElement>('.dui-card.searchresultitem, .searchresultitem');
  if (known) return known;

  let cur: HTMLElement | null = link.parentElement;
  let best: HTMLElement = link.parentElement ?? link;

  for (let depth = 0; depth < 7 && cur && cur !== document.body; depth += 1) {
    const innerLinks = Array.from(cur.querySelectorAll<HTMLAnchorElement>(ITEM_LINK_SELECTOR));
    const distinctKeys = new Set<string>();
    for (const a of innerLinks) {
      const k = extractProductKeyFromHref(a.getAttribute('href') ?? '');
      if (k) distinctKeys.add(k);
      if (distinctKeys.size > 1) break;
    }
    if (distinctKeys.size > 1) {
      break;
    }
    best = cur;
    const text = (cur.textContent ?? '').replace(/[\d,]+\s*円\s*OFF/gi, '');
    if (extractFirstYenPrice(text) !== null) {
      return cur;
    }
    cur = cur.parentElement;
  }

  return best;
}

function extractPriceFromCard(card: HTMLElement): number | null {
  const trackPriceRaw =
    card.getAttribute('data-track-price') ??
    card.querySelector('[data-track-price]')?.getAttribute('data-track-price');
  const trackPrice = parsePriceNumber(trackPriceRaw);
  if (trackPrice !== null) return trackPrice;

  const priceEls = Array.from(
    card.querySelectorAll<HTMLElement>('[class*="price"], .important'),
  );
  for (const el of priceEls) {
    const t = el.textContent ?? '';
    if (t.includes('クーポン') || t.includes('OFF') || t.includes('ポイント')) continue;
    const p = extractFirstYenPrice(t);
    if (p !== null && p > 0) return p;
  }

  const sanitized = (card.textContent ?? '')
    .replace(/[\d,]+\s*円\s*OFF/gi, '')
    .replace(/ポイント\s*[\d,.]+\s*倍/g, '');
  return extractFirstYenPrice(sanitized);
}

function extractTitleFromCard(card: HTMLElement, productKey: string): string {
  const titleEl = card.querySelector(
    'h2 a, h2, [class*="title--"] a, [class*="title"] a, a[title]',
  );
  const direct = (
    titleEl?.getAttribute('title') ??
    titleEl?.textContent ??
    ''
  )
    .replace(/\s+/g, ' ')
    .trim();
  if (direct.length >= 2) return direct;

  let longest = '';
  const links = Array.from(card.querySelectorAll<HTMLAnchorElement>(ITEM_LINK_SELECTOR));
  for (const a of links) {
    if (extractProductKeyFromHref(a.getAttribute('href') ?? '') !== productKey) continue;
    const t = (a.getAttribute('title') ?? a.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (t.length > longest.length) longest = t;
  }
  if (longest.length >= 2) return longest;

  const imgAlt = (card.querySelector('img')?.getAttribute('alt') ?? '').trim();
  return imgAlt;
}

function extractFromDom(doc: Document, pageUrl: URL): {
  items: RawItem[];
  skippedAdCount: number;
  candidateCount: number;
} {
  const usedParam = pageUrl.searchParams.get('used');
  const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>(ITEM_LINK_SELECTOR));
  const items: RawItem[] = [];
  const seen = new Set<string>();
  let skippedAdCount = 0;

  for (const link of links) {
    const href = link.getAttribute('href') ?? '';
    if (href.includes('redirect_rpp')) {
      skippedAdCount += 1;
      continue;
    }

    const productKey = extractProductKeyFromHref(href);
    if (!productKey || seen.has(productKey)) continue;

    const card = findSingleItemCard(link);
    const cardText = card.textContent ?? '';
    const title = extractTitleFromCard(card, productKey);

    if (
      title.includes('[PR]') ||
      cardText.trim().startsWith('[PR]') ||
      cardText.includes('PR広告')
    ) {
      seen.add(productKey);
      skippedAdCount += 1;
      continue;
    }

    const priceJpy = extractPriceFromCard(card);
    if (!title || title.length < 2 || priceJpy === null || priceJpy <= 0) {
      continue;
    }

    seen.add(productKey);
    const isFreeShipping = cardText.includes('送料無料');
    const isUsed =
      usedParam === '1' || cardText.includes('中古') || title.includes('中古');
    const condition: ConditionNormalized = isUsed ? 'used' : 'new';

    items.push({
      site: 'rakuten',
      siteItemId: productKey,
      mode: 'active',
      listingFormat: 'fixed',
      title,
      url: href.startsWith('http') ? href : new URL(href, pageUrl.origin).toString(),
      priceJpy,
      buyoutPriceJpy: null,
      shippingJpy: isFreeShipping ? 0 : null,
      condition,
      flags: [],
    });
  }

  return { items, skippedAdCount, candidateCount: links.length };
}

export const rakutenAdapter: SiteAdapter = {
  site: 'rakuten',
  parserVersion: '2026-12-20.3',

  matchesUrl(url: URL) {
    if (url.hostname !== 'search.rakuten.co.jp' || !url.pathname.startsWith('/search/mall/')) {
      return { matched: false, mode: null };
    }
    return { matched: true, mode: 'active' };
  },

  buildSearchUrl(query: SearchQuery, mode: SearchMode): string | null {
    if (mode === 'sold') return null;
    const encoded = encodeURIComponent(query.keyword.trim());
    const params = new URLSearchParams();
    if (query.conditionFilter === 'new') params.set('used', '0');
    if (query.conditionFilter === 'used') params.set('used', '1');
    if (query.priceMin !== null) params.set('min', String(query.priceMin));
    if (query.priceMax !== null) params.set('max', String(query.priceMax));
    if (query.freeShippingOnly) params.set('f', '2');
    const qs = params.toString();
    return `https://search.rakuten.co.jp/search/mall/${encoded}/${qs ? `?${qs}` : ''}`;
  },

  detectPageStatus(doc: Document) {
    if (detectCommonBlockedPage(doc)) return 'blocked';
    if (extractInitialStateItems(doc).length > 0) return 'ready';
    if (doc.querySelectorAll(ITEM_LINK_SELECTOR).length > 0) return 'ready';
    const text = doc.body?.textContent ?? '';
    if (text.includes('該当する商品がありません') || /\b0\s*件/.test(text)) {
      return 'empty';
    }
    return 'loading';
  },

  extractItems(doc: Document, pageUrl: URL) {
    const usedParam = pageUrl.searchParams.get('used');
    const stateItems = extractInitialStateItems(doc);
    const items: RawItem[] = [];
    const warnings: string[] = [];
    let skippedAdCount = 0;

    if (stateItems.length > 0) {
      const seen = new Set<string>();
      for (const raw of stateItems) {
        const rawUrl = String(raw.originalUrl ?? raw.itemUrl ?? raw.url ?? '').trim();
        const title = String(raw.title ?? raw.name ?? raw.itemName ?? '').trim();
        const adType = String(raw.adType ?? '').toUpperCase();
        const isAd =
          raw.isRpp === true ||
          adType === 'RPP' ||
          rawUrl.includes('redirect_rpp') ||
          title.includes('[PR]');
        if (isAd) {
          skippedAdCount += 1;
          continue;
        }
        const priceNum =
          parsePriceNumber(raw.price) ?? parsePriceNumber(raw.itemPrice);
        if (!title || priceNum === null) continue;

        const fallbackUrl =
          rawUrl ||
          (raw.shop?.urlCode ? `https://www.rakuten.co.jp/${raw.shop.urlCode}/` : pageUrl.href);
        const siteItemId = String(raw.id ?? raw.itemId ?? raw.manageNumber ?? fallbackUrl).trim();
        if (!siteItemId || seen.has(siteItemId)) continue;
        seen.add(siteItemId);

        let shippingJpy: number | null = null;
        if (
          raw.shipping &&
          typeof raw.shipping.price === 'number' &&
          Number.isFinite(raw.shipping.price)
        ) {
          shippingJpy = raw.shipping.price;
        } else if (raw.isFreeShipping === true || raw.postageFlag === 0) {
          shippingJpy = 0;
        }

        const isUsed =
          usedParam === '1' ||
          raw.used === true ||
          raw.isUsed === true ||
          title.includes('中古');

        items.push({
          site: 'rakuten',
          siteItemId,
          mode: 'active',
          listingFormat: 'fixed',
          title,
          url: fallbackUrl.startsWith('http')
            ? fallbackUrl
            : new URL(fallbackUrl, pageUrl.origin).toString(),
          priceJpy: priceNum,
          buyoutPriceJpy: null,
          shippingJpy,
          condition: isUsed ? 'used' : 'new',
          flags: [],
        });
      }

      if (items.length > 0) {
        return {
          items,
          detectedTotalCount: stateItems.length,
          skippedAdCount,
          warnings,
        };
      }
    }

    const domRes = extractFromDom(doc, pageUrl);
    return {
      items: domRes.items,
      detectedTotalCount: domRes.candidateCount > 0 ? domRes.candidateCount : null,
      skippedAdCount: skippedAdCount + domRes.skippedAdCount,
      warnings,
    };
  },
};
