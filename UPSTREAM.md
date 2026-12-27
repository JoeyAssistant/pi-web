# Upstream

本仓是 [agegr/pi-web](https://github.com/agegr/pi-web)（MIT）的 fork，承载 JoeyAssistant 内部扩展。

- fork 基线：`7e668475b98810b91d8ef0e86b1136018d30f837`（v0.25.0，2026-12-26）
- 与上游的差异（同步时整体保留）：
  - `lib/feishu/**`、`app/api/feishu/**`、会话菜单与头部的「飞书」入口（接入 / 断开、配置）
  - 被接入飞书的会话不参与空闲回收（宿主管生命周期，扩展不管）
- 同步上游：以上游文件覆盖本仓，排除上述路径；然后 `tsc --noEmit`、`npm test`
