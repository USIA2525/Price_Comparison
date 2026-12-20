import type { SiteKey } from '../core/types';
import type { SiteAdapter } from './adapter';
import { amazonAdapter } from './amazon';
import { lashinbangAdapter } from './lashinbang';
import { mercariAdapter } from './mercari';
import { rakutenAdapter } from './rakuten';
import { surugayaAdapter } from './surugaya';
import { yahooAuctionsAdapter } from './yahoo-auctions';
import { yahooFleamarketAdapter } from './yahoo-fleamarket';
import { yahooShoppingAdapter } from './yahoo-shopping';

export const SITE_ADAPTERS: Record<SiteKey, SiteAdapter> = {
  mercari: mercariAdapter,
  yahoo_auctions: yahooAuctionsAdapter,
  yahoo_fleamarket: yahooFleamarketAdapter,
  amazon: amazonAdapter,
  rakuten: rakutenAdapter,
  yahoo_shopping: yahooShoppingAdapter,
  surugaya: surugayaAdapter,
  lashinbang: lashinbangAdapter,
};
