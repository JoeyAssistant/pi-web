import { NextResponse } from "next/server";
import { getRpcSession, startRpcSession } from "@/lib/rpc-manager";
import { readSessionHeader, resolveSessionPath } from "@/lib/session-reader";
import { errorMessage } from "@/lib/errors";
import { listFeishuApps, readFeishuBinding, writeFeishuBinding } from "@/lib/feishu/apps";
import { withBotNames } from "@/lib/feishu/app-names";

export const dynamic = "force-dynamic";

/**
 * Feishu for one session — the pi-feishu-handoff extension does the connecting; this route only
 * reads/edits the binding in the session directory's `.pi/settings.json` and asks the live
 * session to run `/feishu` (a slash command executes at once and never reaches the model).
 *
 *   GET  /api/agent/[id]/feishu                 → { apps, binding, connected, holder? }
 *   POST /api/agent/[id]/feishu { action: "connect", app?: string | null } | { action: "disconnect" }
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const cwd = await sessionCwd(id);
    if (!cwd) return NextResponse.json({ error: "Session not found" }, { status: 404 });
    return NextResponse.json({ apps: await withBotNames(listFeishuApps()), binding: readFeishuBinding(cwd), ...feishuState(id), cwd });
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
    const cwd = await sessionCwd(id);
    if (!cwd) return NextResponse.json({ error: "Session not found" }, { status: 404 });
    if (body.action !== "connect" && body.action !== "disconnect") {
      return NextResponse.json({ error: "action 必须是 connect 或 disconnect" }, { status: 400 });
    }
    let command = "/feishu";
    if (body.action === "connect") {
      const app = typeof body.app === "string" && body.app ? body.app : null;
      const apps = listFeishuApps();
      if (app && !apps.some((a) => a.name === app)) {
        return NextResponse.json({ error: `没有名为「${app}」的飞书应用`, apps }, { status: 400 });
      }
      // Persist first: the binding outlives this runtime (the next pi in this directory connects by itself),
      // and `/feishu <app>` reads the app from the settings.
      writeFeishuBinding(cwd, { app, autoStart: true });
      command = app ? `/feishu ${app}` : "/feishu";
    } else {
      writeFeishuBinding(cwd, { autoStart: false });
      command = "/feishu off";
    }

    let session = getRpcSession(id);
    if (!session?.isAlive()) {
      const filePath = await resolveSessionPath(id);
      if (!filePath) return NextResponse.json({ error: "Session not found" }, { status: 404 });
      ({ session } = await startRpcSession(id, filePath, undefined, {}));
    }
    await session.send({ type: "prompt", message: command, expandPromptTemplates: true });
    const state = feishuState(id);
    // The extension reports a refusal (bot held by another pi, no credentials…) through its
    // status text rather than by throwing: a connect counts only when the status says 已连接.
    const ok = body.action === "connect" ? state.connected !== null : state.statusText === null;
    return NextResponse.json({
      ok,
      ...state,
      binding: readFeishuBinding(cwd),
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

/** The directory a session runs in: the live wrapper knows; a cold one is read from its header. */
async function sessionCwd(id: string): Promise<string | null> {
  const live = getRpcSession(id);
  if (live?.isAlive()) return live.cwd;
  const filePath = await resolveSessionPath(id);
  return filePath ? readSessionHeader(filePath)?.cwd ?? null : null;
}
