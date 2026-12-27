import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { connectSessionToFeishu, disconnectSessionFromFeishu } from "@/lib/feishu/session-actions";
import { feishuOverview } from "@/lib/feishu/overview";

export const dynamic = "force-dynamic";

/**
 * Bind a session to Feishu, for Settings › Feishu (the session's own "飞书…" dialog does the same
 * through /api/agent/[id]/feishu). The session runs `/feishu [app]` / `/feishu off`; the
 * extension does the connecting and the remembering.
 *   POST   /api/feishu/bindings { sessionId, app?: string | null }
 *   DELETE /api/feishu/bindings { sessionId }
 */
export async function POST(req: Request) {
  let body: { sessionId?: unknown; app?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  if (!sessionId) return NextResponse.json({ error: "缺少 sessionId" }, { status: 400 });
  try {
    const result = await connectSessionToFeishu(sessionId, typeof body.app === "string" && body.app ? body.app : null);
    return NextResponse.json({ ...result, ...(await feishuOverview()) }, { status: result.ok ? 200 : 409 });
  } catch (error) {
    const status = typeof (error as { status?: unknown })?.status === "number" ? (error as { status: number }).status : 500;
    return NextResponse.json({ error: errorMessage(error) }, { status });
  }
}

export async function DELETE(req: Request) {
  let body: { sessionId?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  if (!sessionId) return NextResponse.json({ error: "缺少 sessionId" }, { status: 400 });
  try {
    const result = await disconnectSessionFromFeishu(sessionId);
    return NextResponse.json({ ...result, ...(await feishuOverview()) }, { status: result.ok ? 200 : 409 });
  } catch (error) {
    const status = typeof (error as { status?: unknown })?.status === "number" ? (error as { status: number }).status : 500;
    return NextResponse.json({ error: errorMessage(error) }, { status });
  }
}
