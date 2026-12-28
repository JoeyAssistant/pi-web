# Upstream

本仓是 [agegr/pi-web](https://github.com/agegr/pi-web)（MIT）的 fork，承载 JoeyAssistant 内部扩展。

- fork 基线：`7e668475b98810b91d8ef0e86b1136018d30f837`（v0.25.0，2026-12-26）
- 与上游的差异（同步时整体保留）：
  - **飞书接入**：会话右键菜单「飞书…」→ 这条会话的接入状态、机器人、接入 / 断开。接入是**会话的属性**，不是目录的。
    - `lib/feishu/apps.ts`：只读——`apps/<name>.json` 的应用清单、目录默认机器人（项目 `.pi/settings.json` 的 `feishuHandoff.app`）
    - `lib/feishu/bindings.ts`：只读——扩展的 `bindings.json`（按会话文件记的绑定）、重启后要重开的会话清单（`planFeishuRestore`）
    - `lib/feishu/restore.ts` + `instrumentation-node.ts`：服务启动后把已绑定的会话重新打开，扩展在 `session_start` 自行重连
    - `lib/feishu/app-names.ts`：用 tenant token 调 `/open-apis/bot/v3/info` 取机器人名称，按应用缓存 2 小时
    - `app/api/agent/[id]/feishu/route.ts`：GET 状态 / POST 让该会话执行 `/feishu [app]` 或 `/feishu off`——**不写任何文件**，绑定、目录默认都由扩展落盘
    - `components/FeishuSessionDialog.tsx`：用设置面板的积木（`ConfigPanelShell` / `ConfigDetail*` / `ConfigField` / `ConfigFooter`），控件尺寸与 Agents / Models 面板一致
    - `lib/sidebar-actions.ts` / `lib/sidebar-menus.ts` 的 `feishu` 项、六种语言的 `sidebar.feishu` / `feishu.*` 文案
    - `lib/agent-session-wrapper.ts` 的 `getExtensionStatus(key)`
  - **Settings › 飞书**（`components/FeishuConfig.tsx`、`app/api/feishu/*`）：机器人清单与增删（凭据 `apps/<name>.json`，0600，只进不出）、已接入会话总览、添加会话绑定 / 切换机器人 / 断开
    - `components/ConfigSessionPicker.tsx`：设置页共用的会话选择器；`components/SecretTextInput.tsx`：从 ModelsConfig 抽出的敏感输入框
    - `lib/settings-navigation.ts` / `components/SettingsPanel.tsx` / `components/SettingsSectionIcon.tsx`：多出「飞书」「组网」两页
  - **组网（pi-mesh）**：接入是**会话的属性**。pi-web 只读扩展的 `registrations.json` 与 `nodes/<name>.json`，不写
    - `lib/mesh/registrations.ts`、`lib/mesh/nodes.ts`（只读）、`lib/mesh/overview.ts`、`lib/mesh/session-actions.ts`（让会话执行 `/mesh start <名>` / `/mesh stop`）、`lib/mesh/restore.ts`
    - `app/api/mesh/route.ts`（总览）、`app/api/mesh/nodes/route.ts`（上线 / 下线）
    - `components/MeshConfig.tsx`：Settings › 组网——已注册为节点的会话、添加节点（选会话 + 节点名）、下线
  - **重启恢复**：`lib/hosted-sessions.ts` + `instrumentation-node.ts`——服务启动后把「飞书绑定的 ∪ 组网注册的」会话重新打开，扩展在 `session_start` 自行重连 / 上线
  - **不做的事**：不连飞书、不组网、不管会话生死——连接与注册由两个扩展各自完成，常驻由本宿主的空闲回收决定；扩展连接 / 在线期间通过 pi-web 既有的 session-liveness 注册表（`Symbol.for` 键）声明活跃，宿主据此不回收它
- 同步上游：以上游文件覆盖本仓，排除上述路径；然后 `tsc --noEmit`、`npm test`
