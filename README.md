# Claude Code 開発環境（Docker）

このリポジトリは **Docker コンテナ内で Claude Code を実行する** ための開発環境です。

## 前提条件

- Docker Desktop または Docker Engine
- Docker Compose v2
- Cursor または VS Code（Dev Containers 拡張機能推奨）
- ホスト側に GitHub 用 SSH 鍵（`~/.ssh`）があること（推奨）

## セットアップ

### 方法 A: Cursor / VS Code でコンテナ内開発（推奨）

1. このリポジトリを Cursor で開く
2. コマンドパレット（`Ctrl+Shift+P`）→ **Dev Containers: Reopen in Container**
3. 初回ビルド完了後、ターミナルで認証:

```bash
claude
```

ブラウザ認証が完了すれば、以降はコンテナ再ビルド後も `~/.claude` ボリュームに認証情報が保持されます。
Claude Code 拡張・ESLint・Prettier は初回に自動でインストールされ、ボリュームに保持されるため再ビルド後に入れ直す必要はありません。
方法 A と方法 B は同じコンテナ・同じボリュームを使うため、どちらで認証しても共有されます。

### 方法 B: docker compose でシェルに入る

```bash
cp .env.example .env   # API キーを使う場合のみ編集
chmod +x scripts/dev-shell.sh
./scripts/dev-shell.sh
```

コンテナ内で Claude Code を起動:

```bash
claude --version
claude
```

`docker compose up -d` のあとに VS Code / Cursor の **Attach to Running Container** で繋ぐ場合も、
拡張（`devcontainer.json` の `customizations.vscode.extensions`）は自動で入ります。
コンテナ起動時に `.devcontainer/install-extensions.sh` がエディタの接続を最大 10 分待ち、未インストールのものだけ入れます。
10 分以上経ってから繋いだ場合は、コンテナ内で `sh .devcontainer/install-extensions.sh` を実行します。

## マウント一覧

| ホスト | コンテナ | 用途 |
|--------|----------|------|
| ワークスペース | `/workspace` | リポジトリ本体 |
| Docker volume `claude-config` | `/home/node/.claude` | Claude Code 認証・設定の永続化 |
| Docker volume `gh-config` | `/home/node/.config/gh` | `gh auth login` の永続化 |
| Docker volume `vscode-extensions` / `cursor-extensions` | `/home/node/.vscode-server/extensions` / `/home/node/.cursor-server/extensions` | エディタ拡張の永続化 |
| `${HOME}/.ssh` | `/home/node/.ssh` | GitHub SSH 鍵（rw） |
| `${HOME}/.gitconfig` | `/home/node/.gitconfig` | git 作者情報（ro） |

Dev Container も `docker-compose.yml` を使うため、`${HOME}` を参照します（WSL / Linux のホームを想定）。

## 認証

### Claude Code

| 方法 | 手順 |
|------|------|
| OAuth（推奨） | コンテナ内で `claude` を実行し、ブラウザでログイン |
| API キー | `.env` に `ANTHROPIC_API_KEY` を設定 |

認証情報は Docker ボリューム `claude-config` に永続化されます。

### GitHub（git push / gh）

ホストの `~/.ssh` をコンテナにマウントし、SSH で GitHub に接続する想定です。

**前提**

- ホストに `~/.ssh/id_ed25519`（または `id_rsa`）など GitHub 登録済みの鍵がある
- 秘密鍵の権限は `600`、ディレクトリは `700`（`postCreate` でも軽く整える）

**動作確認（コンテナ内）**

```bash
ls -la ~/.ssh
ssh -T git@github.com
```

成功例: `Hi <user>! You've successfully authenticated...`

**gh CLI（PR 作成・API 操作用、初回のみ）**

git の push / pull は SSH 鍵で動きますが、`gh`（PR 作成など）は別にログインが必要です。
ログイン情報は Docker ボリューム `gh-config` に保持されるため、再ビルド後もやり直しは不要です。

