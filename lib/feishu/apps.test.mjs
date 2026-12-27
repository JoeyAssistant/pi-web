import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listFeishuApps, readFeishuDirectoryApp } from "./apps.ts";

// pi-web's read-only view of what the pi-feishu-handoff extension keeps: the apps under its state
// directory, and a directory's default bot (the `feishuHandoff.app` of its .pi/settings.json).
// pi-web writes none of it — the session's `/feishu` command does.
let home;
let project;
const originalHome = process.env.PI_FEISHU_HANDOFF_HOME;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "pi-web-feishu-"));
  project = fs.mkdtempSync(path.join(os.tmpdir(), "pi-web-feishu-proj-"));
  process.env.PI_FEISHU_HANDOFF_HOME = home;
});
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(project, { recursive: true, force: true });
  if (originalHome === undefined) delete process.env.PI_FEISHU_HANDOFF_HOME;
  else process.env.PI_FEISHU_HANDOFF_HOME = originalHome;
});

const settingsFile = () => path.join(project, ".pi", "settings.json");
const writeSettings = (data) => {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(data));
};

test("apps: the default (credentials.json) first, then apps/<name>.json by name, each with its App ID", () => {
  assert.deepEqual(listFeishuApps(), []);
  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({ appId: "cli_0123456789abcdef", appSecret: "x" }));
  fs.mkdirSync(path.join(home, "apps"));
  for (const [f, body] of [
    ["alpha.json", { appId: "cli_00000000000000f1", appSecret: "f" }],
    ["ops-team.json", { appId: "not-an-id" }],
    ["notes.txt", {}],
    ["Bad Name.json", { appId: "cli_1111111111111111" }],
    ["cli.json.bak", { appId: "cli_2222222222222222" }],
  ]) {
    fs.writeFileSync(path.join(home, "apps", f), JSON.stringify(body));
  }
  assert.deepEqual(listFeishuApps(), [
    { name: "", appId: "cli_0123456789abcdef" },
    { name: "alpha", appId: "cli_00000000000000f1" },
    { name: "ops-team", appId: null },
  ]);
});

test("directory app: absent, unconfigured and malformed settings all read as no default (the default app)", () => {
  assert.equal(readFeishuDirectoryApp(project), null);
  writeSettings({ packages: ["npm:x"] });
  assert.equal(readFeishuDirectoryApp(project), null);
  fs.writeFileSync(settingsFile(), "{ not json");
  assert.equal(readFeishuDirectoryApp(project), null);
  fs.rmSync(settingsFile()); // a directory where the file should be
  fs.mkdirSync(path.join(project, ".pi", "settings.json"));
  assert.equal(readFeishuDirectoryApp(project), null);
});

test("directory app: reads `app`; anything that is not a valid name counts as the default app, and autoStart is ignored", () => {
  writeSettings({ feishuHandoff: { app: "alpha", autoStart: true } });
  assert.equal(readFeishuDirectoryApp(project), "alpha");
  writeSettings({ feishuHandoff: { app: "" } });
  assert.equal(readFeishuDirectoryApp(project), null);
  writeSettings({ feishuHandoff: { app: "../etc" } });
  assert.equal(readFeishuDirectoryApp(project), null);
  writeSettings({ feishuHandoff: { app: 42 } });
  assert.equal(readFeishuDirectoryApp(project), null);
  writeSettings({ feishuHandoff: { autoStart: false } });
  assert.equal(readFeishuDirectoryApp(project), null);
});
