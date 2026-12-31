import assert from "node:assert/strict";
import test from "node:test";
import { feishuAppLabel, planFeishuOverview } from "./overview-plan.ts";

// Settings › Feishu's picture: the bots with their holders, and the bound sessions — a pure merge.
const holder = (over = {}) => ({
  appId: "cli_00000000000000f1", pid: 1, role: "rpc", cwd: "/w/alpha", sessionFile: "/s/a.jsonl", sessionName: null,
  startedAt: "2026-12-27T00:00:00.000Z", heartbeatAt: "2026-12-27T00:00:00.000Z", connection: "connected", ...over,
});
const sessions = {
  "/s/a.jsonl": { sessionId: "s-a", sessionFile: "/s/a.jsonl", cwd: "/w/alpha", sessionName: "清债计划", exists: true },
  "/s/b.jsonl": { sessionId: "s-b", sessionFile: "/s/b.jsonl", cwd: "/w/beta", sessionName: "比赛提醒", exists: true },
};
const lookup = (f) => sessions[f] ?? null;

test("overview: each bot shows its live holder by session; a free bot shows none", () => {
  const out = planFeishuOverview({
    apps: [{ name: "", appId: "cli_0123456789abcdef", botName: "自动回复机器人" }, { name: "alpha", appId: "cli_00000000000000f1", botName: "alpha-agent" }],  // privacy-guard: allow
    holders: { "cli_00000000000000f1": holder(), "cli_0123456789abcdef": null },  // privacy-guard: allow
    bindings: {},
    lookup,
    stateOf: () => ({ connected: false, statusText: null }),
  });
  assert.deepEqual(out.apps, [
    { name: "", appId: "cli_0123456789abcdef", botName: "自动回复机器人", inUseBy: null },  // privacy-guard: allow
    { name: "alpha", appId: "cli_00000000000000f1", botName: "alpha-agent", inUseBy: { sessionId: "s-a", sessionName: "清债计划", cwd: "/w/alpha", connection: "connected" } },
  ]);
  assert.deepEqual(out.bindings, []);
});

test("overview: a holder whose own record names the session wins over the session list's name", () => {
  const out = planFeishuOverview({
    apps: [{ name: "alpha", appId: "cli_00000000000000f1", botName: null }],
    holders: { "cli_00000000000000f1": holder({ sessionName: "我起的名字" }) },
    bindings: {}, lookup, stateOf: () => ({ connected: false, statusText: null }),
  });
  assert.equal(out.apps[0].inUseBy.sessionName, "我起的名字");
});

test("overview: bound sessions, newest first, with whether this server sees them connected; a gone file is flagged", () => {
  const out = planFeishuOverview({
    apps: [],
    holders: {},
    bindings: {
      "/s/a.jsonl": { app: "alpha", at: "2026-12-26T10:00:00.000Z" },
      "/s/b.jsonl": { app: null, at: "2026-12-27T10:00:00.000Z" },
      "/s/gone.jsonl": { app: null, at: "2026-12-25T10:00:00.000Z" },
    },
    lookup,
    stateOf: (id) => (id === "s-b" ? { connected: true, statusText: "📱 飞书已连接" } : { connected: false, statusText: "飞书被占用：x" }),
  });
  assert.deepEqual(out.bindings.map((b) => [b.sessionId, b.app, b.connected, b.exists]), [["s-b", null, true, true], ["s-a", "alpha", false, true], ["", null, false, false]]);
  assert.equal(out.bindings[1].statusText, "飞书被占用：x");
  assert.equal(out.bindings[2].statusText, null); // not running here: nothing to report
});

test("label: a bot is called by its Feishu name, else its file name, else the default app's label", () => {
  assert.equal(feishuAppLabel({ name: "alpha", botName: "alpha-agent" }, "默认应用"), "alpha-agent");
  assert.equal(feishuAppLabel({ name: "alpha", botName: null }, "默认应用"), "alpha");
  assert.equal(feishuAppLabel({ name: "", botName: null }, "默认应用"), "默认应用");
});
