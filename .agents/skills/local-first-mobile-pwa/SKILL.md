---
name: local-first-mobile-pwa
description: Builds a single-user, local-first mobile PWA with IndexedDB storage, camera/photo input, CSV export via the iOS share sheet, and offline support. Use when scaffolding or changing the app shell, data layer, export/import, or PWA setup for a personal health record app. Don't use for multi-user services, login systems, or cloud-synced backends.
---

# ローカルファーストなモバイルPWA

## 構成の既定値
- Vite + React + TypeScript。PWA化は vite-plugin-pwa（manifest、Service Worker、ホーム画面追加）。
- データは Dexie（IndexedDB）。写真は Blob のまま記録と一緒に保存し、表示用に object URL を作る。base64でDBを膨らませない。
- EXIF読み取りは exifr。グラフは軽量なSVG自作か小さなライブラリを1つだけ。大きなUIフレームワークは入れない。
- バックエンドなしで完結させる。外部APIが必要になったら、その時点で方式と同意を本人に確認する。

## UIの作法
- 日本語UI。数字は大きく、タップ領域は44px以上、片手で操作できること。
- 起動したらすぐ「記録する」が押せること。朝晩毎日使う道具として、画面遷移を最小にする。
- カメラ撮影と写真選択の両方を用意する（`<input type="file" accept="image/*" capture="environment">` と通常のファイル選択）。
- 一覧は新しい順、サムネイル付き。編集・削除（確認付き）ができること。
- 直近7日平均と30日平均、期間切替（7日／30日／90日／全期間）付きの推移グラフを用意する。

## 書き出し・読み込み
- CSV書き出しは Web Share API（`navigator.share` に File を渡す）を優先し、使えない環境ではダウンロードにフォールバックする。iPhoneのSafariではダウンロードリンク方式が効かないことがある。
- CSV／JSON読み込みで復元できるようにし、重複は測定日時＋値で判定して増やさない。
- 書き出しファイル名は日付入り（例: `blood-pressure-2026-12-28.csv`）。

## 検証
- ビルドとテストを通してから完了を報告する。
- ブラウザでモバイル幅（390px前後）を確認し、主要画面のスクリーンショットを添える。
- オフラインでも一覧表示と手入力記録が使えることを確認する。
- 実データではなくダミーデータでテストする。
