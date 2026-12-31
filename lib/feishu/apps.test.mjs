import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { listFeishuApps } from "./apps.ts";

// pi-web's view of the pi-feishu-handoff extension's apps: the ones under its state directory,
// and adding or removing one (the one thing pi-web writes there: a credential cannot travel
// through a session command).

let home;
const originalHome = process.env.PI_FEISHU_HANDOFF_HOME;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "pi-web-feishu-"));
  process.env.PI_FEISHU_HANDOFF_HOME = home;
});
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
  if (originalHome === undefined) delete process.env.PI_FEISHU_HANDOFF_HOME;
  else process.env.PI_FEISHU_HANDOFF_HOME = originalHome;
});


test("apps: the default (credentials.json) first, then apps/<name>.json by name, each with its App ID", () => {
  assert.deepEqual(listFeishuApps(), []);
  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({ appId: "cli_0123456789abcdef", appSecret: "x" }));  // privacy-guard: allow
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
    { name: "", appId: "cli_0123456789abcdef" },  // privacy-guard: allow
    { name: "alpha", appId: "cli_00000000000000f1" },
    { name: "ops-team", appId: null },
  ]);
});


test("add / remove: a bot is written as apps/<name>.json with mode 0600 and read back; bad input is refused with a status", async () => {
  const { FeishuAppInputError, addFeishuApp, removeFeishuApp } = await import("./apps.ts");
  const dir = path.join(home, "apps");
  const refuse = (input, status, re) => assert.throws(() => addFeishuApp(input), (error) => error instanceof FeishuAppInputError && error.status === status && re.test(error.message));
  refuse({ name: "Bad Name", appId: "cli_0123456789abcdef", appSecret: "s" }, 400, /名称/);  // privacy-guard: allow
  refuse({ name: "alpha", appId: "cli_short", appSecret: "s" }, 400, /App ID/);
  refuse({ name: "alpha", appId: "cli_0123456789abcdef", appSecret: "" }, 400, /Secret/);  // privacy-guard: allow
  refuse({ name: "alpha", appId: "cli_0123456789abcdef", appSecret: "has space" }, 400, /Secret/);  // privacy-guard: allow
  assert.deepEqual(fs.readdirSync(home), []); // nothing was written along the way

  fs.writeFileSync(path.join(home, "credentials.json"), JSON.stringify({ appId: "cli_1111111111111111", appSecret: "d" }));
  refuse({ name: "alpha", appId: "cli_1111111111111111", appSecret: "s" }, 409, /已经添加过/);

  assert.deepEqual(addFeishuApp({ name: " alpha ", appId: " cli_0123456789abcdef ", appSecret: " s3cret " }), { name: "alpha", appId: "cli_0123456789abcdef" });  // privacy-guard: allow
  const file = path.join(dir, "alpha.json");
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { appId: "cli_0123456789abcdef", appSecret: "s3cret" });  // privacy-guard: allow
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.deepEqual(listFeishuApps(), [{ name: "", appId: "cli_1111111111111111" }, { name: "alpha", appId: "cli_0123456789abcdef" }]);  // privacy-guard: allow
  refuse({ name: "alpha", appId: "cli_2222222222222222", appSecret: "s" }, 409, /已有名为/);

  // An existing file keeps its mode through writeFileSync: a new app still ends up 0600.
  fs.writeFileSync(path.join(dir, "ops.json"), "{}", { mode: 0o644 });
  assert.throws(() => addFeishuApp({ name: "ops", appId: "cli_3333333333333333", appSecret: "s" }), /已有名为/);
  fs.rmSync(path.join(dir, "ops.json"));
  addFeishuApp({ name: "ops", appId: "cli_3333333333333333", appSecret: "s" });
  assert.equal(fs.statSync(path.join(dir, "ops.json")).mode & 0o777, 0o600);

  removeFeishuApp("alpha");
  removeFeishuApp("ops");
  assert.deepEqual(listFeishuApps(), [{ name: "", appId: "cli_1111111111111111" }]);
  assert.throws(() => removeFeishuApp("alpha"), (error) => error instanceof FeishuAppInputError && error.status === 404);
  assert.throws(() => removeFeishuApp("../credentials"), (error) => error instanceof FeishuAppInputError); // only named apps, never the default file
  assert.ok(fs.existsSync(path.join(home, "credentials.json")));
});
