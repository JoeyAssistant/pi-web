import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listFeishuApps, readFeishuBinding, writeFeishuBinding } from "./apps.ts";

// pi-web's side of the pi-feishu-handoff binding: the `feishuHandoff` section of a project's
// .pi/settings.json, and the app names the extension keeps under its state directory.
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

test("binding: absent, unconfigured and malformed files all read as the defaults", () => {
  assert.deepEqual(readFeishuBinding(project), { app: null, autoStart: false, configured: false });
  writeSettings({ packages: ["npm:x"] });
  assert.deepEqual(readFeishuBinding(project), { app: null, autoStart: false, configured: false });
  fs.writeFileSync(settingsFile(), "{ not json");
  assert.deepEqual(readFeishuBinding(project), { app: null, autoStart: false, configured: false });
});

test("binding: reads app and autoStart; an invalid app name counts as the default app", () => {
  writeSettings({ feishuHandoff: { app: "alpha", autoStart: true } });
  assert.deepEqual(readFeishuBinding(project), { app: "alpha", autoStart: true, configured: true });
  writeSettings({ feishuHandoff: { app: "../etc", autoStart: "yes" } });
  assert.deepEqual(readFeishuBinding(project), { app: null, autoStart: false, configured: true });
});

test("write: merges into the section and leaves the rest of the file alone; app: null removes the name", () => {
  writeSettings({ packages: ["npm:x"], feishuHandoff: { mirrorTerminal: false } });
  writeFeishuBinding(project, { app: "alpha", autoStart: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile(), "utf8")), {
    packages: ["npm:x"],
    feishuHandoff: { mirrorTerminal: false, app: "alpha", autoStart: true },
  });
  writeFeishuBinding(project, { app: null, autoStart: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile(), "utf8")).feishuHandoff, { mirrorTerminal: false, autoStart: false });
  // A missing directory and file are created.
  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), "pi-web-feishu-fresh-"));
  writeFeishuBinding(fresh, { autoStart: true });
  assert.deepEqual(readFeishuBinding(fresh), { app: null, autoStart: true, configured: true });
  fs.rmSync(fresh, { recursive: true, force: true });
});
