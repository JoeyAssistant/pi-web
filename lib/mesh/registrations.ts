import { existsSync, readFileSync } from "fs";
import { homedir } from "node:os";
import { join } from "path";

/**
 * pi-web's read-only view of the pi-mesh extension's `registrations.json`: which sessions are
 * nodes on the mesh, and under what name — `{ "<sessionFile>": { "name": "alpha", "at": ISO } }`.
 * The extension owns the file: it registers a session when the session runs `/mesh start`, and
 * comes up as that node whenever the session is opened. pi-web never writes here.
 */

const NODE_NAME_RE = /^[a-z][a-z0-9-]{0,63}$/;

/** The extension's home directory (`PI_MESH_HOME` for tests / other instances). */
export function meshHome(): string {
  return process.env.PI_MESH_HOME || join(homedir(), ".pi", "agent", "mesh");
}

export interface MeshRegistration {
  name: string;
  at: string;
}

export function meshRegistrationsPath(home = meshHome()): string {
  return join(home, "registrations.json");
}

export function readMeshRegistrations(path = meshRegistrationsPath()): Record<string, MeshRegistration> {
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, MeshRegistration> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const name = (value as { name?: unknown } | null)?.name;
      const at = (value as { at?: unknown } | null)?.at;
      if (typeof name === "string" && NODE_NAME_RE.test(name)) out[join(key)] = { name, at: typeof at === "string" ? at : "" };
    }
    return out;
  } catch {
    return {};
  }
}
