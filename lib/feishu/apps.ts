import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "fs";
import { homedir } from "node:os";
import { join } from "path";

/**
 * Feishu binding for a session, read from and written to the project's `.pi/settings.json`
 * (`feishuHandoff` section) — the contract of the pi-feishu-handoff extension, which does the
 * connecting. pi-web only edits the settings and asks the session to run `/feishu`; it never
 * talks to Feishu itself.
 *
 * Settings key of the extension in a project directory: `feishuHandoff: { app?, autoStart }`.
 * `app` names a file under the extension's `apps/` directory; absent = its default app.
 */

const APP_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** The extension's state directory (`PI_FEISHU_HANDOFF_HOME` for tests / other instances). */
export function feishuHandoffHome(): string {
  return process.env.PI_FEISHU_HANDOFF_HOME || join(homedir(), ".pi", "agent", "feishu-handoff");
}

import type { FeishuApp } from "./app-types";
export type { FeishuApp } from "./app-types";

const APP_ID_RE = /^cli_[0-9a-fA-F]{16}$/;

function readAppId(file: string): string | null {
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { appId?: unknown };
    return typeof parsed.appId === "string" && APP_ID_RE.test(parsed.appId) ? parsed.appId : null;
  } catch {
    return null;
  }
}

/** The apps the extension has credentials for: the default one first, then `apps/<name>.json` by name. */
export function listFeishuApps(): FeishuApp[] {
  const home = feishuHandoffHome();
  const apps: FeishuApp[] = [];
  const defaultId = readAppId(join(home, "credentials.json"));
  if (defaultId) apps.push({ name: "", appId: defaultId });
  const dir = join(home, "apps");
  if (!existsSync(dir)) return apps;
  try {
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
      const name = f.slice(0, -5);
      if (!APP_NAME_RE.test(name)) continue;
      apps.push({ name, appId: readAppId(join(dir, f)) });
    }
  } catch {
    /* the directory vanished between the check and the read: what was read stands */
  }
  return apps;
}



export interface FeishuProjectBinding {
  /** Named app, or null for the extension's default app. */
  app: string | null;
  /** The extension connects by itself whenever a pi session starts in this directory. */
  autoStart: boolean;
  /** False when the file or its section is missing or unreadable; the defaults above still apply. */
  configured: boolean;
}

export function readFeishuBinding(cwd: string): FeishuProjectBinding {
  const file = join(cwd, ".pi", "settings.json");
  let section: Record<string, unknown> | null = null;
  try {
    if (existsSync(file)) {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
      const value = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).feishuHandoff : undefined;
      if (value && typeof value === "object" && !Array.isArray(value)) section = value as Record<string, unknown>;
    }
  } catch {
    section = null;
  }
  const app = typeof section?.app === "string" && APP_NAME_RE.test(section.app) ? section.app : null;
  const autoStart = section?.autoStart === true;
  return { app, autoStart, configured: section !== null };
}

/** Merge `patch` into the project's `feishuHandoff` section; other keys and files are untouched. Returns the file written. */
export function writeFeishuBinding(cwd: string, patch: { app?: string | null; autoStart?: boolean }): string {
  const file = join(cwd, ".pi", "settings.json");
  let data: Record<string, unknown> = {};
  if (existsSync(file)) {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
  }
  const section = data.feishuHandoff && typeof data.feishuHandoff === "object" ? { ...(data.feishuHandoff as Record<string, unknown>) } : {};
  if (patch.app === null) delete section.app;
  else if (patch.app !== undefined) section.app = patch.app;
  if (patch.autoStart !== undefined) section.autoStart = patch.autoStart;
  data.feishuHandoff = section;
  mkdirSync(join(file, ".."), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o644 });
  renameSync(tmp, file);
  return file;
}
