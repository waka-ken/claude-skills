/**
 * 毎朝のタスク一覧（Slack 送信）— 停止中（2026-12-17）・廃止予定
 * Google Apps Script
 *
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 * Slack に送るだけの機能だったため止めた。タスクは Notion で確認する。
 * 平日 7 時台のトリガー（曜日ぶん複数）が残っている間は sendMorningTasks が呼ばれ、
 * 1 回目の実行で同名のトリガーをすべて消して終わる。
 * トリガーが消えたことを確認したら、このファイルごと削除する。
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 */

/** 停止中: 自分のトリガーをすべて消して終わる。Notion / Slack には触らない */
function sendMorningTasks() {
  const removed = removeTriggersFor_('sendMorningTasks');
  Logger.log(`毎朝のタスク一覧は停止中です（2026-12-17）（トリガー ${removed} 件を削除）`);
}
