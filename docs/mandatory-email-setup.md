# 必須対応メール監視（GAS）— 停止中（2026-12-17）

実装: [`email_alert_ingestor.gs`](../email_alert_ingestor.gs)  
当初の提案: [`mandatory-email-to-notion-proposal.md`](mandatory-email-to-notion-proposal.md)

Gmail の未読を Gemini で判定し、要対応のものを Notion のオールタスクに起票する機能です。いまは止めています。
Slack への通知はなくしました。再開しても通知は送らず、結果は Notion のタスクで確認します。

## 止まっている仕組み

- `pollEmailAlerts` は、トリガーが動くと自分のトリガーを消して終わります。Gmail・Notion・Gemini には触りません。
- `setupEmailAlertTrigger` と `testEmailAlertIngest` は「停止中」の例外を投げます。うっかり再開しないためです。
- 元の処理は `runEmailAlerts_` に残っています。

## 再開の手順

1. PR で次を変える
   - `pollEmailAlerts` の中身を `runEmailAlerts_()` の呼び出しに戻す
   - `setupEmailAlertTrigger` と `testEmailAlertIngest` の先頭にある `throw` を消す
2. main にマージする（`gas-deploy` が GAS に反映する）
3. GAS エディタで `setupEmailAlertTrigger` を 1 回実行する（15 分ごとの `pollEmailAlerts` が登録される）
4. 「トリガー」に `pollEmailAlerts` があることを確かめる

必要なスクリプトプロパティ:

| キー | 必須 | 内容 |
|------|------|------|
| `EMAIL_MONITOR_ADDRESS` | 必須 | 監視するアドレス。GAS を実行する Google アカウントの本体アドレスかエイリアス |
| `NOTION_TOKEN` | 必須 | 既存 |
| `GEMINI_API_KEY` | 必須 | 既存 |
| `EMAIL_LOOKBACK_AFTER` | 任意 | この日（YYYY-MM-DD）以降のみ監視 |
| `EMAIL_ALERTS_ENABLED` | 任意 | `false` で処理をスキップ |
| `EMAIL_DENYLIST_JSON` | 任意 | 無視する送信元。`addEmailDenylist('addr-or-domain')` で追加 |

`SLACK_TOKEN` は不要です。
