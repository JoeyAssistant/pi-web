# Upstream

本仓是 [agegr/pi-web](https://github.com/agegr/pi-web)（MIT）的 fork，承载 JoeyAssistant 内部扩展。

- fork 基线：`7e668475b98810b91d8ef0e86b1136018d30f837`（v0.25.0，2026-12-26）
- 与上游的差异（同步时整体保留）：
  - **飞书接入**：会话右键菜单「飞书…」→ 每条会话的接入状态、绑定的应用、接入 / 断开。
    - `lib/feishu/apps.ts`：读 `apps/<name>.json` 的应用；读写项目 `.pi/settings.json` 的 `feishuHandoff` 段
    - `lib/feishu/app-names.ts`：用 tenant token 调 `/open-apis/bot/v3/info` 取机器人名称，按应用缓存 2 小时
    - `app/api/agent/[id]/feishu/route.ts`：GET 状态 / POST 接入或断开（写绑定，再让该会话执行 `/feishu`）
    - `components/FeishuSessionDialog.tsx`、`lib/sidebar-actions.ts` / `lib/sidebar-menus.ts` 的 `feishu` 项、六种语言的 `sidebar.feishu` / `feishu.*` 文案
    - `lib/agent-session-wrapper.ts` 的 `getExtensionStatus(key)`
  - **不做的事**：不连飞书、不管会话生死——连接由 pi-feishu-handoff 扩展完成，常驻由本宿主的空闲回收决定；扩展连接期间通过 pi-web 既有的 session-liveness 注册表声明活跃，宿主据此不回收它
- 同步上游：以上游文件覆盖本仓，排除上述路径；然后 `tsc --noEmit`、`npm test`
