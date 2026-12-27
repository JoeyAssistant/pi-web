import { getRpcSession, startRpcSession } from "@/lib/rpc-manager";
import { readSessionHeader, resolveSessionPath } from "@/lib/session-reader";
import { listFeishuApps } from "./apps";
import { feishuBindingFor, type FeishuSessionBinding } from "./bindings";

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
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "FeishuActionError";
  }
}

/**
 * What the extension's status bar says about Feishu in a session: `connected` is the text only
 * when it reads 已连接; `statusText` is anything else it shows (连接中…, 被占用：…) so a page can
 * say why it is not connected.
 */
export function feishuStateOf(id: string): { connected: string | null; statusText: string | null } {
  const text = getRpcSession(id)?.getExtensionStatus("feishu-handoff") ?? null;
  return { connected: text && /已连接/.test(text) ? text : null, statusText: text };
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
  return { ...feishuStateOf(id), binding: feishuBindingFor(sessionFile ?? getRpcSession(id)?.sessionFile) };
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
  // status text rather than by throwing: a connect counts only when the status says 已连接.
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
