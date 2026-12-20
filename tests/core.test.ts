import { describe, expect, it } from 'vitest';
import { evaluateFilterFlags } from '../src/core/filter';
import { applyCrossSiteDeduplication, normalizeRawItem } from '../src/core/normalize';
import { computePreviousMinDiff } from '../src/core/price-diff';
import { computeSiteStats } from '../src/core/stats';
import type { SearchQuery } from '../src/core/types';
import { parseYahooClParams } from '../src/core/yahoo-cl-params';
import { amazonAdapter } from '../src/sites/amazon';
import { lashinbangAdapter } from '../src/sites/lashinbang';
import { mercariAdapter } from '../src/sites/mercari';
import { rakutenAdapter } from '../src/sites/rakuten';
import { surugayaAdapter } from '../src/sites/surugaya';
import { yahooFleamarketAdapter } from '../src/sites/yahoo-fleamarket';

const sampleQuery: SearchQuery = {
  id: 'q:rtx3060:all',
  keyword: 'RTX 3060',
  priceMin: null,
  priceMax: 50000,
  conditionFilter: 'all',
  freeShippingOnly: false,
  excludeKeywords: [],
  strictModelMatch: true,
  excludePcBundle: true,
  isPinned: false,
  createdAt: 0,
  lastRunAt: 0,
};

describe('parseYahooClParams', () => {
  it('parses mixed colon and equals delimiters', () => {
    const raw =
      '_cl_link:itm;cconid:z752098860;price:39500;slctp=56000;badnum:12a;';
    const parsed = parseYahooClParams(raw);
    expect(parsed.get('cconid')).toBe('z752098860');
    expect(parsed.getInt('price')).toBe(39500);
    expect(parsed.getInt('slctp')).toBe(56000);
    expect(parsed.getInt('badnum')).toBeNull();
  });
});

describe('filter and deduplication', () => {
  it('flags Ti variant, wrong model, PC bundle, accessory, and junk items', () => {
    expect(evaluateFilterFlags('MSI GeForce RTX 3060 Ti 8GB', sampleQuery)).toContain(
      'variant_mismatch',
    );
    expect(evaluateFilterFlags('GG-RTX3060Ti-E8GB/DF/LHR', sampleQuery)).toContain(
      'variant_mismatch',
    );
    expect(evaluateFilterFlags('MSI GeForce RTX 3050 6GB', sampleQuery)).toContain(
      'model_mismatch',
    );
    expect(evaluateFilterFlags('RTX 3060 搭載 ゲーミングPC', sampleQuery)).toContain(
      'excluded_by_rule',
    );
    expect(evaluateFilterFlags('ASUS用 RTX 3060 冷却 ファン', sampleQuery)).toContain(
      'excluded_by_rule',
    );
    expect(evaluateFilterFlags('Palit GeForce RTX 3060 12GB Dual OC', sampleQuery)).toEqual(
      [],
    );
  });

  it('dedupes Yahoo Auctions cross-listed Yahoo Fleamarket items', () => {
    const flea = normalizeRawItem(
      {
        site: 'yahoo_fleamarket',
        siteItemId: 'z752098860',
        mode: 'sold',
        listingFormat: 'fixed',
        title: 'ZOTAC RTX 3060 12GB',
        url: 'https://paypayfleamarket.yahoo.co.jp/item/z752098860',
        priceJpy: 45900,
        buyoutPriceJpy: null,
        shippingJpy: 0,
        condition: 'used',
        flags: [],
      },
      's1',
      sampleQuery,
      1000,
    );
    const aucCopy = normalizeRawItem(
      {
        site: 'yahoo_auctions',
        siteItemId: 'z752098860',
        mode: 'sold',
        listingFormat: 'fixed',
        title: 'ZOTAC RTX 3060 12GB',
        url: 'https://paypayfleamarket.yahoo.co.jp/item/z752098860',
        priceJpy: 45900,
        buyoutPriceJpy: null,
        shippingJpy: 0,
        condition: 'used',
        flags: ['cross_listed_yahoo_fleamarket'],
        crossSource: 'yahoo_fleamarket',
        crossItemId: 'z752098860',
      },
      's1',
      sampleQuery,
      1000,
    );

    const merged = applyCrossSiteDeduplication([flea, aucCopy]);
    expect(merged[0].flags).not.toContain('deduped_cross_list');
    expect(merged[1].flags).toContain('deduped_cross_list');

    const aucStats = computeSiteStats(merged, 'yahoo_auctions', 'sold');
    expect(aucStats.sampleCount).toBe(0);
    expect(aucStats.excludedCount).toBe(1);
  });
});

