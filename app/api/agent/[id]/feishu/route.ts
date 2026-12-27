import { NextResponse } from "next/server";
import { getRpcSession, startRpcSession } from "@/lib/rpc-manager";
import { readSessionHeader, resolveSessionPath } from "@/lib/session-reader";
import { errorMessage } from "@/lib/errors";
import { listFeishuApps, readFeishuDirectoryApp } from "@/lib/feishu/apps";
import { feishuBindingFor } from "@/lib/feishu/bindings";
import { withBotNames } from "@/lib/feishu/app-names";

export const dynamic = "force-dynamic";

/**
 * Feishu for one session. The pi-feishu-handoff extension owns everything — the connection, the
 * session binding (`bindings.json`), the directory's default app. This route only reads those and
 * asks the live session to run `/feishu` (a slash command runs at once and never reaches the model).
 *
 *   GET  /api/agent/[id]/feishu
 *        → { apps, directoryApp, binding, connected, statusText }  (directoryApp = what the dialog pre-selects)
 *   POST /api/agent/[id]/feishu { action: "connect", app?: string | null } | { action: "disconnect" }
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const where = await sessionWhere(id);
    if (!where) return NextResponse.json({ error: "Session not found" }, { status: 404 });
    return NextResponse.json({
      apps: await withBotNames(listFeishuApps()),
      directoryApp: readFeishuDirectoryApp(where.cwd),
      binding: feishuBindingFor(where.sessionFile),
      ...feishuState(id),
    });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: { action?: unknown; app?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  try {
    if (body.action !== "connect" && body.action !== "disconnect") {
      return NextResponse.json({ error: "action 必须是 connect 或 disconnect" }, { status: 400 });
    }
    const where = await sessionWhere(id);
    if (!where) return NextResponse.json({ error: "Session not found" }, { status: 404 });
    let command: string;
    if (body.action === "connect") {
      // No app given: the directory's default (or the default app) — the extension decides.
      const app = typeof body.app === "string" && body.app ? body.app : null;
      if (app && !listFeishuApps().some((a) => a.name === app)) {
        return NextResponse.json({ error: `没有名为「${app}」的飞书应用`, apps: listFeishuApps() }, { status: 400 });
      }
      command = app ? `/feishu ${app}` : "/feishu";
    } else {
      command = "/feishu off";
    }

    let session = getRpcSession(id);
    if (!session?.isAlive()) {
      if (!where.sessionFile) return NextResponse.json({ error: "Session not found" }, { status: 404 });
      ({ session } = await startRpcSession(id, where.sessionFile, where.cwd, {}));
    }
    await session.send({ type: "prompt", message: command, expandPromptTemplates: true });
    const state = feishuState(id);
    // The extension reports a refusal (bot held by another pi, no credentials…) through its
    // status text rather than by throwing: a connect counts only when the status says 已连接.
    const ok = body.action === "connect" ? state.connected !== null : state.statusText === null;
    return NextResponse.json({
      ok,
      ...state,
      binding: feishuBindingFor(session.sessionFile || where.sessionFile),
      directoryApp: readFeishuDirectoryApp(where.cwd),
      ...(body.action === "connect" && !ok && state.statusText ? { error: state.statusText } : {}),
    }, { status: ok ? 200 : 409 });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}

/**
 * What the extension's status bar says about Feishu in this session: `connected` is the text only
 * when it reads 已连接; `statusText` is anything else it shows (连接中…, 被占用：…) so the page can
 * say why it is not connected.
 */
function feishuState(id: string): { connected: string | null; statusText: string | null } {
  const text = getRpcSession(id)?.getExtensionStatus("feishu-handoff") ?? null;
  return { connected: text && /已连接/.test(text) ? text : null, statusText: text };
}

/** Where a session lives: the live wrapper knows; a cold one is read from its file's header. */
async function sessionWhere(id: string): Promise<{ cwd: string; sessionFile: string | null } | null> {
  const live = getRpcSession(id);
  if (live?.isAlive()) return { cwd: live.cwd, sessionFile: live.sessionFile || null };
  const filePath = await resolveSessionPath(id);
  if (!filePath) return null;
  const cwd = readSessionHeader(filePath)?.cwd;
  return cwd ? { cwd, sessionFile: filePath } : null;
}
