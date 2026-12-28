#!/bin/bash
# pi-web 常驻服务的入口：由 launchd（macOS）或 systemd（Linux）启动，也可直接运行。
# 环境变量都可被外部覆盖：PI_WEB_PORT（默认 30141）、PI_WEB_HOSTNAME（默认 0.0.0.0，局域网可访问）、
# PI_WEB_PASSWORD_FILE（默认 ~/.pi/agent/pi-web/password）。
#
# 做了三件 `next start` 自己不做的事：
#   1. 用 pi 自带的 node（>= 22.19）——pi-web 的 engines 要求，系统 node 往往更老；
#   2. 把本机的局域网地址和主机名加进允许访问的名单（pi-web 默认只回应 localhost）；
#   3. 服务在跑就不让机器空闲睡眠（macOS 用 caffeinate，Linux 用 systemd-inhibit）。
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# 端口：环境变量优先；否则用 install.sh 记下的；否则 30141
PORT="${PI_WEB_PORT:-$(cat "$(dirname "${PI_WEB_PASSWORD_FILE:-$HOME/.pi/agent/pi-web/password}")/port" 2>/dev/null || echo 30141)}"
HOSTNAME_BIND="${PI_WEB_HOSTNAME:-0.0.0.0}"
PASS_FILE="${PI_WEB_PASSWORD_FILE:-$HOME/.pi/agent/pi-web/password}"

# pi 的安装器把 node 和 pi 放在这里；有就用它，没有再退回 PATH 里的 node（须 >= 22.19）。
PI_NODE_DIR="$HOME/.local/share/pi-node/current/bin"
if [ -x "$PI_NODE_DIR/node" ]; then export PATH="$PI_NODE_DIR:$PATH"; fi
command -v node >/dev/null || { echo "找不到 node。先装 pi：curl -fsSL https://pi.dev/install.sh | sh" >&2; exit 1; }

# 本机的地址和名字：局域网 IP、主机名、主机名.local
# 不用数组：macOS 自带的 bash 3.2 在 set -u 下展开空数组会报 unbound variable
self_hosts() {
  if command -v hostname >/dev/null 2>&1; then
    hostname -I 2>/dev/null || true                                   # Linux：全部地址；macOS 不支持 -I
    h="$(hostname 2>/dev/null || true)"; s="$(hostname -s 2>/dev/null || true)"
    for n in "$h" "$s"; do
      [ -n "$n" ] || continue
      printf '%s\n' "$n"
      case "$n" in *.local) ;; *) printf '%s\n' "$n.local";; esac
    done
  fi
  if command -v ipconfig >/dev/null 2>&1 && command -v ifconfig >/dev/null 2>&1; then
    for i in $(ifconfig -l 2>/dev/null); do ipconfig getifaddr "$i" 2>/dev/null || true; done   # macOS：逐个网卡
  fi
  return 0
}
ALLOWED="${PI_WEB_ALLOWED_HOSTS:-}"
for h in $(self_hosts | grep -vE '^(127\.|::1|localhost$)' | sort -u); do
  case ",$ALLOWED," in *",$h,"*) ;; *) ALLOWED="${ALLOWED:+$ALLOWED,}$h";; esac
done

export PI_WEB_PASSWORD PI_WEB_PASSWORD_FILE="$PASS_FILE" PI_WEB_ALLOWED_HOSTS="$ALLOWED" PI_WEB_NO_OPEN=1 PI_WEB_SKIP_VERSION_CHECK=1
export LANG="${LANG:-zh_CN.UTF-8}" TZ="${TZ:-Asia/Shanghai}"
[ -f "$PASS_FILE" ] || { echo "没有密码文件 ${PASS_FILE}（deploy/install.sh 会生成）" >&2; exit 1; }
PI_WEB_PASSWORD="$(tr -d '\n' < "$PASS_FILE")"
[ -n "$PI_WEB_PASSWORD" ] || { echo "密码文件是空的：$PASS_FILE" >&2; exit 1; }

cd "$REPO"
[ -f .next/BUILD_ID ] || { echo "还没有构建（.next/BUILD_ID 不存在）。先运行 deploy/install.sh" >&2; exit 1; }

ARGS=(node_modules/next/dist/bin/next start -p "$PORT" -H "$HOSTNAME_BIND")
echo "pi-web 启动：http://$(hostname 2>/dev/null || echo localhost):$PORT （绑定 ${HOSTNAME_BIND}，允许的主机：${ALLOWED}）"
case "$(uname -s)" in
  Darwin) exec caffeinate -i -s node "${ARGS[@]}" ;;
  *) if command -v systemd-inhibit >/dev/null 2>&1; then
       exec systemd-inhibit --what=sleep:idle --why="pi-web: always-on agent host" node "${ARGS[@]}"
     fi
     exec node "${ARGS[@]}" ;;
esac
