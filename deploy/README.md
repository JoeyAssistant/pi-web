# 部署 pi-web（macOS / Linux）

pi-web 是指挥官 7×24 在线的宿主：登录即启、崩溃重启、服务在跑就不让机器睡眠；重启时已接入飞书 / 已注册组网的会话自动恢复。

## 安装

```bash
git clone pi:/home/alice/repo/JoeyAssistant/pi-web.git && cd pi-web
deploy/install.sh                      # 首次：装 node、构建、生成密码、注册并启动服务
```

结束时打印地址和密码位置（`~/.pi/agent/pi-web/password`，0600）。手机和其它电脑用打印的局域网地址访问。`--yes` 让它不询问，可在没有终端的环境（ssh 脚本、自动化）里跑。

`install.sh` 的每一步都可单独重跑；重复执行是安全的（幂等）：

| 步骤 | 做什么 | 何时触发 |
|---|---|---|
| node | 需要 ≥ 22.19；没有就下载官方 node 二进制（SHA256 校验；nodejs.org 不通自动换 npmmirror）装到 `~/.local/share/pi-node`，不改系统 node。pi-web 自带 pi SDK，不需要全局 pi——终端里要用 `pi` 命令再跑一次 [pi 安装器](https://pi.dev)（它需要交互终端） | 版本不够时 |
| 依赖 | `npm ci` | `package-lock.json` 变了 |
| 构建 | `next build` | 提交变了，或 `--force-build` |
| 密码 | 生成 24 位随机口令 | 文件不存在时 |
| 服务 | macOS：launchd 用户代理 `com.joeyassistant.pi-web`；Linux：systemd 用户服务 `pi-web.service` | 每次都重新注册 |

可选参数：

```bash
deploy/install.sh --port 30142                      # 换端口
deploy/install.sh --password '我的口令'              # 指定密码
deploy/install.sh --extensions ~/repos/pi-feishu-handoff ~/repos/pi-agent-kits/extensions/pi-mesh
                                                    # 把扩展登记进 ~/.pi/agent/settings.json（幂等）
deploy/install.sh --yes                             # 不询问（无人值守）
```

## 升级

```bash
git pull && deploy/install.sh
```

构建或服务注册发生变化时需要重启。**不要在 pi 会话里直接重启服务**——会话就跑在这个服务里，直接重启会把正在进行的对话打断。用重启器：

```bash
deploy/restart.sh
```

它在独立于服务的进程里重启（macOS 经 launchd，Linux 经 `systemd-run`），服务回来、会话恢复后，自动给发起重启的那条会话发一条「继续」。

## 两个扩展

pi-web 自带「设置 › 飞书」和「设置 › 组网」两页，但连接和注册由两个扩展各自完成，它们也可以脱离 pi-web 单独使用（终端里一样）：

| 扩展 | 独立使用 | pi-web 里 |
|---|---|---|
| [pi-feishu-handoff](../../pi-feishu-handoff/README.zh-CN.md) | 会话里 `/feishu`：把**这条会话**接上飞书并记住，之后一打开就自动重连 | 设置 › 飞书：机器人增删、哪些会话接入了、谁占着哪个机器人 |
| [pi-mesh](../../pi-agent-kits/extensions/pi-mesh/README.md) | 会话里 `/mesh start <名>`：让**这条会话**作为节点上线并记住 | 设置 › 组网：哪些会话是节点、在线 / 离线 |

两者的「记住」都按会话文件记（`~/.pi/agent/feishu-handoff/bindings.json`、`~/.pi/agent/mesh/registrations.json`），所以同一个家目录在终端和 pi-web 之间切换不需要重新配置。

## Linux 上的两件事

1. **linger**：systemd 用户服务默认在用户登出时停止。`install.sh` 会尝试 `loginctl enable-linger`；需要管理员授权，失败时会打印一条命令，请管理员执行一次。
2. **睡眠**：`serve.sh` 用 `systemd-inhibit` 在服务运行期间阻止空闲睡眠；合盖 / 手动睡眠不在此列，需要的话在系统设置里关掉自动睡眠。

## 文件

| 路径 | 作用 |
|---|---|
| `deploy/install.sh` | 一键安装 / 升级 |
| `deploy/serve.sh` | 服务入口（launchd / systemd 调用它）：选 node、放行局域网地址、防睡眠、`next start` |
| `deploy/restart.sh` | 重启器：重启服务并唤醒发起的会话 |
| `deploy/pi-web.plist` · `deploy/pi-web.service` | launchd / systemd 模板（`__REPO__` `__HOME__` 由 install.sh 填入） |
| `deploy/pi-web-restart.plist` | macOS 重启器任务模板 |
| `~/Library/Logs/pi-web/` | 日志（macOS 与 Linux 同路径）；Linux 也可 `journalctl --user -u pi-web` |
