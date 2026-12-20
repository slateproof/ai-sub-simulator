# AIサブスク損益分岐シミュレーター（静的プロトタイプ）

[`PLAYBOOK.md`](../../PLAYBOOK.md) §3に基づく、受け口A（購入不要・ゼロクリック検索耐性）の中核となるブラウザ完結型の無料静的ミニツールです。

## ファイル構成

| ファイル | 役割 |
| :- | :- |
| `index.html` | 静的HTML本体（外部CDN依存ゼロ・オフライン動作・プライバシー完結） |
| `styles.css` | レスポンシブ＆印刷対応の汎用ダッシュボードスタイル |
| `calculator.js` | 公開USD定価テーブル・コスト計算・適正化診断・損益分岐試算の純粋ロジック（ブラウザ / Node.js両対応UMD） |
| `app.js` | DOM連携・プリセット切替・比較バー描画・クリップボードコピー |
| `calculator.test.mjs` | Node.js標準テストランナー（`node --test`）による計算ロジック全網羅テスト |

## ローカル確認・テスト実行方法

1. **ブラウザでの動作確認**
   - `index.html`を直接ブラウザで開く（`file://`でも動作）、または任意の静的サーバー（例：`python3 -m http.server 8000`）で配信して確認します。
2. **単体テストの実行**（外部パッケージ不要・Node.js 18+）
   ```bash
   node --test 20_domains/ventures/ai-media/drafts/simulator/calculator.test.mjs
   ```

## ピボット耐性（別ジャンルへの横展開設計）

`PLAYBOOK.md` §5の28日判定で非AIジャンル（普通徴収・転職条件比較・学習スケジュール計算等）へ横展開する場合は、以下をそのまま再利用できます。

- `styles.css`の2カラム入力／KPIカード／比較バー／診断カード／共有コピーのUI構造
- `calculator.js`の「設定定数（`PLANS` / `PRESETS`）＋純粋計算関数（`simulate`）＋共有テキスト生成（`buildShareTexts`）」の分離構造

## 公開前チェックリスト（Phase 1実施時）

- [ ] `index.html`末尾の導線リンク3か所（`href="#...-placeholder"`）を公開用URLへ差し替え、あわせて`data-placeholder="..."`属性も削除する。
- [ ] `calculator.js`の`PLANS`（公開USD定価）と`PRICE_REFERENCE_DATE`を公開時点の公式ページと照合する。
- [ ] 公開先リポジトリ（GitHub Pages / Cloudflare Pages等）は既存個人IDと完全分離した新規匿名アカウントで運用する。
- [ ] 機密情報・個人情報（本名・個人金額・既存ID・ローカルパス・トークン）の混入がゼロであることを再確認する。
