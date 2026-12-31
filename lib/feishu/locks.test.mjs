import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FEISHU_LOCK_STALE_MS, readFeishuLock } from "./locks.ts";

// pi-web's read-only view of the extension's gateway lock: who holds a bot right now.
let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-web-feishu-lock-")); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
const file = (appId) => path.join(dir, `gateway-${appId}.json`);
const record = (over = {}) => JSON.stringify({
  appId: "cli_0123456789abcdef", pid: process.pid, token: "t", role: "rpc", cwd: "/w",  // privacy-guard: allow
  sessionFile: "/s.jsonl", sessionName: "work", startedAt: new Date().toISOString(),
  heartbeatAt: new Date().toISOString(), connection: "connected", ...over,
});

test("lock: no record, an unreadable one, or one without pid/heartbeat means nobody holds the bot", () => {
  assert.equal(readFeishuLock("cli_0123456789abcdef", dir), null);  // privacy-guard: allow
  fs.writeFileSync(file("cli_0123456789abcdef"), "{ not json");  // privacy-guard: allow
  assert.equal(readFeishuLock("cli_0123456789abcdef", dir), null);  // privacy-guard: allow
  fs.writeFileSync(file("cli_0123456789abcdef"), JSON.stringify({ appId: "cli_0123456789abcdef" }));  // privacy-guard: allow
  assert.equal(readFeishuLock("cli_0123456789abcdef", dir), null);  // privacy-guard: allow
});

test("lock: a live process with a fresh heartbeat is the holder, read back whole", () => {
  fs.writeFileSync(file("cli_0123456789abcdef"), record());  // privacy-guard: allow
  assert.deepEqual(readFeishuLock("cli_0123456789abcdef", dir), {  // privacy-guard: allow
    appId: "cli_0123456789abcdef", pid: process.pid, role: "rpc", cwd: "/w", sessionFile: "/s.jsonl",  // privacy-guard: allow
    sessionName: "work", connection: "connected",
    startedAt: JSON.parse(fs.readFileSync(file("cli_0123456789abcdef"), "utf8")).startedAt,  // privacy-guard: allow
    heartbeatAt: JSON.parse(fs.readFileSync(file("cli_0123456789abcdef"), "utf8")).heartbeatAt,  // privacy-guard: allow
  });
});

test("lock: a silent heartbeat or a dead process is not a holder; the live one keeps the bot until then", () => {
  const now = Date.now();
  fs.writeFileSync(file("cli_0123456789abcdef"), record({ heartbeatAt: new Date(now - FEISHU_LOCK_STALE_MS - 1).toISOString() }));  // privacy-guard: allow
  assert.equal(readFeishuLock("cli_0123456789abcdef", dir, now), null);  // privacy-guard: allow
  fs.writeFileSync(file("cli_0123456789abcdef"), record({ heartbeatAt: new Date(now - FEISHU_LOCK_STALE_MS + 500).toISOString() }));  // privacy-guard: allow
  assert.notEqual(readFeishuLock("cli_0123456789abcdef", dir, now), null);  // privacy-guard: allow
  fs.writeFileSync(file("cli_0123456789abcdef"), record({ pid: 2147483646 }));  // privacy-guard: allow
  assert.equal(readFeishuLock("cli_0123456789abcdef", dir, now), null);  // privacy-guard: allow
});

test("lock: a record written before session names existed still reads (sessionName null)", () => {
  fs.writeFileSync(file("cli_0123456789abcdef"), record());  // privacy-guard: allow
  const legacy = JSON.parse(fs.readFileSync(file("cli_0123456789abcdef"), "utf8"));  // privacy-guard: allow
  delete legacy.sessionName;
  fs.writeFileSync(file("cli_0123456789abcdef"), JSON.stringify(legacy));  // privacy-guard: allow
  assert.equal(readFeishuLock("cli_0123456789abcdef", dir)?.sessionName, null);  // privacy-guard: allow
});
