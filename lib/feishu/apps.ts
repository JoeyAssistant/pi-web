import { existsSync, readdirSync, readFileSync } from "fs";
import { homedir } from "node:os";
import { join } from "path";
import type { FeishuApp } from "./app-types";

/**
 * Feishu apps and per-directory defaults, as the pi-feishu-handoff extension keeps them. Read-only:
 * the extension owns its files. pi-web edits nothing here — it asks a session to run `/feishu`,
 * and the extension binds the session, writes the directory default, and connects.
 *
 *   apps:          `<STATE_DIR>/apps/<name>.json` = `{ appId, appSecret }`; `credentials.json` = the default app
 *   directory app: `<cwd>/.pi/settings.json` → `feishuHandoff.app` (which bot `/feishu` uses there)
 *   session:       see bindings.ts
 */

const APP_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const APP_ID_RE = /^cli_[0-9a-fA-F]{16}$/;

/** The extension's state directory (`PI_FEISHU_HANDOFF_HOME` for tests / other instances). */
export function feishuHandoffHome(): string {
  return process.env.PI_FEISHU_HANDOFF_HOME || join(homedir(), ".pi", "agent", "feishu-handoff");
}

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

/** The bot a bare `/feishu` uses in this directory: the named `app` in its `.pi/settings.json`, or null for the default app. */
export function readFeishuDirectoryApp(cwd: string): string | null {
  const file = join(cwd, ".pi", "settings.json");
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { feishuHandoff?: { app?: unknown } };
    const app = parsed?.feishuHandoff?.app;
    return typeof app === "string" && APP_NAME_RE.test(app) ? app : null;
  } catch {
    return null;
  }
}
