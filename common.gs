/**
 * 共通定数・ヘルパー関数
 * notion_task_extractor.gs / github_dispatch.gs / email_alert_ingestor.gs /
 * gap_monitor.gs / morning_tasks.gs から共有
 *
 * 通知は Slack に送らない。結果は Notion（ステータス・コメント）と Console で確認する。
 *
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 * 【稼働中】
 *   pollAiRequests     : Notion の「AIに依頼」を GitHub に渡す（github_dispatch.gs）
 *   doPost             : Notion からの Webhook（WEBHOOK_SECRET を確かめて起動）
 *   runDailyTaskReport : 議事録からのタスク化（notion_task_extractor.gs）
 *
 * 【停止中（2026-12-17）】
 *   pollEmailAlerts  : メール監視（email_alert_ingestor.gs。再開手順はファイル冒頭）
 *   pollGapMonitor   : ギャップ監視（gap_monitor.gs。再開手順はファイル冒頭）
 *   sendMorningTasks : 毎朝のタスク一覧（morning_tasks.gs。廃止予定）
 *   いずれも、トリガーが動くと自分のトリガーを消して終わる。
 *
 * 【スクリプトプロパティ（全スクリプト共通）】
 *
 *   NOTION_TOKEN   : Notionインテグレーショントークン
 *                    取得: https://www.notion.so/my-integrations
 *
 *   GITHUB_PAT     : GitHub PAT（repo + workflow 権限）
 *                    CLI での更新: scripts/gas-run.sh set-property GITHUB_PAT（docs/gas-cli-properties.md）
 *                    AIパイプライン Repository Dispatch 用（github_dispatch.gs）
 *                    ギャップ監視の docs 読み取りにも使用（gap_monitor.gs・停止中）
 *
 *   WEBHOOK_SECRET : Notion Automation → GAS doPost の共有シークレット
 *
 *   TEST_PAGE_ID   : （任意）testAiDispatch() 用の Notion タスクページ ID
 *
 *   GEMINI_API_KEY : Gemini APIキー（無料枠あり）
 *                    取得: https://aistudio.google.com/app/apikey
 *                    email_alert_ingestor.gs / gap_monitor.gs で使用（どちらも停止中）
 *
 *   --- 必須対応メール監視（email_alert_ingestor.gs・停止中）---
 *   EMAIL_MONITOR_ADDRESS : 監視対象のメールアドレス（必須）
 *                           GAS 実行アカウントの Gmail / エイリアスであること
 *   EMAIL_ALERTS_ENABLED  : （任意）'false' で監視停止。未設定・'true' で有効
 *   EMAIL_DENYLIST_JSON   : （任意）無視する From / ドメインの JSON 配列
 *   EMAIL_LOOKBACK_AFTER  : （任意）この日以降のメールのみ監視（YYYY-MM-DD）
 *                           未設定時はコード定数 EMAIL_LOOKBACK_AFTER_DEFAULT を使用
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 */

// ─────────────────────────────────────────────
// 共通定数
// ─────────────────────────────────────────────
const NOTION_VERSION = '2022-06-28';

// ─────────────────────────────────────────────
// トリガー削除
// ─────────────────────────────────────────────
/**
 * 指定した関数名のトリガーをすべて削除し、削除した件数を返す
 * （停止中の機能が自分のトリガーを片付けるのに使う）
 */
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

// ─────────────────────────────────────────────
// Notion APIヘルパー
// ─────────────────────────────────────────────
function notionGet_(token, url) {
  const res = UrlFetchApp.fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Notion-Version': NOTION_VERSION },
    muteHttpExceptions: true,
  });
  return JSON.parse(res.getContentText());
}

function notionPost_(token, url, payload) {
  const res = UrlFetchApp.fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  return JSON.parse(res.getContentText());
}

function notionPatch_(token, url, payload) {
  const res = UrlFetchApp.fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  return JSON.parse(res.getContentText());
}

/**
 * ページへのコメント投稿（結果・進捗の見える化用）
 * 1) Comments API（要: インテグレーションの Insert comments）
 * 2) 失敗時はページ末尾にコールアウト追記（既存の Insert content 権限で可）
 */
function notionCreateComment_(token, pageId, text) {
  const content = String(text || '').slice(0, 1900);
  if (!content || !pageId) return null;

  const commentRes = notionPost_(token, 'https://api.notion.com/v1/comments', {
    parent: { page_id: pageId },
    rich_text: [{ type: 'text', text: { content: content } }],
  });

  if (commentRes && commentRes.object !== 'error') {
    return commentRes;
  }

  const msg = String(commentRes?.message || '');
  const canFallback =
    commentRes?.status === 403 ||
    /insufficient permissions/i.test(msg) ||
    /Insert comments/i.test(msg);

  if (!canFallback) {
    return commentRes;
  }

  // フォールバック: ページ本文末尾に追記
  const appendRes = notionPatch_(token, `https://api.notion.com/v1/blocks/${pageId}/children`, {
    children: [
      {
        object: 'block',
        type: 'callout',
        callout: {
          icon: { type: 'emoji', emoji: '💬' },
          rich_text: [{ type: 'text', text: { content: content } }],
        },
      },
    ],
  });

  if (appendRes && appendRes.object !== 'error') {
    appendRes._fallback = 'page_append';
    return appendRes;
  }
  return commentRes;
}

// ─────────────────────────────────────────────
// CLI からのスクリプトプロパティ更新（scripts/gas-run.sh → clasp run）
// GAS エディタの「プロジェクトの設定」でトークンを保存できない場合の代わりに使う
// 手順: docs/gas-cli-properties.md
// ─────────────────────────────────────────────

// 運用データ（EMAIL_DENYLIST_JSON など）を CLI から壊さないよう、更新できるのはシークレットだけにする
const CLI_WRITABLE_PROPERTIES = ['GITHUB_PAT', 'NOTION_TOKEN', 'GEMINI_API_KEY', 'WEBHOOK_SECRET'];

/**
 * スクリプトプロパティを 1 件更新する（clasp run 専用。末尾 _ 無しは scripts.run から呼ぶため）
 * GITHUB_PAT は GitHub API で有効か確かめてから保存する（無効なトークンで dispatch を止めないため）
 * 戻り値は値そのものを含めない（clasp run の出力やログに残さないため）
 */
function setScriptPropertyFromCli(key, value) {
  if (!CLI_WRITABLE_PROPERTIES.includes(key)) {
    throw new Error(
      `${key} は CLI から更新できません（対象: ${CLI_WRITABLE_PROPERTIES.join(', ')}）`
    );
  }
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) throw new Error('値が空です');

  let verified = '';
  if (key === 'GITHUB_PAT') {
    const res = UrlFetchApp.fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${trimmed}`,
        Accept: 'application/vnd.github+json',
      },
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() !== 200) {
      throw new Error(
        `GitHub が新しい GITHUB_PAT を受け付けませんでした（HTTP ${res.getResponseCode()}）。保存していません`
      );
    }
    verified = `、GitHub ユーザー ${JSON.parse(res.getContentText()).login} で確認済み`;
  }

  PropertiesService.getScriptProperties().setProperty(key, trimmed);
  return `${key} を更新しました（長さ ${trimmed.length}、末尾 ${trimmed.slice(-4)}${verified}）`;
}
