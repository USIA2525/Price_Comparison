import type { SiteKey } from './types';

export interface SearchPreset {
  id: string;
  label: string;
  sites: SiteKey[];
  excludeKeywords: string[];
  strictModelMatch: boolean;
  excludePcBundle: boolean;
}

export const SEARCH_PRESETS: SearchPreset[] = [
  {
    id: 'all',
    label: '全12サイト',
    sites: [
      'mercari',
      'yahoo_auctions',
      'yahoo_fleamarket',
      'amazon',
      'rakuten',
      'yahoo_shopping',
      'surugaya',
      'lashinbang',
      'janpara',
      'pc_koubou',
      'dospara',
      'melonbooks',
    ],
    excludeKeywords: [],
    strictModelMatch: true,
    excludePcBundle: true,
  },
  {
    id: 'pc_parts',
    label: 'PCパーツ',
    sites: [
      'mercari',
      'yahoo_auctions',
      'yahoo_fleamarket',
      'amazon',
      'rakuten',
      'yahoo_shopping',
      'janpara',
      'pc_koubou',
      'dospara',
    ],
    excludeKeywords: ['ファン', 'ケーブル', 'ブラケット', '変換'],
    strictModelMatch: true,
    excludePcBundle: true,
  },
  {
    id: 'hobby',
    label: 'ホビー・同人',
    sites: [
      'surugaya',
      'lashinbang',
      'melonbooks',
      'mercari',
      'yahoo_auctions',
      'yahoo_fleamarket',
      'amazon',
    ],
    excludeKeywords: ['箱なし', '下位賞', 'ポスター'],
    strictModelMatch: false,
    excludePcBundle: false,
  },
  {
    id: 'camera_audio',
    label: '家電・カメラ',
    sites: [
      'mercari',
      'yahoo_auctions',
      'amazon',
      'rakuten',
      'yahoo_shopping',
      'janpara',
    ],
    excludeKeywords: ['ケース', 'カバー', 'フィルム', 'ストラップ', 'リモコン'],
    strictModelMatch: true,
    excludePcBundle: false,
  },
  {
    id: 'game_book',
    label: 'ゲーム・本',
    sites: [
      'surugaya',
      'lashinbang',
      'melonbooks',
      'mercari',
      'yahoo_fleamarket',
      'amazon',
      'rakuten',
    ],
    excludeKeywords: ['攻略本', 'ケースのみ', '特典のみ'],
    strictModelMatch: false,
    excludePcBundle: false,
  },
];
