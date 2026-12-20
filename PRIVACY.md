# プライバシーポリシー / Privacy Policy

最終更新日 / Last Updated: 2026-12-20

## 日本語

「Price Compare Passive - 横断価格チェック」（以下「本拡張機能」）は、ユーザーのプライバシーを最優先し、**完全ローカル完結**で動作します。

### 1. 取得する情報と処理場所
本拡張機能は、ユーザー自身がブラウザで開いた以下8サイトの公式検索結果ページに表示されている公開商品情報（商品名、価格、送料表示、商品状態、商品リンク）のみをブラウザ内で読み取り、集計します。
- メルカリ (`https://jp.mercari.com/*`)
- Yahoo!オークション (`https://auctions.yahoo.co.jp/*`)
- Yahoo!フリマ (`https://paypayfleamarket.yahoo.co.jp/*`)
- Amazon.co.jp (`https://www.amazon.co.jp/*`)
- 楽天市場 (`https://search.rakuten.co.jp/*`)
- Yahoo!ショッピング (`https://shopping.yahoo.co.jp/*`)
- 駿河屋 (`https://www.suruga-ya.jp/*`)
- らしんばんオンライン (`https://shop.lashinbang.com/*`)

取得したデータおよび検索履歴・日別価格スナップショットは、すべてユーザーの端末内（IndexedDB / `chrome.storage`）にのみ保存されます。

### 2. 外部送信の不存在
本拡張機能は、開発者のサーバーや第三者の解析・広告サービスへ一切データを送信しません。トラッキングCookieやアフィリエイトリンクの自動挿入も行いません。

### 3. 任意機能（ローカルLLM連携）
ユーザーが設定パネルから明示的に有効化・権限許可した場合に限り、ユーザー自身の端末上で稼働するローカルLLMエンドポイント（`http://localhost/*` または `http://127.0.0.1/*`）へ商品名リストを送信してノイズ判定を行います。外部クラウドへの送信は行いません。

### 4. データの削除
Side Panel の「設定」パネル内の「ローカルデータをすべて削除」ボタンから、端末内に保存されたすべての履歴・スナップショットを即座に消去できます。また、拡張機能をアンインストールするとすべての保存データが削除されます。

---

## English

"Price Compare Passive" operates **100% locally** inside your browser.

1. **Data Processed**: Only publicly visible search result listings (titles, prices, shipping indicators, condition labels, and listing URLs) from the 8 supported Japanese marketplaces that you actively open in your browser (`jp.mercari.com`, `auctions.yahoo.co.jp`, `paypayfleamarket.yahoo.co.jp`, `www.amazon.co.jp`, `search.rakuten.co.jp`, `shopping.yahoo.co.jp`, `www.suruga-ya.jp`, `shop.lashinbang.com`).
2. **Storage**: Search queries, parsed results, and daily price snapshots are stored exclusively in local browser storage (`IndexedDB` and `chrome.storage`).
3. **No External Transmission**: No user data, browsing history, or listing data is ever sent to the developer or any third-party server. The extension does not inject affiliate parameters or tracking scripts.
4. **Optional Local LLM**: Only if explicitly enabled and granted permission by the user, listing titles are sent to the user's own local endpoint (`http://localhost/*` or `http://127.0.0.1/*`) for noise classification.
5. **Data Deletion**: All locally stored data can be erased at any time via the Settings panel inside the Side Panel, or by uninstalling the extension.
