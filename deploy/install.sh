#!/bin/bash
# pi-web 一键安装 / 升级（macOS 与 Linux）。
#
#   deploy/install.sh [--port 30141] [--password <口令>] [--extensions <扩展路径>]... [--force-build] [--no-start] [--yes]
#
# 做的事：
#   1. node ≥ 22.19：有就用；没有就下载官方 node 二进制装到 ~/.local/share/pi-node（与 pi 安装器同一目录布局，
#      不改系统 node；SHA256 校验；nodejs.org 不通时自动换 npmmirror 镜像）。pi-web 自带 pi SDK，运行不需要全局 pi；
#      终端里要用 pi，再跑 pi 官方安装器（需要交互终端）
#   2. 依赖与构建：package-lock 变了才 npm ci；提交变了（或 --force-build）才 next build
#   3. 登录密码：没有就生成一个 24 位随机口令，写到 ~/.pi/agent/pi-web/password（0600）
#   4. 常驻服务：macOS 写 launchd 用户代理（登录即启、崩溃重启）；Linux 写 systemd 用户服务并尝试开启 linger
#      （用户不登录也在跑；需要管理员授权，失败会提示一条命令）
#   5. 重启器（deploy/restart.sh）：以后升级重启不会打断正在进行的对话
#   6. --extensions：把扩展路径加进 ~/.pi/agent/settings.json 的 packages（幂等）
#
# 升级：git pull && deploy/install.sh
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT=30141; FORCE_BUILD=0; DO_START=1; ASSUME_YES=0; PASSWORD=""; EXTENSIONS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="$2"; shift 2;;
    --password) PASSWORD="$2"; shift 2;;
    --extensions) EXTENSIONS+=("$2"); shift 2;;
    --force-build) FORCE_BUILD=1; shift;;
    --no-start) DO_START=0; shift;;
    --yes|-y) ASSUME_YES=1; shift;;
    -h|--help) sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 0;;
    *) echo "未知参数：$1（--help 看用法）" >&2; exit 2;;
  esac
done

say()  { printf '\033[1;34m[install]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[install]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[install]\033[0m %s\n' "$*" >&2; exit 1; }
ask()  { [ "$ASSUME_YES" = 1 ] && return 0; read -r -p "[install] $1 [y/N] " a; [ "$a" = y ] || [ "$a" = Y ]; }

OS="$(uname -s)"
PI_NODE="$HOME/.local/share/pi-node/current/bin"
export PATH="$PI_NODE:$PATH"

# ── 1. node ────────────────────────────────────────────────────────────────
node_ok() { command -v node >/dev/null 2>&1 || return 1; node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=19)?0:1)'; }
# 下载官方 node 二进制到 ~/.local/share/pi-node/（pi 安装器的目录布局），SHA256 校验，建 current 软链。
# 不用 pi 官方安装器：它在没有交互终端时直接拒绝，无人值守的机器上装不了；pi-web 自带 pi SDK，不需要全局 pi。
ensure_node() {
  local ver="v22.23.5" os arch dir t url mirrors want have ok
  case "$(uname -s)" in Darwin) os=darwin;; *) os=linux;; esac
  case "$(uname -m)" in arm64|aarch64) arch=arm64;; x86_64|amd64) arch=x64;; *) die "不支持的平台：$(uname -s) $(uname -m)";; esac
  mkdir -p "$HOME/.local/share/pi-node"
  dir="$HOME/.local/share/pi-node/node-${ver}-${os}-${arch}"
  if [ ! -x "$dir/bin/node" ]; then
    t="$(mktemp -d)"
    mirrors="${NODE_DIST_MIRROR:-https://nodejs.org/dist https://npmmirror.com/mirrors/node}"
    say "下载 node ${ver}（${os}-${arch}）"
    ok=0
    for m in $mirrors; do
      url="${m%/}/${ver}"
      if curl -fsSL --connect-timeout 15 --max-time 600 "$url/node-${ver}-${os}-${arch}.tar.gz" -o "$t/node.tar.gz" \
         && curl -fsSL --connect-timeout 15 "$url/SHASUMS256.txt" -o "$t/sha"; then ok=1; break; fi
      say "  $m 不通，换下一个镜像"
    done
    [ "$ok" = 1 ] || die "node 下载失败（网络？可用 NODE_DIST_MIRROR=<镜像> 指定）"
    want="$(grep " node-${ver}-${os}-${arch}.tar.gz\$" "$t/sha" | awk '{print $1}')"
    if command -v sha256sum >/dev/null 2>&1; then have="$(sha256sum "$t/node.tar.gz" | awk '{print $1}')"
    else have="$(shasum -a 256 "$t/node.tar.gz" | awk '{print $1}')"; fi
    [ -n "$want" ] && [ "$want" = "$have" ] || die "node 校验失败（SHA256 不匹配）"
    tar -xzf "$t/node.tar.gz" -C "$t" && rm -rf "$dir" && mv "$t/node-${ver}-${os}-${arch}" "$dir"; rm -rf "$t"
    [ -x "$dir/bin/node" ] || die "解压后没有 node"
  fi
  ln -sfn "$dir" "$HOME/.local/share/pi-node/current"
  export PATH="$HOME/.local/share/pi-node/current/bin:$PATH"
  hash -r
}
if ! node_ok; then
  say "需要 node ≥ 22.19（当前：$(node --version 2>/dev/null || echo 无)）"
  ensure_node
  node_ok || die "安装后仍没有可用的 node ≥ 22.19"
