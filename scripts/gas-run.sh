#!/usr/bin/env bash
# CLI から GAS のスクリプトプロパティを更新する（clasp run で setScriptPropertyFromCli を呼ぶ）
# GAS エディタの「プロジェクトの設定」でトークンを保存できないときの代わり。手順: docs/gas-cli-properties.md
#
# 使い方:
#   scripts/gas-run.sh login <OAuth クライアントの JSON>   # 初回 1 回（clasp run 用のログイン）
#   scripts/gas-run.sh set-property GITHUB_PAT              # 値は入力を隠して読む（パイプでも可）
#
# 環境変数:
#   GAS_SCRIPT_ID    : （任意）スクリプト ID。未設定なら GitHub の Actions 変数 GAS_SCRIPT_ID を gh で読む
#   GAS_OAUTH_SCOPES : （任意）login で許可するスコープ（空白区切り）。未設定ならマニフェストの oauthScopes、
#                      それも無ければ下の DEFAULT_SCOPES
# 前提: ~/.clasprc.json（`npx @google/clasp@2.4.2 login` の結果。マニフェスト取得に使う）
set -euo pipefail

# gas-deploy.sh と同じ版（.clasprc.json の形式が版で変わるため）
CLASP_VERSION=2.4.2

# scripts.run は「スクリプトが使う全スコープ」を持つトークンでないと 401 になる。
# GAS エディタ →「概要」→「プロジェクトの OAuth スコープ」と一致させる（*.gs で使うサービスが増えたら足す）
DEFAULT_SCOPES=(
  https://www.googleapis.com/auth/script.external_request # UrlFetchApp
  https://www.googleapis.com/auth/script.scriptapp        # ScriptApp（トリガー）
  https://mail.google.com/                                # GmailApp
  https://www.googleapis.com/auth/userinfo.email          # Session.getEffectiveUser
)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# clasp run 用の作業ディレクトリ。clasp login --creds の認証情報（.clasprc.json）もここに保存される。
# gas-deploy.sh の .gas-deploy/ は毎回消されるため分ける
RUN_DIR="$ROOT_DIR/.gas-run"

clasp() { (cd "$RUN_DIR" && npx --yes "@google/clasp@${CLASP_VERSION}" "$@"); }
die() { echo "エラー: $*" >&2; exit 1; }

resolve_script_id() {
  if [[ -z "${GAS_SCRIPT_ID:-}" ]]; then
    command -v gh > /dev/null || die "GAS_SCRIPT_ID を設定してください（GAS エディタ →「プロジェクトの設定」→「スクリプト ID」）"
    GAS_SCRIPT_ID="$(gh variable get GAS_SCRIPT_ID 2> /dev/null)" \
      || die "GAS_SCRIPT_ID を取得できません。環境変数で渡してください"
  fi
}

# マニフェスト（appsscript.json）だけをリモートから取る。clasp run はローカルのマニフェストで
# executionApi（API 実行可能デプロイ）の有無を確かめるため
prepare_run_dir() {
  [[ -f "$HOME/.clasprc.json" ]] || die "先に clasp にログインしてください: npx @google/clasp@${CLASP_VERSION} login"
  resolve_script_id
  mkdir -p "$RUN_DIR"
  chmod 700 "$RUN_DIR"
  # projectId（GCP）は login 後の Apps Script API 有効化で使う。無いと clasp が対話で尋ねてくる
  printf '{"scriptId":"%s","rootDir":".","projectId":"%s"}\n' "$GAS_SCRIPT_ID" "${1:-}" > "$RUN_DIR/.clasp.json"
  find "$RUN_DIR" -maxdepth 1 -type f ! -name .clasp.json ! -name .clasprc.json -delete
  clasp pull > /dev/null
  find "$RUN_DIR" -maxdepth 1 -type f ! -name .clasp.json ! -name .clasprc.json ! -name appsscript.json -delete
  node -e '
    const m = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    process.exit(m.executionApi && m.executionApi.access ? 0 : 1);
  ' "$RUN_DIR/appsscript.json" \
    || die "API 実行可能のデプロイがありません。GAS エディタ →「デプロイ」→「新しいデプロイ」→ 種類「API 実行可能」（アクセス: 自分のみ）を作ってください"
}

