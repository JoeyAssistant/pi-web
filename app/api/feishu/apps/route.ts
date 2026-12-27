import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { FeishuAppInputError, addFeishuApp, removeFeishuApp } from "@/lib/feishu/apps";
import { readFeishuLock } from "@/lib/feishu/locks";
import { feishuHandoffHome, listFeishuApps } from "@/lib/feishu/apps";
import { feishuOverview } from "@/lib/feishu/overview";

export const dynamic = "force-dynamic";

/**
 * The bots, for Settings › Feishu.
 *   POST   /api/feishu/apps { name, appId, appSecret }  — add; the secret is stored, never echoed
 *   DELETE /api/feishu/apps?name=<name>                 — remove; refused while a session holds the bot
 */
export async function POST(req: Request) {
  let body: { name?: unknown; appId?: unknown; appSecret?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "请求体不是合法 JSON" }, { status: 400 });
  }
  try {
    const app = addFeishuApp({
      name: typeof body.name === "string" ? body.name : "",
      appId: typeof body.appId === "string" ? body.appId : "",
      appSecret: typeof body.appSecret === "string" ? body.appSecret : "",
    });
    return NextResponse.json({ app, ...(await feishuOverview()) });
  } catch (error) {
    if (error instanceof FeishuAppInputError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const name = new URL(req.url).searchParams.get("name") ?? "";
  try {
    const target = listFeishuApps().find((app) => app.name === name);
    if (!target) return NextResponse.json({ error: `没有名为「${name}」的机器人` }, { status: 404 });
    const holder = target.appId ? readFeishuLock(target.appId, feishuHandoffHome()) : null;
    if (holder) {
      const who = holder.sessionName || holder.cwd || `pid ${holder.pid}`;
      return NextResponse.json({ error: `机器人正被会话「${who}」使用，先断开它再删除` }, { status: 409 });
    }
    removeFeishuApp(name);
    return NextResponse.json(await feishuOverview());
  } catch (error) {
    if (error instanceof FeishuAppInputError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}
