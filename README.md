# 血圧フォト記録

血圧計（A&D UA-651MR 等）の表示を写真と一緒に端末内へ記録・見返しできる、個人用ローカルファーストPWAです。

## 起動方法

```bash
npm install
npm run dev
```

本番ビルドとプレビュー：

```bash
npm run build
npm run preview
```

テストの実行：

```bash
npm test
```

iPhone の Safari で開いた場合は、「共有」→「ホーム画面に追加」から PWA として利用できます。Service Worker により、オフラインでも一覧表示・グラフ確認・手入力記録が動作します。

## GitHub Pages での公開方法（無料アカウント対応）

1. GitHub で新しい **Public（公開）リポジトリ** を作成します（アプリのプログラムのみ公開され、血圧データや写真はリポジトリに含まれません）。
2. このフォルダをリポジトリの `main` ブランチへ push します。
3. GitHub リポジトリの **Settings → Pages → Build and deployment → Source** で **GitHub Actions** を選択します。
4. 自動でビルド・公開が完了したら、表示された `https://<ユーザー名>.github.io/<リポジトリ名>/` を iPhone の Safari で開き、「ホーム画面に追加」してください。

## データの保存場所とプライバシー

- **保存場所**：端末内の IndexedDB（Dexie / `BloodPressurePhotoDB`）に、測定記録と写真（Blob）をそのまま保存します。
- **外部送信なし**：既定では外部サーバーへの送信、解析タグ、広告、外部フォント等の第三者リクエストは一切行いません。
- **書き出し・復元**：CSV書き出し（iPhoneでは共有シート優先、非対応時はファイルダウンロード）および CSV / JSON 読み込み（日時＋値での重複判定付き）に対応しています。

## 写真読み取り方式と限界

- **採用方式**：端末内で完結する「ローカル7セグ簡易判定 + EXIF撮影日時自動入力」を既定としています。読み取り部は `PhotoAnalyzer`（`src/services/photoAnalyzer.ts`）で差し替え可能です。
- **確認画面の原則**：読み取り結果はあくまで「候補」であり、自動保存はしません。保存前に必ず写真と見比べて確認・修正できます。
- **方式の限界**：
  - 強い影、大きな傾き・遠近歪み、画面の反射、撮影距離の極端なズレがあると誤読または未検出になります（その場合は空欄または一部候補のみ表示し、手入力で記録を続けられます）。
  - EXIF撮影日時が含まれない画像（SNS経由やスクリーンショット等）では現在時刻を勝手に補完せず、測定日時は空欄のまま手入力となります。
  - A&D UA-651MR の表示順（上から最高血圧・最低血圧・脈拍）と有効範囲（40〜260）を基準にしているため、異なるレイアウトの機種では調整が必要です。

## AI読み取り（Gemini Vision API）を使う場合の設定手順

横並びの血圧計や影・傾きがある写真でも高精度に読み取りたい場合は、**同意ON**にしたうえで中継サーバー（Cloudflare Workers 無料枠）経由で Gemini API を利用できます。APIキーはリポジトリやアプリ本体には入れません。

### 1. Gemini API キーを取得する（無料枠）
1. Google AI Studio（`https://aistudio.google.com/`）に Google アカウントでログインします。
2. **Get API key → Create API key** からキーを発行し、控えます。

### 2. 中継サーバー（Cloudflare Workers）を作成する（無料枠）
1. Cloudflare（`https://dash.cloudflare.com/`）に無料登録してログインします。
2. 左メニューの **Workers & Pages → Create → Create Worker** を選び、名前（例：`blood-pressure-vision-proxy`）を付けて作成します。
3. **Edit code** を開き、このリポジトリの `worker/index.js` の中身をすべて貼り付けて **Deploy** します。
4. 作成した Worker の **Settings → Variables and Secrets → Add** で次のように登録します：
   - Type: **Secret**
   - Variable name: **`GEMINI_API_KEY`**
   - Value: 手順1で取得した Gemini API キー
5. Worker の公開URL（例：`https://blood-pressure-vision-proxy.あなたのサブドメイン.workers.dev`）を控えます。

### 3. アプリ側で有効にする
1. アプリの「記録する」画面を開き、**「AI読み取り設定」** をタップします。
2. **「AI読み取りを使う（写真を外部の中継サーバー経由でGeminiへ送信することに同意する）」** にチェックを入れます。
3. **中継サーバーURL** に手順2のURLを貼り付けます（端末内にのみ保存されます）。
