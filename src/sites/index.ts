import type { SiteKey } from '../core/types';
import type { SiteAdapter } from './adapter';
import { amazonAdapter } from './amazon';
import { dosparaAdapter } from './dospara';
import { janparaAdapter } from './janpara';
import { lashinbangAdapter } from './lashinbang';
import { melonbooksAdapter } from './melonbooks';
import { mercariAdapter } from './mercari';
import { pcKoubouAdapter } from './pc-koubou';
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
  janpara: janparaAdapter,
  pc_koubou: pcKoubouAdapter,
  dospara: dosparaAdapter,
  melonbooks: melonbooksAdapter,
};
