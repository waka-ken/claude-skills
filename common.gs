/**
 * 共通定数・ヘルパー関数
 * notion_task_extractor.gs / morning_tasks.gs / github_dispatch.gs /
 * email_alert_ingestor.gs / gap_monitor.gs から共有
 *
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 * 【スクリプトプロパティ（全スクリプト共通）】
 *
 *   NOTION_TOKEN   : Notionインテグレーショントークン
 *                    取得: https://www.notion.so/my-integrations
 *
 *   GEMINI_API_KEY : Gemini APIキー（無料枠あり）
 *                    取得: https://aistudio.google.com/app/apikey
 *                    email_alert_ingestor.gs / gap_monitor.gs で使用
 *
 *   SLACK_TOKEN    : Slack Bot Token（xoxb-... で始まるもの）
 *                    取得: https://api.slack.com/apps
 *                    必要スコープ: chat:write, im:write
 *
 *   GITHUB_PAT     : GitHub PAT（repo + workflow 権限）
 *                    CLI での更新: scripts/gas-run.sh set-property GITHUB_PAT（docs/gas-cli-properties.md）
 *                    AIパイプライン Repository Dispatch 用（github_dispatch.gs）
 *                    ギャップ監視の Issue/PR/docs 読み取りにも使用（gap_monitor.gs）
 *
 *   WEBHOOK_SECRET : Notion Automation → GAS doPost の共有シークレット
 *
 *   TEST_PAGE_ID   : （任意）testAiDispatch() 用の Notion タスクページ ID
 *
 *   --- 必須対応メール監視（email_alert_ingestor.gs）---
 *   EMAIL_MONITOR_ADDRESS : 監視対象のメールアドレス（必須）
 *                           GAS 実行アカウントの Gmail / エイリアスであること
 *   EMAIL_ALERTS_ENABLED  : （任意）'false' で監視停止。未設定・'true' で有効
 *   EMAIL_DENYLIST_JSON   : （任意）無視する From / ドメインの JSON 配列（自動更新可）
 *   EMAIL_LOOKBACK_AFTER  : （任意）この日以降のメールのみ監視（YYYY-MM-DD）
 *                           未設定時はコード定数 EMAIL_LOOKBACK_AFTER_DEFAULT を使用
 *
 *   SLACK_SIGNING_SECRET  : （任意）Slack Event 署名検証用。未設定なら検証スキップ
 * ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
 */

// ─────────────────────────────────────────────
// 共通定数
// ─────────────────────────────────────────────
const NOTION_VERSION = '2022-06-28';
const SLACK_CHANNEL = 'C0APWTARQJV'; // #all-jackson-office-ワークスペース
const SLACK_USER_DM = 'U0AP2H08DE3'; // wakaken.business へのDM

// ─────────────────────────────────────────────
// Slack通知（DM のみに送信）
// ─────────────────────────────────────────────
function notifySlack_(token, message) {
  postSlackDm_(token, message);
}

/**
 * Slack DM 投稿。成功時は { ok, ts, channel, raw } を返す
 * opt: { thread_ts, reply_broadcast, blocks }
 */
function postSlackDm_(token, message, opt) {
  const payload = {
    channel: SLACK_USER_DM,
    text: message,
  };
  if (opt?.thread_ts) payload.thread_ts = opt.thread_ts;
  if (opt?.reply_broadcast) payload.reply_broadcast = true;
  if (opt?.blocks) payload.blocks = opt.blocks;

  const res = UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  const raw = JSON.parse(res.getContentText() || '{}');
  return {
    ok: !!raw.ok,
    ts: raw.ts || null,
    channel: raw.channel || SLACK_USER_DM,
    error: raw.error || null,
    raw: raw,
  };
}

/**
 * Slack 送信経路の切り分けテスト（DM / チャンネルを明示して各1通）
 * GAS エディタで testSlackNotifyRoutes() を実行する
 */
function testSlackNotifyRoutes() {
  const token = PropertiesService.getScriptProperties().getProperty('SLACK_TOKEN');
  if (!token) throw new Error('SLACK_TOKEN が未設定です');

  const stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm:ss');
  const dmText = `[TEST] GAS→DM only (${stamp})\n経路: postSlackDm_ / channel=${SLACK_USER_DM}`;
  const chText =
    `[TEST] GAS→CHANNEL (${stamp})\n` +
    `経路: chat.postMessage / channel=${SLACK_CHANNEL}\n` +
    'このメッセージが Jackson Office に出れば、GAS Bot がチャンネル投稿可能です。';

  const dmRes = postSlackDm_(token, dmText);
  Logger.log('DM: ' + JSON.stringify({ ok: dmRes.ok, error: dmRes.error, channel: dmRes.channel }));

  const chPayload = { channel: SLACK_CHANNEL, text: chText };
  const chHttp = UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    contentType: 'application/json',
    payload: JSON.stringify(chPayload),
    muteHttpExceptions: true,
  });
  const chRaw = JSON.parse(chHttp.getContentText() || '{}');
  Logger.log(
    'CHANNEL: ' +
      JSON.stringify({ ok: !!chRaw.ok, error: chRaw.error || null, channel: chRaw.channel })
  );

  return {
    dm: { ok: dmRes.ok, error: dmRes.error },
    channel: { ok: !!chRaw.ok, error: chRaw.error || null },
  };
}

/**
 * Slack モーダルを開く（コメント入力用）
 */
function openSlackModal_(token, triggerId, view) {
  const res = UrlFetchApp.fetch('https://slack.com/api/views.open', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    contentType: 'application/json',
    payload: JSON.stringify({ trigger_id: triggerId, view: view }),
    muteHttpExceptions: true,
  });
  return JSON.parse(res.getContentText() || '{}');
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
const CLI_WRITABLE_PROPERTIES = [
  'GITHUB_PAT',
  'NOTION_TOKEN',
  'SLACK_TOKEN',
  'GEMINI_API_KEY',
  'WEBHOOK_SECRET',
  'SLACK_SIGNING_SECRET',
];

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
