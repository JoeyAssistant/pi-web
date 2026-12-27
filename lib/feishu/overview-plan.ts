import type { FeishuSessionBinding } from "./bindings";
import type { FeishuHolder } from "./locks";

/**
 * The Settings › Feishu page's whole picture, as a pure merge of what was read: the bots, which
 * session holds each, and the bound sessions. No I/O here, so the node tests can import it.
 */

export interface OverviewSession {
  sessionId: string;
  sessionFile: string;
  cwd: string;
  /** The name a person sees, or "" when the session file is gone. */
  sessionName: string;
  exists: boolean;
}

export interface FeishuOverviewApp {
  /** `""` for the default app. */
  name: string;
  appId: string | null;
  botName: string | null;
  /** The live holder, by its session; null when the bot is free. */
  inUseBy: { sessionId: string; sessionName: string; cwd: string; connection: FeishuHolder["connection"] } | null;
}

export interface FeishuOverviewBinding extends OverviewSession {
  app: string | null;
  at: string;
  connected: boolean;
  statusText: string | null;
}

export interface FeishuOverview {
  apps: FeishuOverviewApp[];
  /** Newest binding first. */
  bindings: FeishuOverviewBinding[];
}

export function planFeishuOverview(input: {
  apps: Array<{ name: string; appId: string | null; botName: string | null }>;
  /** Live holders by appId; a stale or absent lock is simply missing. */
  holders: Record<string, FeishuHolder | null>;
  bindings: Record<string, FeishuSessionBinding>;
  lookup(sessionFile: string): OverviewSession | null;
  stateOf(sessionId: string, sessionFile: string): { connected: boolean; statusText: string | null };
}): FeishuOverview {
  const bindings = Object.entries(input.bindings)
    .map(([sessionFile, binding]) => {
      const session = input.lookup(sessionFile) ?? { sessionId: "", sessionFile, cwd: "", sessionName: "", exists: false };
      const state = session.sessionId ? input.stateOf(session.sessionId, sessionFile) : { connected: false, statusText: null };
      return { ...session, app: binding.app, at: binding.at, connected: state.connected, statusText: state.statusText };
    })
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));

  const apps = input.apps.map((app) => {
    const holder = app.appId ? input.holders[app.appId] ?? null : null;
    const inUseBy = holder && holder.sessionFile
      ? (() => {
          const session = input.lookup(holder.sessionFile);
          return {
            sessionId: session?.sessionId ?? "",
            sessionName: holder.sessionName || session?.sessionName || "",
            cwd: holder.cwd || session?.cwd || "",
            connection: holder.connection,
          };
        })()
      : null;
    return { name: app.name, appId: app.appId, botName: app.botName, inUseBy };
  });
  return { apps, bindings };
}

/** What the left list calls a bot: its Feishu name, else its file name, else "default app". */
export function feishuAppLabel(app: { name: string; botName: string | null }, defaultAppLabel: string): string {
  return app.botName || app.name || defaultAppLabel;
}