```bash
gh auth login -h github.com -p ssh -w   # 表示されたコードをブラウザで入力。SSH 鍵のアップロードは Skip
gh auth status
```

**フォールバック（SSH が使えない場合）**

```bash
gh auth login
# Git operations は HTTPS を選択
git -c credential.helper='!gh auth git-credential' push https://github.com/OWNER/REPO.git BRANCH
```

`gh` のトークン認証は HTTPS 向けです。`origin` が `git@github.com:...` のままだと SSH 鍵が必要になります。

## よく使うコマンド

```bash
# イメージをビルド
docker compose build

# バックグラウンド起動
docker compose up -d

# コンテナに入る
docker compose exec claude-dev bash

# 停止
docker compose down
```

設定変更（マウント追加など）後は **Rebuild Container** または `docker compose up -d --build` が必要です。
ボリュームごと初期化したい場合（認証・拡張もリセットされます）は `docker compose down -v` を使います。

## ディレクトリ構成

```
.devcontainer/
  Dockerfile          # Claude Code + 開発ツール
  devcontainer.json   # Cursor/VS Code 用設定
  install-extensions.sh  # 拡張の自動インストール（Attach でも動く）
docker-compose.yml    # スタンドアロン実行用
scripts/dev-shell.sh  # コンテナ起動ヘルパー
scripts/gas-deploy.sh # *.gs を Apps Script へ反映（GitHub Actions から実行）
.github/workflows/gas-deploy.yml  # main マージで GAS 自動反映
common.gs             # GAS 共通ヘルパー
github_dispatch.gs    # Notion → GitHub Dispatch 中継（GAS）
notion_task_extractor.gs  # 議事録 → Notion タスク化（GAS）
email_alert_ingestor.gs  # 必須対応メール監視 → Notion（GAS・停止中）
gap_monitor.gs        # ギャップ監視 → Notion（GAS・停止中）
morning_tasks.gs      # 毎朝のタスク一覧（GAS・停止中・廃止予定）
docs/notion-claude-pipeline-spec.md  # AIパイプライン仕様
docs/mandatory-email-setup.md        # メール監視（停止中・再開手順）
```

## GAS で動いている機能

Slack への通知は送りません。結果は Notion（ステータス・コメント）と Apps Script の実行ログで確認します。

| 機能 | 関数 | 状態 |
|------|------|------|
| 「AIに依頼」を GitHub に渡す | `pollAiRequests`（5 分ごと） | 稼働中 |
| Notion からの Webhook | `doPost`（`WEBHOOK_SECRET` で認証） | 稼働中 |
| 議事録からのタスク化 | `runDailyTaskReport` | 稼働中 |
| メール監視（Gmail → Notion） | `pollEmailAlerts` | 停止中（2026-12-17）。再開手順: [docs/mandatory-email-setup.md](docs/mandatory-email-setup.md) |
| ギャップ監視（docs → Notion） | `pollGapMonitor` | 停止中（2026-12-17）。再開手順: [gap_monitor.gs](gap_monitor.gs) の冒頭 |
| 毎朝のタスク一覧 | `sendMorningTasks` | 停止中（2026-12-17）。廃止予定 |

停止中の関数は、トリガーが動くと自分のトリガーを消して終わります。

## Notion × Claude 自動開発パイプライン

仕様とセットアップ手順:

- [仕様](docs/notion-claude-pipeline-spec.md)
- [Notion Automation](docs/notion-automation-setup.md)
- [GitHub Actions 導入](docs/github-actions-setup.md)
- [GAS 自動反映（main マージ → Apps Script）](docs/gas-auto-deploy.md)
- [スクリプトプロパティを CLI で更新（GITHUB_PAT など）](docs/gas-cli-properties.md)
- [必須対応メール → Notion 提案](docs/mandatory-email-to-notion-proposal.md)
- [必須対応メール監視（停止中・再開手順）](docs/mandatory-email-setup.md)
