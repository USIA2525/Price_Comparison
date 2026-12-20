import type { PageStatus, ParseResult, SearchMode, SearchQuery, SiteKey } from '../core/types';

export interface SiteAdapter {
  site: SiteKey;
  parserVersion: string;
  matchesUrl(url: URL): { matched: boolean; mode: SearchMode | null };
  buildSearchUrl(query: SearchQuery, mode: SearchMode): string | null;
  detectPageStatus(doc: Document): PageStatus;
  extractItems(doc: Document, pageUrl: URL): ParseResult;
}

export function extractFirstYenPrice(text: string): number | null {
  const match = text.match(/(?:¥|￥)\s*([\d,]+)|([\d,]+)\s*(?:円|¥|￥)/);
  if (!match) return null;
  const numStr = (match[1] ?? match[2] ?? '').replace(/,/g, '');
  if (!/^\d+$/.test(numStr)) return null;
  return Number(numStr);
}

export function detectCommonBlockedPage(doc: Document): boolean {
  const title = (doc.title ?? '').toLowerCase();
  const bodyText = (doc.body?.textContent ?? '').slice(0, 2000).toLowerCase();
  return (
    title.includes('robot') ||
    title.includes('captcha') ||
    title.includes('access denied') ||
    title.includes('403') ||
    title.includes('429') ||
    bodyText.includes('ロボットではありません') ||
    bodyText.includes('captcha')
  );
}
