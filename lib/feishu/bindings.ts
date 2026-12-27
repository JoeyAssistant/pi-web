import { existsSync, readFileSync } from "fs";
import { homedir } from "node:os";
import { join } from "path";

/**
 * Which sessions are on Feishu — the extension's `bindings.json`, read-only here:
 * `{ "<sessionFile>": { "app": string | null, "at": ISO } }`. A bound session reconnects whenever a
 * pi opens it; after a server restart pi-web opens them itself (restore.ts).
 */

export interface FeishuSessionBinding {
  /** Named app, or null for the default app. */
  app: string | null;
  /** When the person bound the session. */
  at: string;
}

export function feishuBindingsPath(): string {
  // Not shared with apps.ts: a lib file the node tests import may only use extension-less relative
  // imports for types (see lib/session-reader.ts, which no test imports directly).
  const home = process.env.PI_FEISHU_HANDOFF_HOME || join(homedir(), ".pi", "agent", "feishu-handoff");
  return join(home, "bindings.json");
}

export function readFeishuBindings(path = feishuBindingsPath()): Record<string, FeishuSessionBinding> {
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, FeishuSessionBinding> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const app = (value as { app?: unknown }).app;
      const at = (value as { at?: unknown }).at;
      out[join(key)] = { app: typeof app === "string" && app ? app : null, at: typeof at === "string" ? at : "" };
    }
    return out;
  } catch {
    return {};
  }
}

export function feishuBindingFor(sessionFile: string | null | undefined): FeishuSessionBinding | null {
  const key = sessionFile?.trim() ? join(sessionFile.trim()) : null;
  return key ? readFeishuBindings()[key] ?? null : null;
}

export interface SessionLocation {
  id: string;
  sessionFile: string;
  cwd: string;
}

/**
 * After a restart, which bound sessions to reopen: those whose file still exists and reads as a
 * session. The others are listed as `missing` and left alone — forgetting them is the extension's.
 * `exists` and `header` are injected so this file stays free of aliases (the node tests import it).
 */
export function planFeishuRestore(
  bindings: Record<string, FeishuSessionBinding>,
  io: { exists: (file: string) => boolean; header: (file: string) => { id: string; cwd: string } | null },
): { toOpen: SessionLocation[]; missing: string[] } {
  const toOpen: SessionLocation[] = [];
  const missing: string[] = [];
  for (const [sessionFile] of Object.entries(bindings)) {
    const header = io.exists(sessionFile) ? io.header(sessionFile) : null;
    if (header) toOpen.push({ id: header.id, sessionFile, cwd: header.cwd });
    else missing.push(sessionFile);
  }
  return { toOpen, missing };
}
