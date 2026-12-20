import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'Price Compare Passive - 横断価格チェック',
    version: '1.3.0',
    description:
      'メルカリ・ヤフオク・Yahoo!フリマ・Amazon・楽天市場・Yahoo!ショッピング・駿河屋・らしんばんの閲覧中検索結果を端末内のみで横断集計するローカル完結ツール。',
    permissions: ['sidePanel', 'storage'],
    host_permissions: [
      'https://jp.mercari.com/*',
      'https://auctions.yahoo.co.jp/*',
      'https://paypayfleamarket.yahoo.co.jp/*',
      'https://www.amazon.co.jp/*',
      'https://search.rakuten.co.jp/*',
      'https://shopping.yahoo.co.jp/*',
      'https://www.suruga-ya.jp/*',
      'https://shop.lashinbang.com/*',
    ],
    optional_host_permissions: [
      'http://localhost/*',
      'http://127.0.0.1/*',
    ],
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      96: 'icon/96.png',
      128: 'icon/128.png',
    },
    action: {
      default_title: '横断価格チェックを開く',
      default_icon: {
        16: 'icon/16.png',
        32: 'icon/32.png',
        48: 'icon/48.png',
        96: 'icon/96.png',
        128: 'icon/128.png',
      },
    },
  },
});
