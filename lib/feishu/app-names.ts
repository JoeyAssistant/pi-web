import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { feishuHandoffHome } from "./apps";
import type { FeishuApp } from "./app-types";

/**
 * The bot's display name, as the person sees it in Feishu: `GET /open-apis/bot/v3/info` with the
 * app's own tenant token. Needs no extra scope (the same call pi-feishu-handoff makes for the bot's
 * open_id). Server-side only: it reads the app secrets. Cached per app for two hours; a failure
 * yields null and the page falls back to the masked App ID.
 */

const TTL_MS = 2 * 60 * 60 * 1000;
const TIMEOUT_MS = 4000;
const cache = new Map<string, { name: string | null; at: number }>();

interface AppFile { appId?: unknown; appSecret?: unknown; domain?: unknown }

function readAppSecret(app: FeishuApp): { appId: string; appSecret: string; domain: "feishu" | "lark" } | null {
  const home = feishuHandoffHome();
  const file = app.name ? join(home, "apps", `${app.name}.json`) : join(home, "credentials.json");
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as AppFile;
    if (typeof parsed.appId !== "string" || typeof parsed.appSecret !== "string") return null;
    return { appId: parsed.appId, appSecret: parsed.appSecret, domain: parsed.domain === "lark" ? "lark" : "feishu" };
  } catch {
    return null;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** `null` when Feishu cannot be reached or the app does not answer; never throws. */
export async function feishuBotName(app: FeishuApp): Promise<string | null> {
  const key = `${app.appId ?? "?"}:${app.name}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.name;
  let name: string | null = null;
  try {
    const secret = readAppSecret(app);
    if (secret) {
      const base = secret.domain === "lark" ? "https://open.larksuite.com" : "https://open.feishu.cn";
      const token = await postJson<{ code: number; tenant_access_token?: string }>(`${base}/open-apis/auth/v3/tenant_access_token/internal`, {
        app_id: secret.appId,
        app_secret: secret.appSecret,
      });
      if (token.code === 0 && token.tenant_access_token) {
        const info = await fetch(`${base}/open-apis/bot/v3/info`, {
          headers: { Authorization: `Bearer ${token.tenant_access_token}` },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        const data = (await info.json()) as { code?: number; bot?: { app_name?: string } };
        if (data.code === 0 && data.bot?.app_name) name = data.bot.app_name;
      }
    }
  } catch {
    name = null;
  }
  cache.set(key, { name, at: Date.now() });
  return name;
}

/** The apps with their bot names where Feishu answered; each lookup is bounded and runs in parallel. */
export async function withBotNames(apps: FeishuApp[]): Promise<Array<FeishuApp & { botName: string | null }>> {
  return Promise.all(apps.map(async (app) => ({ ...app, botName: app.appId ? await feishuBotName(app) : null })));
}
