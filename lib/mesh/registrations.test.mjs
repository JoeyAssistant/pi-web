import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { meshRegistrationsPath, readMeshRegistrations } from "./registrations.ts";
import { readMeshNode } from "./nodes.ts";

// pi-web reads (never writes) the pi-mesh extension's registrations.json and node records.
let home;
const originalHome = process.env.PI_MESH_HOME;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "pi-web-mesh-"));
  process.env.PI_MESH_HOME = home;
});
afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
  if (originalHome === undefined) delete process.env.PI_MESH_HOME;
  else process.env.PI_MESH_HOME = originalHome;
});

test("registrations: no file, a malformed file and an empty object all mean no node", () => {
  assert.equal(meshRegistrationsPath(), path.join(home, "registrations.json"));
  assert.deepEqual(readMeshRegistrations(), {});
  fs.writeFileSync(meshRegistrationsPath(), "{ not json");
  assert.deepEqual(readMeshRegistrations(), {});
  fs.writeFileSync(meshRegistrationsPath(), "[]");
  assert.deepEqual(readMeshRegistrations(), {});
});

test("registrations: reads name and at by session file; a bad name or a bad entry is skipped", () => {
  fs.writeFileSync(meshRegistrationsPath(), JSON.stringify({
    "/s/alpha.jsonl": { name: "alpha", at: "2026-12-28T00:00:00.000Z" },
    "/s/bad.jsonl": { name: "Bad Name!", at: "t" },
    "/s/nope.jsonl": "x",
  }));
  assert.deepEqual(readMeshRegistrations(), { "/s/alpha.jsonl": { name: "alpha", at: "2026-12-28T00:00:00.000Z" } });
});

test("node record: online only while the record's process is alive; an unreadable or partial record is no node", () => {
  const dir = path.join(home, "nodes");
  fs.mkdirSync(dir);
  assert.equal(readMeshNode("alpha", home), null); // no record
  fs.writeFileSync(path.join(dir, "beta.json"), "{ not json");
  assert.equal(readMeshNode("beta", home), null);
  fs.writeFileSync(path.join(dir, "beta.json"), JSON.stringify({ name: "beta" })); // no pid
  assert.equal(readMeshNode("beta", home), null);
  fs.writeFileSync(path.join(dir, "alpha.json"), JSON.stringify({ name: "alpha", pid: 4242, startedAt: "t", cwd: "/w/alpha", model: "glm/x" }));
  assert.deepEqual(readMeshNode("alpha", home, () => false), null); // the process is gone
  assert.deepEqual(readMeshNode("alpha", home, () => true), { name: "alpha", pid: 4242, startedAt: "t", cwd: "/w/alpha", model: "glm/x" });
  assert.equal(readMeshNode("../x", home, () => true), null); // a name is a name
});