cmd_login() {
  local creds="${1:-}"
  [[ -n "$creds" && -f "$creds" ]] || die "OAuth クライアント（デスクトップ アプリ）の JSON のパスを指定してください"
  creds="$(cd "$(dirname "$creds")" && pwd)/$(basename "$creds")"
  local project_id
  project_id="$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).installed?.project_id || "")' "$creds")" \
    || die "OAuth クライアントの JSON を読めません"
  [[ -n "$project_id" ]] || die "OAuth クライアントの種類が「デスクトップ アプリ」ではありません（JSON に installed.project_id がありません）"
  prepare_run_dir "$project_id"

  # clasp login --creds はマニフェストの oauthScopes を許可対象にする。リモートのマニフェストは
  # スコープ自動検出で oauthScopes を持たないことが多いため、手元のコピーにだけ書き足す（push はしない）
  local scopes
  if [[ -n "${GAS_OAUTH_SCOPES:-}" ]]; then
    read -r -a scopes <<< "$GAS_OAUTH_SCOPES"
  else
    scopes=("${DEFAULT_SCOPES[@]}")
  fi
  node -e '
    const fs = require("fs");
    const [file, ...scopes] = process.argv.slice(1);
    const m = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!m.oauthScopes || process.env.GAS_OAUTH_SCOPES) m.oauthScopes = scopes;
    fs.writeFileSync(file, JSON.stringify(m, null, 2));
  ' "$RUN_DIR/appsscript.json" "${scopes[@]}"

  rm -f "$RUN_DIR/.clasprc.json"
  # ログイン後の Apps Script API 有効化は、GCP 側で有効にしてあれば失敗しても問題ないため、終了コードではなく認証情報の有無で判定する
  clasp login --creds "$creds" || true
  [[ -f "$RUN_DIR/.clasprc.json" ]] || die "ログインできませんでした"
  chmod 600 "$RUN_DIR/.clasprc.json"
  echo "ログインしました。認証情報: $RUN_DIR/.clasprc.json（git 管理外）"
}

cmd_set_property() {
  local key="${1:-}" value
  [[ -n "$key" ]] || die "プロパティ名を指定してください（例: GITHUB_PAT）"
  [[ -f "$RUN_DIR/.clasprc.json" ]] || die "先に login を実行してください: scripts/gas-run.sh login <OAuth クライアントの JSON>"

  # 値はコマンド引数にせず標準入力から読む（シェル履歴に残さないため）
  if [[ -t 0 ]]; then
    read -r -s -p "${key} の新しい値: " value
    echo
  else
    IFS= read -r value || true
  fi
  [[ -n "$value" ]] || die "値が空です"

  prepare_run_dir
  local params out
  params="$(VALUE="$value" node -e 'process.stdout.write(JSON.stringify([process.argv[1], process.env.VALUE]))' "$key")"
  # 401 のとき clasp は標準入力でスコープを尋ねてくるため、入力を閉じて待たせない
  out="$(clasp run setScriptPropertyFromCli --params "$params" < /dev/null 2>&1)" || true
  echo "$out"
  if [[ "$out" != *"を更新しました"* ]]; then
    if [[ "$out" == *"aren't authenticated for the scopes"* ]]; then
      echo "スコープが足りません。GAS エディタ →「概要」のスコープを GAS_OAUTH_SCOPES に入れて login し直してください" >&2
    elif [[ "$out" == *"setScriptPropertyFromCli"* && "$out" == *"not found"* ]]; then
      echo "GAS に setScriptPropertyFromCli がありません。common.gs を main に入れて GAS に反映してください" >&2
    fi
    exit 1
  fi
}

case "${1:-}" in
  login) shift; cmd_login "$@" ;;
  set-property) shift; cmd_set_property "$@" ;;
  *) sed -n '2,8p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
