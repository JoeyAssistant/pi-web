import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { listFeishuApps } from "@/lib/feishu/apps";
import { withBotNames } from "@/lib/feishu/app-names";
import { feishuSessionState, sessionWhere, connectSessionToFeishu, disconnectSessionFromFeishu } from "@/lib/feishu/session-actions";

export const dynamic = "force-dynamic";

/**
 * Feishu for one session, as its right-click "飞书…" dialog uses it.
 *
 *   GET  /api/agent/[id]/feishu
 *        → { apps, connected, statusText, binding }
 *   POST /api/agent/[id]/feishu { action: "connect", app?: string | null } | { action: "disconnect" }
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const where = await sessionWhere(id);
    if (!where) return NextResponse.json({ error: "Session not found" }, { status: 404 });
    return NextResponse.json({
      apps: await withBotNames(listFeishuApps()),
      ...feishuSessionState(id, where.sessionFile),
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
    const result = body.action === "connect"
      ? await connectSessionToFeishu(id, typeof body.app === "string" && body.app ? body.app : null)
      : body.action === "disconnect"
        ? await disconnectSessionFromFeishu(id)
        : null;
    if (!result) return NextResponse.json({ error: "action 必须是 connect 或 disconnect" }, { status: 400 });
    return NextResponse.json(result, { status: result.ok ? 200 : 409 });
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}
