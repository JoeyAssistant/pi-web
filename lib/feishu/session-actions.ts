import { join } from "path";
import { getRpcSession, startRpcSession } from "@/lib/rpc-manager";
import { readSessionHeader, resolveSessionPath } from "@/lib/session-reader";
import { feishuHandoffHome, listFeishuApps } from "./apps";
import { feishuBindingFor, type FeishuSessionBinding } from "./bindings";
import { readFeishuLock, type FeishuHolder } from "./locks";

/**
 * Ask a session's pi-feishu-handoff extension to connect it to Feishu or disconnect it. The
 * extension owns the connection and the binding; this runs its `/feishu` command in that
 * session (a slash command runs at once and never reaches the model). A session that is not
 * running is opened first — the same thing a restart does for every bound session.
 */

export interface FeishuActionState {
  connected: string | null;
  statusText: string | null;
  binding: FeishuSessionBinding | null;
}
export type FeishuActionResult = FeishuActionState & { ok: boolean; error?: string };

class FeishuActionError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "FeishuActionError";
    this.status = status;
  }
}

/**
 * Whether a session holds a bot's connection, from the extension's gateway locks — never from
 * the status bar, whose text changes with what the session is doing (a running task reads
 * 「任务进行中 · 镜像到飞书」 while the link is up). The lock's `connection` is what the
 * extension's transport last reported.
 */
export function holderOfSession(sessionFile: string | null | undefined): FeishuHolder | null {
  if (!sessionFile) return null;
  const key = join(sessionFile.trim());
  const home = feishuHandoffHome();
  for (const app of listFeishuApps()) {
    if (!app.appId) continue;
    const holder = readFeishuLock(app.appId, home);
    if (holder?.sessionFile && join(holder.sessionFile) === key) return holder;
  }
  return null;
}

const CONNECTED_TEXT = "📱 飞书已连接";

/**
 * A session's Feishu state: `connected` is set only while its lock says the transport is up;
 * `statusText` is what the status bar shows while it is not (连接中…, 被占用：…), so a page can
 * say why.
 */
export function feishuStateOf(id: string, sessionFile?: string | null): { connected: string | null; statusText: string | null } {
  const holder = holderOfSession(sessionFile ?? getRpcSession(id)?.sessionFile);
  if (holder?.connection === "connected") return { connected: CONNECTED_TEXT, statusText: null };
  const text = getRpcSession(id)?.getExtensionStatus("feishu-handoff") ?? null;
  return { connected: null, statusText: text && /已连接/.test(text) ? null : text };
}

/** Where a session lives: the live wrapper knows; a cold one is read from its file's header. */
export async function sessionWhere(id: string): Promise<{ cwd: string; sessionFile: string | null } | null> {
  const live = getRpcSession(id);
  if (live?.isAlive()) return { cwd: live.cwd, sessionFile: live.sessionFile || null };
  const filePath = await resolveSessionPath(id);
  if (!filePath) return null;
  const cwd = readSessionHeader(filePath)?.cwd;
  return cwd ? { cwd, sessionFile: filePath } : null;
}

export function feishuSessionState(id: string, sessionFile?: string | null): FeishuActionState {
  const file = sessionFile ?? getRpcSession(id)?.sessionFile ?? null;
  return { ...feishuStateOf(id, file), binding: feishuBindingFor(file) };
}

async function runFeishuCommand(id: string, command: string): Promise<string> {
  const where = await sessionWhere(id);
  if (!where) throw new FeishuActionError("会话不存在", 404);
  let session = getRpcSession(id);
  if (!session?.isAlive()) {
    if (!where.sessionFile) throw new FeishuActionError("会话尚未保存，发一条消息后再试", 409);
    ({ session } = await startRpcSession(id, where.sessionFile, where.cwd, {}));
  }
  await session.send({ type: "prompt", message: command, expandPromptTemplates: true });
  return session.sessionFile || where.sessionFile || "";
}

/** `/feishu` or `/feishu <app>`: connect (or switch to another bot). No app = the default app. */
export async function connectSessionToFeishu(id: string, app: string | null): Promise<FeishuActionResult> {
  if (app && !listFeishuApps().some((a) => a.name === app)) {
    return { ok: false, connected: null, statusText: null, binding: null, error: `没有名为「${app}」的机器人` };
  }
  const sessionFile = await runFeishuCommand(id, app ? `/feishu ${app}` : "/feishu");
  const state = feishuSessionState(id, sessionFile);
  // The extension reports a refusal (bot held by another pi, no credentials…) through its
  // status text rather than by throwing: a connect counts only while the lock says connected.
  const ok = state.connected !== null;
  return { ok, ...state, ...(ok ? {} : { error: state.statusText ?? "未连上" }) };
}

/** `/feishu off`: disconnect and forget the binding. */
export async function disconnectSessionFromFeishu(id: string): Promise<FeishuActionResult> {
  const sessionFile = await runFeishuCommand(id, "/feishu off");
  const state = feishuSessionState(id, sessionFile);
  const ok = state.connected === null;
  return { ok, ...state, ...(ok ? {} : { error: state.statusText ?? "没能断开" }) };
}
