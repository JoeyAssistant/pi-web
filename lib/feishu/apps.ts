import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "fs";
import { homedir } from "node:os";
import { join } from "path";
import type { FeishuApp } from "./app-types";

/**
 * Feishu apps and per-directory defaults, as the pi-feishu-handoff extension keeps them. Read-only:
 * the extension owns its files. pi-web edits nothing here — it asks a session to run `/feishu`,
 * and the extension binds the session, writes the directory default, and connects.
 *
 *   apps:          `<STATE_DIR>/apps/<name>.json` = `{ appId, appSecret }`; `credentials.json` = the default app
 *   session:       see bindings.ts — which bot a session uses is that session's own, never its directory's
 * The exception to read-only is `addFeishuApp` / `removeFeishuApp`: a credential cannot go through a
 * session command, so the host stores it (see there).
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

export const FEISHU_APP_NAME_RE = APP_NAME_RE;
export const FEISHU_APP_ID_RE = APP_ID_RE;

/** `apps/` under the extension's state directory; made (0700) on demand. */
export function feishuAppsDir(): string {
  return join(feishuHandoffHome(), "apps");
}

/** Why an app could not be added: `status` is the HTTP status pi-web answers with. */
export class FeishuAppInputError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "FeishuAppInputError";
    this.status = status;
  }
}

/**
 * Add a bot: write `apps/<name>.json` = `{ appId, appSecret }`, mode 0600, exactly as the
 * pi-feishu-handoff extension reads it. This is the one thing pi-web writes of the extension's:
 * a credential cannot travel through a session command (it would land in the conversation), so
 * the host stores it for the person. Bindings, locks and the rest stay the extension's own.
 * The secret is never logged and never returned.
 */
export function addFeishuApp(input: { name: string; appId: string; appSecret: string }): { name: string; appId: string } {
  const name = input.name.trim();
  const appId = input.appId.trim();
  const appSecret = input.appSecret.trim();
  if (!APP_NAME_RE.test(name)) {
    throw new FeishuAppInputError("名称只能用小写字母、数字、- 和 _，且以字母或数字开头", 400);
  }
  if (!APP_ID_RE.test(appId)) {
    throw new FeishuAppInputError("App ID 格式不对，应为 cli_ 开头的 20 位", 400);
  }
  if (!appSecret || /\s/.test(appSecret)) {
    throw new FeishuAppInputError("App Secret 不能为空，也不能含空格", 400);
  }
  const file = join(feishuAppsDir(), `${name}.json`);
  if (existsSync(file)) {
    throw new FeishuAppInputError(`已有名为「${name}」的机器人`, 409);
  }
  if (listFeishuApps().some((app) => app.appId === appId)) {
    throw new FeishuAppInputError("这个 App ID 已经添加过", 409);
  }
  mkdirSync(feishuAppsDir(), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify({ appId, appSecret }, null, 2)}\n`, { mode: 0o600 });
  try {
    chmodSync(file, 0o600); // an existing file's mode is kept by writeFileSync: set it regardless
  } catch {
    /* the file was just created with 0600; nothing more to do */
  }
  return { name, appId };
}

/** Remove a bot's credentials. Only named apps under `apps/`: the default app is `credentials.json`, not managed here. */
export function removeFeishuApp(name: string): void {
  const file = join(feishuAppsDir(), `${name}.json`);
  if (!APP_NAME_RE.test(name) || !existsSync(file)) {
    throw new FeishuAppInputError(`没有名为「${name}」的机器人`, 404);
  }
  unlinkSync(file);
}
