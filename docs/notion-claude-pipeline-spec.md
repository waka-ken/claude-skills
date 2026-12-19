# Notion ✕ Claude Code 自動開発パイプライン — 最終構成仕様

## 1. 全体システム構造（データの流れ）

タスク管理（Notion）、中継（jackson-office-api のまとめ役）、実行（GitHub Actions）の3つが、以下の流れで完全に連携する。

```
[ 1. Notion（司令塔） ]
  │  ・タスク本文に仕様を書く
  │  ・AIステータスを「AIに依頼」に変更
  ▼ 【5 分ごとの確認】
[ 2. jackson-office-api project-flow（中継役） ] ※checkDevDispatch
  │  ・タスク本文（背景/やること/完了条件）を取得
  │  ・タスクの GitHubリポジトリ（無ければプロジェクト）を解決
  │  ・Repository Dispatch API を呼び出す
  ▼ 【GitHub API (HTTPS POST)】
[ 3. GitHub Actions（実行役：公式 Claude Code Action） ]
     ├─ 【Phase 1: 設計】コード解析 ➔ `.ai_todo.md` 生成 ➔ AIステータス=AI実装中
     └─ 【Phase 2: 実装】手順書どおり修正＆テスト ➔ PR作成 ➔ PR URL / AIステータス更新
```

## 2. Notion データ設計

### 方針

| 置き場 | 役割 |
|--------|------|
| **ページ本文** | タスク定義の正（背景 / やること / 完了条件） |
| **プロパティ** | AI メタ情報（進捗・PR・エラー・Dispatch ID）＋ **PR 先リポ**（`GitHubリポジトリ`） |
| **プロジェクトDB** | 業務上のプロジェクト紐付け。`GitHubリポジトリ` はフォールバック用（任意） |

### [DB]オールタスク管理 — AIメタ用プロパティ

| プロパティ | 型 | 用途 |
|------------|-----|------|
| `AIステータス` | select | `AIに依頼` / `AI設計中` / `AI実装中` / `PR作成済` / `AI失敗` |
| `GitHubリポジトリ` | **select** | PR 作成先。選択肢は手で管理する |
| `PR URL` | url | 作成された PR |
| `AI最終エラー` | text | 失敗時メッセージ |
| `Dispatch ID` | text | 冪等・追跡用 |
| `タグ` | status | 人用進捗（`未着手` / `進行中` / `完了`） |

> `領域（FE / BE）` は削除済み（未使用のため）。

### リポ解決ルール

1. タスクの `GitHubリポジトリ`（select・プルダウン）
2. 未設定なら、関連プロジェクトの `GitHubリポジトリ`（フォールバック）
   - プロジェクト側はカンマ区切り複数可（例: `waka-ken/a, waka-ken/b`）
   - **単一**ならそのままフォールバック
   - **複数**ならタスク側の明示選択を必須（連結文字列をそのまま Dispatch すると GitHub 404 になる）
3. どちらも無ければ `AI失敗`

**選択肢の管理:** 自動では同期しない。プロジェクトDBにリポを追加したら、タスクDBの `GitHubリポジトリ` の選択肢にも手で追加する。

**種別:** リポを空のまま（プロジェクトのフォールバック）で使うタスクは `種別` = `開発` にする。`種別` もリポも空だと運用タスクとみなされ、起動しない。

## 3. 使用ツールとそれぞれの役割

| ツール名 | 役割 | 処理内容 |
|----------|------|----------|
| Notion | 司令塔 | 本文で仕様、`AIステータス` で起動、AIメタで進捗把握 |
| jackson-office-api project-flow | 中継 | 5 分ごとに `AIに依頼` を確認 → 本文取得 → リポ解決 → Repository Dispatch |
| GitHub Actions | 実行 | クローンし Claude を実行 |
| Claude API（Phase 1） | 設計 | `.ai_todo.md` 生成 |
| 公式 Claude Code Action（Phase 2） | 実装 | コード修正・テスト・PR |

## 4. 中継（jackson-office-api のまとめ役）

2026-12-19 に Google Apps Script から jackson-office-api の project-flow Lambda（`checkDevDispatch`）へ移行した。実装と設定の正は jackson-office-api の `docs/project-flow-orchestrator.md`。

### 処理

1. 5 分ごとに `AIステータス=AIに依頼` のタスクを取得（運用タスクは対象外）
2. 先行タスク（ブロッカー）が済んでいなければ待つ
3. `GitHubリポジトリ` を解決（タスク優先 → プロジェクトフォールバック。決まらなければ `AI失敗`）
4. 対象リポのデフォルトブランチに `.github/workflows/notion-ai-task.yml` があるか確認（無ければ `AI失敗`）
5. ブロック API で本文を取得し「背景 / やること / 完了条件」を抽出
6. `AIステータス=AI設計中`、`Dispatch ID`（再依頼は同じ ID）、`タグ=進行中`、`AI最終エラー` を空に → Notion コメント「受付」
7. `POST /repos/{owner}/{repo}/dispatches`（`event_type: notion-ai-task`）
8. 失敗: `AI失敗` + `AI最終エラー` + Notion コメント。一時的なエラー（5xx・ネットワーク）は状態を変えずに次の回でやり直す

GAS にあった「同趣旨タスクの重複スキップ（タイトルの類似度判定）」は移していない。

### Repository Dispatch payload（client_payload）

| キー | 内容 |
|------|------|
| `notion_page_id` | タスクページ ID |
| `title` | タスクタイトル |
| `background` / `todo` / `done_criteria` | 本文から抽出 |
| `body_markdown` | 本文の Markdown |
| `repository` | 起動先リポ（`owner/name`） |
| `dispatch_id` | Dispatch ID |

## 5. Notion からの起動

Notion オートメーション（Webhook）は使わない。まとめ役が 5 分ごとに確認する。

詳細: [`docs/notion-automation-setup.md`](notion-automation-setup.md)

## 6. GitHub Actions（対象リポ）

- トリガー: `repository_dispatch` / `notion-ai-task`
- Phase 1: 設計 → `.ai_todo.md` → Notion `AI実装中` + 設計コメント
- Phase 2: Claude Code Action → PR → Notion `PR作成済` + `PR URL` + **結果コメント**
- 失敗: `AI失敗` + `AI最終エラー` + コメント
- サンプル: [`docs/workflows/notion-ai-task.yml`](workflows/notion-ai-task.yml)

## 7. なぜこの構成か

- Notion ボード1枚で横断進捗が分かる（AIメタプロパティ）
- 本文で仕様を固定し、設計AI → `.ai_todo.md` → 実装AIで迷子を防ぐ
- ヘッドレス: `AIステータス` を変えるだけで PR まで到達する
