# AI依頼の起動方法

Notion で **`AIステータス` = `AIに依頼`** にすると、jackson-office-api のまとめ役（project-flow Lambda、5 分ごと）が拾って、対象リポへ `repository_dispatch`（`notion-ai-task`）を送ります。

以前は Google Apps Script（`pollAiRequests` / `doPost`）が中継していましたが、2026-12-19 に移行しました。GAS 側の設定は不要です。

## 使い方

1. オールタスクでタスクを用意し、本文に **背景 / やること / 完了条件** を見出しで書く
2. **`GitHubリポジトリ`** をプルダウンから選ぶ
   - 空なら関連プロジェクトの `GitHubリポジトリ` を使う（**単一リポのときのみ**）。ただし空のまま使うときは `種別` = `開発` にする（`種別` もリポも空だと運用タスクとみなされ、起動しない）
   - プロジェクトに複数リポがある場合は、タスク側で 1 つ選ぶ（未選択だと `AI失敗`）
   - 選択肢は自動では同期しない。新しいリポを足したら、Notion のプロパティ設定で選択肢を手で追加する
3. **`AIステータス` = `AIに依頼`** にする
4. 最大約 5 分で:
   - `AIステータス` → `AI設計中`、`タグ` → `進行中`
   - `Dispatch ID` が入る（再依頼では同じ ID を使う）
   - Notion コメント「AI依頼を受け付けました」

運用タスク（`種別` = `運用`、または `種別` も `GitHubリポジトリ` も空のもの）はこの起動の対象外です（まとめ役の運用レーンが受けます）。

## 流れ

```
Notion で AIステータス = AIに依頼
        ↓（最大5分）
jackson-office-api project-flow（checkDevDispatch）
        ↓ Notionコメント
GitHub repository_dispatch (notion-ai-task)
        ↓
Actions: 設計 → 実装 → PR
        ↓ Notionコメント（完了/失敗・対応サマリー）
Notion: AIステータス / PR URL 更新
```

## トラブルシュート

| 症状 | 確認 |
|------|------|
| 何も起きない | `AIステータス` が正確に `AIに依頼` か / 先行タスク（ブロッカー）が済んでいるか |
| リポ未設定 | タスク（優先）またはプロジェクトの `GitHubリポジトリ`（`owner/repo`） |
| 複数リポエラー | タスクの「GitHubリポジトリ」で PR 先を明示選択 |
| `notion-ai-task.yml がありません` | 対象リポのデフォルトブランチに `.github/workflows/notion-ai-task.yml` を置く |
| `読めません` / 起動失敗 | まとめ役のトークン（jackson-office-api 側の設定）が対象リポにアクセスできるか |

実装と設定の詳細は jackson-office-api の `docs/project-flow-orchestrator.md` を参照。
