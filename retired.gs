/**
 * GAS の機能はすべて終了（2026-12-19）
 *
 * - 「AIに依頼」を GitHub に渡す中継は jackson-office-api のまとめ役（project-flow）に移した
 * - 議事録からのタスク化・メール監視・ギャップ監視・毎朝のタスク一覧は廃止
 *
 * ここに残すのは、GAS に残っている時間トリガーの受け口だけ。
 * トリガーが動くと、その関数のトリガーを消して終わる（Notion・GitHub・Gmail・Gemini には触らない）。
 * トリガーが消えたのを確かめたら、Apps Script プロジェクトごと削除してよい。
 */

/** 指定した関数名のトリガーをすべて削除し、削除した件数を返す */
function removeTriggersFor_(handlerName) {
  let removed = 0;
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === handlerName) {
      ScriptApp.deleteTrigger(t);
      removed++;
    }
  });
  return removed;
}

function retire_(handlerName) {
  const removed = removeTriggersFor_(handlerName);
  Logger.log(`${handlerName} は終了済みです。トリガーを ${removed} 件削除しました`);
}

/** 旧: 「AIに依頼」の中継（5 分ごと）。jackson-office-api の project-flow に移行済み */
function pollAiRequests() {
  retire_('pollAiRequests');
}

/** 旧: 議事録からのタスク化（30 分ごと） */
function runDailyTaskReport() {
  retire_('runDailyTaskReport');
}

/** 旧: メール監視 */
function pollEmailAlerts() {
  retire_('pollEmailAlerts');
}

/** 旧: ギャップ監視 */
function pollGapMonitor() {
  retire_('pollGapMonitor');
}

/** 旧: 毎朝のタスク一覧 */
function sendMorningTasks() {
  retire_('sendMorningTasks');
}

/** 残っているトリガーをまとめて消す（GAS エディタから手で 1 回実行してもよい） */
function removeAllTriggers() {
  const triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function (t) {
    ScriptApp.deleteTrigger(t);
  });
  Logger.log(`トリガーを ${triggers.length} 件削除しました`);
}

/** 旧: Notion からの Webhook。何もせずに受け取ったことだけ返す */
function doPost(_e) {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, retired: true })).setMimeType(
    ContentService.MimeType.JSON
  );
}
