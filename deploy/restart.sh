#!/bin/bash
# 重启 pi-web 常驻服务，并在它回来后让发起重启的那条会话继续干活。
#
#   deploy/restart.sh          从任意 pi 会话或终端里调用
#
# 为什么需要它：正在对话的会话就跑在 pi-web 进程里，直接重启会话所在的服务会把发起者自己杀掉——
# 那一轮停在那里，直到有人再发一条消息。所以重启必须在一个独立于服务的进程里执行：
# macOS 经 launchd 的「重启器」任务（独立进程组），Linux 经 systemd-run 临时单元（独立 cgroup）。
# 服务回来、已绑定 / 已注册的会话被重新打开后，经 pi-web 自己的接口给原会话发一条「继续」。
#
# 环境变量：PI_SESSION_ID（要唤醒的会话，pi 会话里自带）、PI_WEB_PORT（默认 30141）、
#           PI_WEB_PASSWORD_FILE（默认 ~/.pi/agent/pi-web/password）、PI_WAKE=1（强制唤醒）
# 唤醒只对「从 pi-web 里的会话发起」的重启有意义：那里的人被重启打断了。从终端或 TUI 里的
# pi 发起时，同一条会话可能正被那个进程持有——pi-web 这边再启动一个它，就是两个实例并行改同一份
# 文件——所以那种情况不唤醒，除非显式 PI_WAKE=1。pi-web 会话的标志是它的环境里有 PI_WEB_* 变量。
set -u
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${PI_WEB_PORT:-$(cat "$(dirname "${PI_WEB_PASSWORD_FILE:-$HOME/.pi/agent/pi-web/password}")/port" 2>/dev/null || echo 30141)}"
PASS_FILE="${PI_WEB_PASSWORD_FILE:-$HOME/.pi/agent/pi-web/password}"
SESSION_ID="${PI_SESSION_ID:-}"
BASE="http://127.0.0.1:$PORT"
log() { echo "$(date '+%m-%d %H:%M:%S') $*"; }

# --run --wake-only：服务已被调用方重启过，只等它就绪并唤醒会话（install.sh 切换服务时用）
WAKE_ONLY=0; [ "${2:-}" = "--wake-only" ] && WAKE_ONLY=1
if [ "${1:-}" != "--run" ]; then
  case "$(uname -s)" in
    Darwin)
      LABEL="com.joeyassistant.pi-web-restart"
      PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
      launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || launchctl bootstrap "gui/$(id -u)" "$PLIST" || { echo "重启器未安装：先运行 deploy/install.sh" >&2; exit 1; }
      # launchd 启动任务时继承它当时的环境：用 setenv 传给下一次启动
      [ -n "$SESSION_ID" ] && launchctl setenv PI_SESSION_ID "$SESSION_ID"
      launchctl setenv PI_WEB_PORT "$PORT"
      # 发起方是否在 pi-web 会话里：是则带上标志（launchd 只传它自己环境里的变量）
      if [ -n "${PI_WEB_PASSWORD:-}${PI_WEB_ALLOWED_HOSTS:-}${PI_WEB_NO_OPEN:-}" ] || [ "${PI_WAKE:-}" = 1 ]; then launchctl setenv PI_WAKE 1; else launchctl unsetenv PI_WAKE; fi
      [ -f "$PASS_FILE" ] && launchctl setenv PI_WEB_PASSWORD_FILE "$PASS_FILE"
      : > /tmp/pi-web-restart.log
      launchctl kickstart "gui/$(id -u)/$LABEL" || { echo "kickstart 失败" >&2; exit 1; }
      echo "已触发重启（日志 /tmp/pi-web-restart.log）"
      ;;
    *)
      unit="pi-web-restart-$(date +%s)"
      WAKE="${PI_WAKE:-}"; [ -z "$WAKE" ] && [ -n "${PI_WEB_PASSWORD:-}${PI_WEB_ALLOWED_HOSTS:-}${PI_WEB_NO_OPEN:-}" ] && WAKE=1
      systemd-run --user --quiet --collect --unit="$unit" \
        --setenv="PI_SESSION_ID=$SESSION_ID" --setenv="PI_WEB_PORT=$PORT" --setenv="PI_WEB_PASSWORD_FILE=$PASS_FILE" --setenv="PI_WAKE=$WAKE" \
        /bin/bash "$REPO/deploy/restart.sh" --run || { echo "systemd-run 失败（没有 systemd --user？）" >&2; exit 1; }
      echo "已触发重启（日志：journalctl --user -u ${unit}）"
      ;;
  esac
  exit 0
fi

# ── --run：真正执行 ─────────────────────────────────────────────────────────
if [ "$WAKE_ONLY" = 0 ]; then
  case "$(uname -s)" in
    Darwin) log "kickstart"; launchctl kickstart -k "gui/$(id -u)/com.joeyassistant.pi-web" ;;
    *)      log "systemctl restart"; systemctl --user restart pi-web.service ;;
  esac
fi

code=""
for _ in $(seq 1 45); do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "$BASE/" 2>/dev/null || true)"
  case "$code" in 200|307|302) break;; esac
  sleep 2
done
case "$code" in 200|307|302) log "服务已就绪";; *) log "服务 90 秒内未就绪（HTTP ${code:-无}）"; exit 1;; esac
sleep 8   # 启动时的会话恢复（飞书绑定、组网注册）是异步的，等它落定

[ -n "$SESSION_ID" ] || { log "未指定要唤醒的会话，结束"; exit 0; }
case "${PI_WAKE:-}${PI_WEB_PASSWORD:-}${PI_WEB_ALLOWED_HOSTS:-}${PI_WEB_NO_OPEN:-}" in
  "") log "发起方不在 pi-web 会话里（PI_WAKE 未设）：不唤醒 $SESSION_ID"; exit 0;;
esac
CJ="$(mktemp)"; trap 'rm -f "$CJ"' EXIT
curl -s -o /dev/null -c "$CJ" -H "Origin: $BASE" -H "Content-Type: application/json" \
  -d "{\"password\":\"$(tr -d '\n' < "$PASS_FILE")\"}" "$BASE/api/web-auth" || { log "登录失败"; exit 1; }
resp="$(curl -s -b "$CJ" -H "Origin: $BASE" -H "Content-Type: application/json" -X POST \
  -d '{"type":"prompt","message":"[pi-web] 服务已重启，已绑定 / 已注册的会话已恢复。请从中断处继续手头的任务：先核对上一步是否已完成（看文件 / 提交 / 日志），不要重复已完成的工作，也不要重新开始。"}' \
  "$BASE/api/agent/$SESSION_ID")"
case "$resp" in *'"error"'*) log "唤醒失败：${resp:0:200}"; exit 1;; esac
log "已唤醒会话 $SESSION_ID"
