import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { startMeshNode, stopMeshNode } from "@/lib/mesh/session-actions";
import { meshOverview } from "@/lib/mesh/overview";

export const dynamic = "force-dynamic";

/**
 * Make a session a mesh node, for Settings › Mesh. The session runs `/mesh start <name>` /
 * `/mesh stop`; the extension does the registering and the remembering.
 *   POST   /api/mesh/nodes { sessionId, name }
 *   DELETE /api/mesh/nodes { sessionId }
 */
export async function POST(req: Request) {
  let body: { sessionId?: unknown; name?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!sessionId) return NextResponse.json({ error: "缺少 sessionId" }, { status: 400 });
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(name)) return NextResponse.json({ error: "节点名只能用小写字母、数字和 -，以字母开头" }, { status: 400 });
  try {
    const result = await startMeshNode(sessionId, name);
    return NextResponse.json({ ...result, ...(await meshOverview()) }, { status: result.ok ? 200 : 409 });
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
    const result = await stopMeshNode(sessionId);
    return NextResponse.json({ ...result, ...(await meshOverview()) }, { status: result.ok ? 200 : 409 });
  } catch (error) {
    const status = typeof (error as { status?: unknown })?.status === "number" ? (error as { status: number }).status : 500;
    return NextResponse.json({ error: errorMessage(error) }, { status });
  }
}
