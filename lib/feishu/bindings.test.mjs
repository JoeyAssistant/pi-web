import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { feishuBindingFor, feishuBindingsPath, planFeishuRestore, readFeishuBindings } from "./bindings.ts";

// pi-web reads (never writes) the extension's bindings.json: which sessions are on Feishu.
let home;
const originalHome = process.env.PI_FEISHU_HANDOFF_HOME;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "pi-web-feishu-bind-"));
  process.env.PI_FEISHU_HANDOFF_HOME = home;
});
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
  if (originalHome === undefined) delete process.env.PI_FEISHU_HANDOFF_HOME;
  else process.env.PI_FEISHU_HANDOFF_HOME = originalHome;
});

const write = (data) => fs.writeFileSync(feishuBindingsPath(), typeof data === "string" ? data : JSON.stringify(data));

test("bindings: no file, a malformed file and an empty object all mean no session is bound", () => {
  assert.equal(feishuBindingsPath(), path.join(home, "bindings.json"));
  assert.deepEqual(readFeishuBindings(), {});
  write("{ not json");
  assert.deepEqual(readFeishuBindings(), {});
  write([]);
  write("null");
  assert.deepEqual(readFeishuBindings(), {});
  assert.equal(feishuBindingFor("/tmp/s.jsonl"), null);
});

test("bindings: reads app (null = default app) and at; a session is looked up by its file", () => {
  write({
    "/p/a.jsonl": { app: "alpha", at: "2026-12-27T00:00:00.000Z" },
    "/p/b.jsonl": { app: null, at: "" },
    "/p/bad.jsonl": "nope",
    "/p/noapp.jsonl": { at: "x" },
  });
  assert.deepEqual(readFeishuBindings(), {
    "/p/a.jsonl": { app: "alpha", at: "2026-12-27T00:00:00.000Z" },
    "/p/b.jsonl": { app: null, at: "" },
    "/p/noapp.jsonl": { app: null, at: "x" },
  });
  assert.deepEqual(feishuBindingFor("/p/a.jsonl"), { app: "alpha", at: "2026-12-27T00:00:00.000Z" });
  assert.deepEqual(feishuBindingFor("/p/b.jsonl"), { app: null, at: "" });
  assert.equal(feishuBindingFor("/p/c.jsonl"), null);
  assert.equal(feishuBindingFor("/p/bad.jsonl"), null);
});

test("bindings: a session without a file (not saved yet) has no binding; a blank path is not a key", () => {
  write({ "/p/a.jsonl": { app: "alpha", at: "t" } });
  assert.equal(feishuBindingFor(null), null);
  assert.equal(feishuBindingFor(undefined), null);
  assert.equal(feishuBindingFor(""), null);
  assert.equal(feishuBindingFor("   "), null);
});

test("restore plan: reopen the bound sessions whose file still has a header; list the rest as missing", () => {
  const files = new Map([
    ["/p/a.jsonl", { id: "s-a", cwd: "/w/alpha" }],
    ["/p/b.jsonl", { id: "s-b", cwd: "/w/beta" }],
  ]);
  const plan = planFeishuRestore(
    { "/p/a.jsonl": { app: null, at: "t" }, "/p/gone.jsonl": { app: "alpha", at: "t" }, "/p/b.jsonl": { app: "alpha", at: "t" }, "/p/corrupt.jsonl": { app: null, at: "t" } },
    { exists: (f) => f !== "/p/gone.jsonl", header: (f) => files.get(f) ?? null },
  );
  assert.deepEqual(plan.toOpen, [
    { id: "s-a", sessionFile: "/p/a.jsonl", cwd: "/w/alpha" },
    { id: "s-b", sessionFile: "/p/b.jsonl", cwd: "/w/beta" },
  ]);
  assert.deepEqual(plan.missing, ["/p/gone.jsonl", "/p/corrupt.jsonl"]);
});

test("restore plan: nothing bound, nothing to open", () => {
  assert.deepEqual(planFeishuRestore({}, { exists: () => true, header: () => null }), { toOpen: [], missing: [] });
});