fi

# ── 2. 依赖与构建 ──────────────────────────────────────────────────────────
cd "$REPO"
NEED_CI=0
[ -d node_modules ] || NEED_CI=1
[ -f node_modules/.package-lock.json ] && [ package-lock.json -nt node_modules/.package-lock.json ] && NEED_CI=1
[ -f package-lock.json ] && [ ! -f node_modules/.package-lock.json ] && NEED_CI=1
if [ "$NEED_CI" = 1 ]; then
  say "安装依赖（npm ci）"
  npm ci --no-audit --no-fund || die "npm ci 失败"
else
  say "依赖已是最新"
fi

HEAD="$(git -C "$REPO" rev-parse HEAD 2>/dev/null || echo nogit)"
BUILT="$(cat "$REPO/.next/.built-commit" 2>/dev/null || true)"
DIRTY="$(git -C "$REPO" status --porcelain 2>/dev/null | wc -l | tr -d ' ')"
REBUILT=0
if [ ! -f .next/BUILD_ID ] || [ "$FORCE_BUILD" = 1 ] || [ "$BUILT" != "$HEAD" ]; then
  # 构建吃内存：给小机器（树莓派）留足堆，不然 webpack 会 OOM
  say "构建（next build）"
  NODE_OPTIONS="--max-old-space-size=${NODE_OPTIONS_MAX:-3072}" npm run build || die "构建失败"
  echo "$HEAD" > .next/.built-commit
  REBUILT=1
else
  say "构建已是最新（${HEAD}）"
fi
[ "$DIRTY" != 0 ] && warn "工作区有 $DIRTY 个未提交的改动；它们没进这次构建，提交后重跑或加 --force-build"

# ── 3. 密码 ────────────────────────────────────────────────────────────────
PASS_FILE="${PI_WEB_PASSWORD_FILE:-$HOME/.pi/agent/pi-web/password}"
if [ -n "$PASSWORD" ]; then
  mkdir -p "$(dirname "$PASS_FILE")" && chmod 700 "$(dirname "$PASS_FILE")"
  umask 077; printf '%s' "$PASSWORD" > "$PASS_FILE"
  say "密码已写入 $PASS_FILE"
elif [ -s "$PASS_FILE" ]; then
  say "沿用已有密码（${PASS_FILE}）"
else
  mkdir -p "$(dirname "$PASS_FILE")" && chmod 700 "$(dirname "$PASS_FILE")"
  umask 077; node -e 'console.log(require("crypto").randomBytes(18).toString("base64url"))' | tr -d '\n' > "$PASS_FILE"
  chmod 600 "$PASS_FILE"
  say "已生成登录密码并写入 ${PASS_FILE}（0600）：$(cat "$PASS_FILE")"
fi
# 端口记一份：重启器（deploy/restart.sh）从终端调用时没有服务的环境，靠它找到端口
mkdir -p "$(dirname "$PASS_FILE")"; echo "$PORT" > "$(dirname "$PASS_FILE")/port"

# ── 4/5. 服务与重启器 ──────────────────────────────────────────────────────
# 渲染模板；目标已是同样内容就不动它（返回 1）：没变化的安装不会重启正在跑的服务
render() { local tmp; tmp="$(mktemp)"; sed -e "s|__REPO__|$REPO|g" -e "s|__HOME__|$HOME|g" -e "s|__PORT__|$PORT|g" "$1" > "$tmp"
           if [ -f "$2" ] && cmp -s "$tmp" "$2"; then rm -f "$tmp"; return 1; fi
           cat "$tmp" > "$2"; rm -f "$tmp"; return 0; }
