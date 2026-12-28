import { describe, expect, it } from 'vitest';
import type { SearchQuery } from '../src/core/types';
import { dosparaAdapter } from '../src/sites/dospara';
import { janparaAdapter } from '../src/sites/janpara';
import { lashinbangAdapter } from '../src/sites/lashinbang';
import { melonbooksAdapter } from '../src/sites/melonbooks';
import { pcKoubouAdapter } from '../src/sites/pc-koubou';
import { surugayaAdapter } from '../src/sites/surugaya';

const baseQuery: SearchQuery = {
  id: 'q:test',
  keyword: 'RTX 3060',
  priceMin: 10000,
  priceMax: 60000,
  conditionFilter: 'all',
  freeShippingOnly: false,
  excludeKeywords: [],
  strictModelMatch: true,
  excludePcBundle: true,
  isPinned: false,
  includeR18: false,
  createdAt: 0,
  lastRunAt: 0,
};

describe('v1.5.0 new sites & R18 support', () => {
  it('builds search URLs for janpara, pc_koubou, dospara, and melonbooks', () => {
    const jUrl = janparaAdapter.buildSearchUrl(baseQuery, 'active');
    expect(jUrl).toContain('KEYWORDS=RTX+3060');
    expect(jUrl).toContain('MINPRICE=10000');

    const pUrl = pcKoubouAdapter.buildSearchUrl(baseQuery, 'active');
    expect(pUrl).toContain('/user_data/search.php?q=RTX+3060');

    const dUrl = dosparaAdapter.buildSearchUrl(baseQuery, 'active');
    expect(dUrl).toContain('/products/all-item?q=RTX+3060');

    const mUrl = melonbooksAdapter.buildSearchUrl(baseQuery, 'active');
    expect(mUrl).toContain('adult_view=0');
  });

  it('applies includeR18 flags on melonbooks, surugaya, and lashinbang', () => {
    const r18Query: SearchQuery = { ...baseQuery, keyword: '同人誌', includeR18: true };
    expect(melonbooksAdapter.buildSearchUrl(r18Query, 'active')).toContain('adult_view=1');
    expect(surugayaAdapter.buildSearchUrl(r18Query, 'active')).toContain('adult_s=3');
    expect(surugayaAdapter.buildSearchUrl(baseQuery, 'active')).toContain('adult_s=1');
    expect(lashinbangAdapter.buildSearchUrl(r18Query, 'active')).toContain('adult=1');
    expect(lashinbangAdapter.buildSearchUrl(baseQuery, 'active')).not.toContain('adult=1');
  });
});
