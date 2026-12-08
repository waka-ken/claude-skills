# スクリプトプロパティを CLI で更新する（GITHUB_PAT など）

GAS エディタの「プロジェクトの設定」→「スクリプト プロパティ」で値を保存できないときは、
[`scripts/gas-run.sh`](../scripts/gas-run.sh) を使ってコンテナから更新する。

clasp や Apps Script API には、スクリプトプロパティを直接書き込む機能がない。
そのため [`common.gs`](../common.gs) の `setScriptPropertyFromCli` を `clasp run`（Apps Script API の `scripts.run`）で呼んで保存する。

- 更新できるのはシークレットだけ: `GITHUB_PAT` `NOTION_TOKEN` `SLACK_TOKEN` `GEMINI_API_KEY` `WEBHOOK_SECRET` `SLACK_SIGNING_SECRET`
- `GITHUB_PAT` は GitHub API（`GET /user`）で有効か確かめてから保存する。GitHub が受け付けない値は保存しない
- 出力には値を出さず、長さと末尾 4 文字だけを出す

## 初回設定（1 回だけ）

`scripts.run` は、GAS が既定で使う Google 管理の GCP プロジェクトからは呼べない。
自分の GCP プロジェクトに GAS を紐付け、そのプロジェクトの OAuth クライアントでログインする必要がある。

### 0. `setScriptPropertyFromCli` を GAS に反映する

このファイルを追加した PR を main にマージする（GAS への反映は [GAS 自動反映](gas-auto-deploy.md) が行う）。

### 1. GCP プロジェクトを用意して GAS に紐付ける

1. https://console.cloud.google.com/ でプロジェクトを作る（既存のものでもよい）。**プロジェクト番号**を控える
2. そのプロジェクトで「API とサービス」→「ライブラリ」→ **Apps Script API** を有効にする
3. 「OAuth 同意画面」を設定する
   - Google Workspace なら「内部」、個人の Gmail なら「外部」を選び、「テストユーザー」に GAS を実行しているアカウントを追加する
4. GAS エディタ →「プロジェクトの設定」→「Google Cloud Platform（GCP）プロジェクト」→「プロジェクトを変更」に 1 のプロジェクト番号を入れる
5. 紐付けを変えると権限の承認がやり直しになることがある。GAS エディタで任意の関数（例: `testSlackNotifyRoutes`）を 1 回実行し、承認画面が出たら許可する

### 2. OAuth クライアントを作る

GCP の「API とサービス」→「認証情報」→「認証情報を作成」→「OAuth クライアント ID」で作る。

- アプリケーションの種類: **デスクトップ アプリ**
- 作成後に JSON をダウンロードし、リポの外に置く（例: `~/gas-oauth-client.json`）。リポにコミットしない

### 3. API 実行可能としてデプロイする

必要なのはマニフェスト（`appsscript.json`）の `"executionApi": {"access": "MYSELF"}`。**このプロジェクトでは設定済み**（2026-12-08）。
gas-deploy はリモートのマニフェストをそのまま使うので、main マージで消えることはない。

未設定のプロジェクトで設定する場合は、GAS エディタ →「デプロイ」→「新しいデプロイ」→「種類の選択」の **⚙** →「**API 実行可能**」、アクセスできるユーザー「**自分のみ**」で作る。
⚙ を押さないと「ウェブアプリ」になる。⚙ に「API 実行可能」が出ない場合は、Apps Script API（`projects.updateContent`）でマニフェストに上記の項目を直接足してもよい。既存のウェブアプリやコードには影響しない。

`clasp run` は開発モード（保存済みの最新コード）で実行する。このため、コードを更新するたびにこのデプロイを作り直す必要はない。

### 4. ログインする

clasp の通常ログインがまだなら、先にそれを行う（[GAS 自動反映](gas-auto-deploy.md) の手順 2 と同じ）。

```bash
npx @google/clasp@2.4.2 login
```

その後、2 の JSON を使って `clasp run` 用にログインする（ブラウザで Google 認証。VS Code / Cursor が localhost のポートを自動転送する）。

```bash
GAS_SCRIPT_ID='<スクリプト ID>' scripts/gas-run.sh login ~/gas-oauth-client.json
```

- `GAS_SCRIPT_ID` を省くと、GitHub の Actions 変数 `GAS_SCRIPT_ID` を `gh` で読む
- 認証情報はリポ直下の `.gas-run/.clasprc.json` に保存される（git 管理外）。ログインが済めば、ダウンロードした JSON は消してよい

## トークンを更新する

```bash
scripts/gas-run.sh set-property GITHUB_PAT
# GITHUB_PAT の新しい値: （入力は表示されない）
# GITHUB_PAT を更新しました（長さ 93、末尾 abcd、GitHub ユーザー xxx で確認済み）
```

値は入力を隠して読むので、シェルの履歴には残らない。パイプで渡してもよい（例: `pbpaste | scripts/gas-run.sh set-property GITHUB_PAT`）。

## うまくいかないとき

| 症状 | 対応 |
|------|------|
| `API 実行可能のデプロイがありません` | 手順 3 |
| `スコープが足りません` / 401 | GAS エディタ →「概要」→「プロジェクトの OAuth スコープ」を空白区切りで `GAS_OAUTH_SCOPES` に入れ、`login` をやり直す。`*.gs` で使うサービスが増えたら [`scripts/gas-run.sh`](../scripts/gas-run.sh) の `DEFAULT_SCOPES` にも足す |
| `Script function not found` / `setScriptPropertyFromCli がありません` | 手順 0（GAS にまだ反映されていない） |
| 403 / `PERMISSION_DENIED` | GAS が 1 の GCP プロジェクトに紐付いていない。または OAuth クライアントが別のプロジェクトのもの |
| `GitHub が新しい GITHUB_PAT を受け付けませんでした` | トークンの値・有効期限を確認する。保存はされていない |
| `invalid_grant` | ログインが無効になった。手順 4 をやり直す |
