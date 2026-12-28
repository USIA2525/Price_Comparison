export type SiteKey =
  | 'mercari'
  | 'yahoo_auctions'
  | 'yahoo_fleamarket'
  | 'amazon'
  | 'rakuten'
  | 'yahoo_shopping'
  | 'surugaya'
  | 'lashinbang'
  | 'janpara'
  | 'pc_koubou'
  | 'dospara'
  | 'melonbooks';

export type SearchMode = 'active' | 'sold';
export type ConditionFilter = 'all' | 'new' | 'used';
export type ListingFormat = 'fixed' | 'auction';
export type ConditionNormalized = 'new' | 'like_new' | 'used' | 'junk' | 'unknown';

export type ItemFlag =
  | 'shipping_unknown'
  | 'auction_bidding'
  | 'mercari_shops'
  | 'sponsored'
  | 'amazon_used_offer_summary'
  | 'cross_listed_yahoo_fleamarket'
  | 'deduped_cross_list'
  | 'model_mismatch'
  | 'variant_mismatch'
  | 'excluded_by_rule'
  | 'excluded_by_llm';

export type PageStatus = 'ready' | 'empty' | 'blocked' | 'loading';

export type SiteRunStatus =
  | 'queued'
  | 'opening'
  | 'parsing'
  | 'ready'
  | 'empty'
  | 'parse_failed'
  | 'blocked'
  | 'skipped_blocked_today'
  | 'unsupported';

export interface SearchQuery {
  id: string;
  keyword: string;
  priceMin: number | null;
  priceMax: number | null;
  conditionFilter: ConditionFilter;
  freeShippingOnly: boolean;
  excludeKeywords: string[];
  strictModelMatch: boolean;
  excludePcBundle: boolean;
  isPinned: boolean;
  targetPriceJpy?: number | null;
  includeR18?: boolean;
  createdAt: number;
  lastRunAt: number;
}

export interface RawItem {
  site: SiteKey;
  siteItemId: string;
  mode: SearchMode;
  listingFormat: ListingFormat;
  title: string;
  url: string;
  priceJpy: number;
  buyoutPriceJpy: number | null;
  shippingJpy: number | null;
  condition: ConditionNormalized;
  flags: ItemFlag[];
  crossSource?: 'yahoo_fleamarket';
  crossItemId?: string;
}

export interface NormalizedItem extends RawItem {
  pk: string;
  sessionId: string;
  queryId: string;
  canonicalKey: string;
  canonicalPriority: 1 | 2;
  totalJpy: number | null;
  capturedAt: number;
}

export interface ParseResult {
  items: RawItem[];
  detectedTotalCount: number | null;
  skippedAdCount: number;
  warnings: string[];
}

export interface SiteStats {
  site: SiteKey;
  mode: SearchMode;
  minTotalJpy: number | null;
  medianTotalJpy: number | null;
  p25TotalJpy: number | null;
  p75TotalJpy: number | null;
  sampleCount: number;
  excludedCount: number;
  isReferenceOnly: boolean;
}

export interface PriceSnapshot {
  id: string;
  queryId: string;
  site: SiteKey;
  mode: SearchMode;
  condition: 'all_valid';
  minTotalJpy: number | null;
  medianTotalJpy: number | null;
  p25TotalJpy: number | null;
  p75TotalJpy: number | null;
  sampleCount: number;
  isReferenceOnly: boolean;
  capturedAt: number;
}

export interface SearchSessionRecord {
  sessionId: string;
  queryId: string;
  keyword: string;
  startedAt: number;
  siteStatuses: Record<string, SiteRunStatus>;
  siteUrls: Record<string, string>;
}

export type ExtensionMessage =
  | {
      type: 'SEARCH_START';
      query: SearchQuery;
      sites: SiteKey[];
      modes: SearchMode[];
      openInBackground: boolean;
    }
  | {
      type: 'PAGE_PARSED';
      site: SiteKey;
      mode: SearchMode;
      pageUrl: string;
      pageStatus: PageStatus;
      parseResult: ParseResult;
      parserVersion: string;
    }
  | {
      type: 'SESSION_UPDATED';
      sessionId: string;
      updatedAt: number;
    }
  | {
      type: 'SITE_BLOCKED_RESET';
      site: SiteKey;
    }
  | {
      type: 'CLOSE_SEARCH_TABS';
      sessionId?: string;
    }
  | {
      type: 'CONTEXT_SEARCH';
      keyword: string;
    }
  | {
      type: 'GET_ACTIVE_TAB_INFO';
    };

export type PointRates = Partial<Record<SiteKey, number>>;

export interface UserPreferences {
  pointRates: PointRates;
  useEffectivePrice: boolean;
  autoCloseSearchTabs: boolean;
  resaleFeePct: number;
  resaleShippingJpy: number;
}

export interface BasketItem {
  id: string;
  queryId: string;
  keyword: string;
  quantity: number;
  addedAt: number;
}

export const SITE_LABELS: Record<SiteKey, string> = {
  mercari: 'メルカリ',
  yahoo_auctions: 'Yahoo!オークション',
  yahoo_fleamarket: 'Yahoo!フリマ',
  amazon: 'Amazon.co.jp',
  rakuten: '楽天市場',
  yahoo_shopping: 'Yahoo!ショッピング',
  surugaya: '駿河屋',
  lashinbang: 'らしんばん',
  janpara: 'じゃんぱら',
  pc_koubou: 'パソコン工房',
  dospara: 'ドスパラ',
  melonbooks: 'メロンブックス',
};

export const DEFAULT_EXCLUDE_KEYWORDS = [
  'ジャンク',
  '空箱',
  '箱のみ',
  '外箱のみ',
  '故障',
  '不動',
  '部品取り',
  'パーツ取り',
  '動作未確認',
  '通電確認のみ',
];

export const PC_BUNDLE_EXCLUDE_KEYWORDS = [
  'ゲーミングpc',
  'デスクトップpc',
  'ノートpc',
  'ノートパソコン',
  'ガレリア',
  'galleria',
  'alienware',
  'フルセット',
];
