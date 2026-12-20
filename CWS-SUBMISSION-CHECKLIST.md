# Chrome Web Store 公開チェックリスト (v1.3.0)

## 1. パッケージ確認
- [ ] `pnpm test && pnpm build && pnpm zip` がエラーなしで完了している
- [ ] `.output/price-compare-passive-1.3.0-chrome.zip` が生成されている
- [ ] `manifest.json` に不要な権限（`tabs`, `<all_urls>` 等）が含まれていない

## 2. ストア掲載素材
- [ ] アイコン 128x128 PNG（`public/icon/128.png` をそのまま利用可）
- [ ] スクリーンショット 1〜3枚（1280x800 または 640x400、PNG/JPEG）
  - 推奨1枚目: 8サイト横断集計＋候補一覧を表示している Side Panel
  - 推奨2枚目: 新品・中古フィルターと相場比較・推移グラフ
  - 推奨3枚目: 設定パネル（ローカル完結・データ削除）
- [ ] プライバシーポリシーURL（GitHub に公開した `PRIVACY.md` の URL）

## 3. プライバシー・権限申告（Developer Dashboard）
- [ ] **Single Purpose**: `README.md` の Justification テンプレートを貼り付け
- [ ] **Permissions**: `sidePanel`, `storage`, `host_permissions`（8ドメイン）, `optional_host_permissions`（localhost）の説明を記入
- [ ] **Data Usage**: 「ユーザーデータを収集・使用しない（No user data collected or transmitted）」を選択し、Limited Use ポリシーに同意
- [ ] **Remote Code**: 「リモートコードを使用しない」を選択
