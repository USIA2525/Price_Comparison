# Price Compare Passive - 横断価格チェック (v1.3.0)

メルカリ・Yahoo!オークション・Yahoo!フリマ・Amazon.co.jp・楽天市場・Yahoo!ショッピング・駿河屋・らしんばんの公式検索結果を**端末内のみ**で横断集計・相場比較する Chrome / Edge 向け MV3 拡張機能です。

## 主な特徴
- **8サイト横断の受動抽出**: ユーザーが Side Panel から検索を開始したときのみ公式検索タブを開き、表示されたDOMのみをローカルで集計します（自動クロール・自動ログイン・CAPTCHA回避・外部サーバー送信なし）。
- **新品・中古フィルター**: 状態（すべて／新品のみ／中古のみ）を検索URLパラメータとローカルUIの両方で絞り込めます（中古専門のらしんばんは新品のみ指定時に自動スキップ）。
- **ノイズ除去と重複排除**: 型番厳密一致（Ti/Super等・別型番除外）、PC本体・冷却ファン等のアクセサリ除外、Yahoo!オークション×Yahoo!フリマの併売重複排除を自動実行します。
- **相場比較・推移ログ・変動ハイライト**: 出品中と売り切れ・落札相場の比較、日別スナップショットのSVG推移グラフ、前回最安からの価格変動表示、サイト別絞り込みタブ・並び替え・CSV出力を備えています。
- **設定パネル**: 任意オプトインのローカルLLM（`localhost` OpenAI互換API）によるノイズ判定、ブロック自動停止の解除、ローカルデータ全消去に対応しています。

## 開発・ビルド

```bash
pnpm install
pnpm test
pnpm build   # .output/chrome-mv3 を生成
pnpm zip     # Chrome Web Store 提出用 ZIP を .output/ に生成
```

## Chrome Web Store 申請用 権限説明 (Justification テンプレート)

- **Single Purpose**:
  Displays a local side-panel price comparison, condition filter, and price-history summary of search results across eight Japanese marketplaces (Mercari, Yahoo! Auctions, Yahoo! Fleamarket, Amazon.co.jp, Rakuten, Yahoo! Shopping, Surugaya, and Lashinbang) initiated by the user.
- **`sidePanel`**:
  Required to render the comparison summary, site filter tabs, price-history chart, and settings panel alongside the marketplace search tabs.
- **`storage`**:
  Required to persist user filter preferences, active search session state (`storage.session`), and daily circuit-breaker flags locally in the browser.
- **`host_permissions` (8 marketplace domains)**:
  Required to run passive content scripts only on the search result pages of the eight supported marketplaces to extract visible item titles, prices, condition labels, and listing URLs locally. No data is transmitted outside the user's device.
- **`optional_host_permissions` (`http://localhost/*`, `http://127.0.0.1/*`)**:
  Requested only when the user explicitly opts in via the Settings panel to connect their own local LLM server for optional title noise classification.