describe('site adapters and condition URL builders', () => {
  it('splits Amazon main price and used offer summary and skips AdHolder', () => {
    document.body.innerHTML = `
      <div role="listitem" data-component-type="s-search-result" data-asin="B00AD00001" class="AdHolder">
        <h2>スポンサー RTX 3060</h2>
      </div>
      <div role="listitem" data-component-type="s-search-result" data-asin="B08WHJPBFX">
        <div data-cy="title-recipe"><h2>MSI GeForce RTX 3060 VENTUS 2X 12G OC</h2></div>
        <span class="a-price"><span class="a-price-whole">73,800</span></span>
        <div>無料配送</div>
        <div>こちらからもご購入いただけます ¥63,800 (46点の中古品と新品)</div>
      </div>
    `;
    const res = amazonAdapter.extractItems(
      document,
      new URL('https://www.amazon.co.jp/s?k=rtx+3060'),
    );
    expect(res.skippedAdCount).toBe(1);
    expect(res.items).toHaveLength(2);
    expect(res.items[0].condition).toBe('new');
    expect(res.items[1].condition).toBe('used');
  });

  it('extracts Rakuten items from __INITIAL_STATE__ and DOM fallback', () => {
    document.body.innerHTML = `
      <script>
        window.__INITIAL_STATE__ = {"data":{"ichibaSearch":{"items":[
          {"id":"shop1:1001","title":"【中古】SNOW ゲーム","price":1980,"itemUrl":"https://item.rakuten.co.jp/shop1/1001/","shipping":{"price":0},"used":true},
          {"id":"ad1","title":"[PR] 広告商品","price":999,"itemUrl":"https://rd.rakuten.co.jp/redirect_rpp","isRpp":true}
        ]}}};
      </script>
    `;
    const resState = rakutenAdapter.extractItems(
      document,
      new URL('https://search.rakuten.co.jp/search/mall/SNOW/?used=1'),
    );
    expect(resState.items).toHaveLength(1);
    expect(resState.items[0].priceJpy).toBe(1980);
    expect(resState.items[0].shippingJpy).toBe(0);
    expect(resState.items[0].condition).toBe('used');
    expect(resState.skippedAdCount).toBe(1);

    document.body.innerHTML = `
      <div class="dui-card searchresultitem" data-track-itemid="shop2/2002" data-track-price="2480">
        <h2><a href="https://item.rakuten.co.jp/shop2/2002/">SNOW 中古ソフト</a></h2>
        <div class="price--OX_YW">2,480円</div>
        <div>送料無料</div>
      </div>
    `;
    const resDom = rakutenAdapter.extractItems(
      document,
      new URL('https://search.rakuten.co.jp/search/mall/SNOW/?used=1'),
    );
    expect(resDom.items).toHaveLength(1);
    expect(resDom.items[0].priceJpy).toBe(2480);
    expect(resDom.items[0].shippingJpy).toBe(0);

    // ancestor-walk without searchresultitem class
    document.body.innerHTML = `
      <div class="grid">
        <div class="card-modern">
          <div class="thumb"><a href="https://item.rakuten.co.jp/shop3/3003/"><img alt="Air Key ソフト" /></a></div>
          <div class="title-wrap"><a href="https://item.rakuten.co.jp/shop3/3003/">Air Key ソフト 中古</a></div>
          <div class="price-wrap"><span>2,680</span><span>円</span></div>
        </div>
        <div class="card-modern">
          <div class="title-wrap"><a href="https://item.rakuten.co.jp/shop4/4004/">[PR] 広告アイテム</a></div>
          <div class="price-wrap"><span>6,159</span><span>円</span></div>
        </div>
      </div>
    `;
    const resModern = rakutenAdapter.extractItems(
      document,
      new URL("https://search.rakuten.co.jp/search/mall/Air/"),
    );
    expect(resModern.items).toHaveLength(1);
    expect(resModern.items[0].priceJpy).toBe(2680);
    expect(resModern.skippedAdCount).toBe(1);
  });

  it('extracts Lashinbang items and skips out-of-stock / new-only mode', () => {
    const newQ: SearchQuery = { ...sampleQuery, conditionFilter: 'new' };
    const usedQ: SearchQuery = { ...sampleQuery, conditionFilter: 'used' };
    expect(lashinbangAdapter.buildSearchUrl(newQ, 'active')).toBeNull();
    const usedUrl = lashinbangAdapter.buildSearchUrl(usedQ, 'active');
    expect(usedUrl).toContain('stock=1');
    expect(usedUrl).toContain('pmax=50000');

    document.body.innerHTML = `
      <ul>
        <li class="product_item">
          <a href="/products/detail/2884772" title="SNOW ゲーム ソフト">SNOW ゲーム ソフト</a>
          <div class="price">1,540円</div>
        </li>
        <li class="product_item">
          <a href="/products/detail/2884773">売り切れ商品</a>
          <div class="price">990円 品切れ</div>
        </li>
      </ul>
    `;
    const res = lashinbangAdapter.extractItems(
      document,
      new URL('https://shop.lashinbang.com/products/list?keyword=SNOW&stock=1'),
    );
    expect(res.items).toHaveLength(1);
    expect(res.items[0].priceJpy).toBe(1540);
    expect(res.items[0].condition).toBe('used');
  });

  it('splits Surugaya new and used prices on the same product', () => {
    document.body.innerHTML = `
      <div class="item_box">
        <p class="title"><a href="/product/detail/145055000">MSI GeForce RTX 3060 12GB</a></p>
        <p class="price_teika">新品：￥54,800 税込</p>
        <p class="price">中古：￥36,800 税込</p>
      </div>
    `;
    const res = surugayaAdapter.extractItems(
      document,
      new URL('https://www.suruga-ya.jp/search?search_word=RTX3060'),
    );
    expect(res.items).toHaveLength(2);
    expect(res.items[0].condition).toBe('new');
    expect(res.items[0].priceJpy).toBe(54800);
    expect(res.items[1].condition).toBe('used');
    expect(res.items[1].priceJpy).toBe(36800);
  });

  it('applies new/used query params across sites', () => {
    const newQ: SearchQuery = { ...sampleQuery, conditionFilter: 'new' };
    const usedQ: SearchQuery = { ...sampleQuery, conditionFilter: 'used' };
    expect(rakutenAdapter.buildSearchUrl(newQ, 'active')).toContain('used=0');
    expect(rakutenAdapter.buildSearchUrl(usedQ, 'active')).toContain('used=1');
    expect(mercariAdapter.buildSearchUrl(newQ, 'active')).toContain('item_condition_id=1');
    expect(yahooFleamarketAdapter.buildSearchUrl(newQ, 'active')).toContain('conditions=NEW');
    expect(yahooFleamarketAdapter.buildSearchUrl(usedQ, 'active')).toContain('USED10');
  });
});

describe("computePreviousMinDiff", () => {
  it("computes price drop and rise against previous snapshot", () => {
    const snaps = [
      {
        id: "s1",
        queryId: "q:rtx3060:all",
        site: "mercari" as const,
        mode: "active" as const,
        condition: "all_valid" as const,
        minTotalJpy: 40000,
        medianTotalJpy: 45000,
        p25TotalJpy: 42000,
        p75TotalJpy: 48000,
        sampleCount: 10,
        isReferenceOnly: false,
        capturedAt: 1000,
      },
      {
        id: "s2",
        queryId: "q:rtx3060:all",
        site: "mercari" as const,
        mode: "active" as const,
        condition: "all_valid" as const,
        minTotalJpy: 36000,
        medianTotalJpy: 43000,
        p25TotalJpy: 39000,
        p75TotalJpy: 46000,
        sampleCount: 12,
        isReferenceOnly: false,
        capturedAt: 2000,
      },
    ];
    const diff = computePreviousMinDiff(snaps, "mercari", "active", 36000);
    expect(diff).toEqual({
      previousMinJpy: 40000,
      diffJpy: -4000,
      diffPct: -10,
    });
  });
});