if [ "$DO_START" = 1 ]; then
  case "$OS" in
    Darwin)
      mkdir -p "$HOME/Library/Logs/pi-web"
      AGENTS="$HOME/Library/LaunchAgents"; mkdir -p "$AGENTS"
      SERVICE_CHANGED=0
      render "$REPO/deploy/pi-web.plist" "$AGENTS/com.joeyassistant.pi-web.plist" && SERVICE_CHANGED=1
      render "$REPO/deploy/pi-web-restart.plist" "$AGENTS/com.joeyassistant.pi-web-restart.plist" || true
      if [ "$SERVICE_CHANGED" = 0 ] && [ "$REBUILT" = 0 ] && launchctl print "gui/$(id -u)/com.joeyassistant.pi-web" 2>/dev/null | grep -q "state = running"; then
        say "服务配置与构建都没有变化：不重启正在运行的服务（要重启用 deploy/restart.sh）"
      else
      # bootout 是异步的：label 还在就 bootstrap 会报 "Input/output error"——等它真的消失，再装入，装入失败就再试
      unload() { launchctl bootout "gui/$(id -u)/$1" 2>/dev/null || true
                 for _ in $(seq 1 20); do launchctl print "gui/$(id -u)/$1" >/dev/null 2>&1 || return 0; sleep 0.5; done; }
      load()   { for attempt in 1 2 3 4 5; do launchctl bootstrap "gui/$(id -u)" "$2" 2>/dev/null && return 0; sleep 1; done
                 die "launchd 装入 $1 失败：launchctl bootstrap \"$2\""; }
      unload com.joeyassistant.pi-web-restart
      unload com.joeyassistant.pi-web
      load com.joeyassistant.pi-web "$AGENTS/com.joeyassistant.pi-web.plist"
        load com.joeyassistant.pi-web-restart "$AGENTS/com.joeyassistant.pi-web-restart.plist"
        say "launchd：com.joeyassistant.pi-web 已加载（登录即启、崩溃重启）"
      fi
      ;;
    *)
      UNITS="$HOME/.config/systemd/user"; mkdir -p "$UNITS" "$HOME/Library/Logs/pi-web"
      SERVICE_CHANGED=0
      render "$REPO/deploy/pi-web.service" "$UNITS/pi-web.service" && SERVICE_CHANGED=1
      systemctl --user daemon-reload
      systemctl --user enable pi-web.service >/dev/null 2>&1 || true
      if [ "$SERVICE_CHANGED" = 1 ] || [ "$REBUILT" = 1 ] || ! systemctl --user is-active --quiet pi-web.service; then
        systemctl --user restart pi-web.service
      else
        say "服务配置与构建都没有变化：不重启正在运行的服务（要重启用 deploy/restart.sh）"
      fi
      say "systemd --user：pi-web.service 已启用并启动"
      if ! loginctl show-user "$USER" 2>/dev/null | grep -q '^Linger=yes'; then
        loginctl enable-linger "$USER" 2>/dev/null \
          || warn "未能开启 linger：用户登出后服务会停。请管理员执行一次：sudo loginctl enable-linger $USER"
      fi
      ;;
  esac
fi

# ── 6. 扩展 ────────────────────────────────────────────────────────────────
if [ ${#EXTENSIONS[@]} -gt 0 ]; then
  SETTINGS="$HOME/.pi/agent/settings.json"; mkdir -p "$(dirname "$SETTINGS")"
  node - "$SETTINGS" "${EXTENSIONS[@]}" <<'NODE'
const fs = require("fs");
const [file, ...exts] = process.argv.slice(2);
let data = {};
try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* new file */ }
const packages = new Set(Array.isArray(data.packages) ? data.packages : []);
for (const ext of exts) {
  if (!fs.existsSync(ext)) { console.error(`[install] 扩展路径不存在：${ext}`); process.exit(1); }
  packages.add(fs.realpathSync(ext));
}
fs.writeFileSync(file, JSON.stringify({ ...data, packages: [...packages] }, null, 2) + "\n", { mode: 0o600 });
console.log(`[install] 已登记扩展 → ${file}`);
NODE
fi

# ── 收尾：等它应答 ─────────────────────────────────────────────────────────
if [ "$DO_START" = 1 ]; then
  for _ in $(seq 1 45); do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:$PORT/" || true)"
    case "$code" in 200|307|302) break;; esac
    sleep 2
  done
  case "${code:-}" in
    200|307|302) say "已就绪：http://$(hostname 2>/dev/null || echo localhost):$PORT （密码见 ${PASS_FILE}）";;
    *) die "服务 90 秒内未应答。看日志：tail ~/Library/Logs/pi-web/err.log（Linux 同路径）或 journalctl --user -u pi-web";;
  esac
fi
