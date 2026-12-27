import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { feishuOverview } from "@/lib/feishu/overview";

export const dynamic = "force-dynamic";

/** Settings › Feishu: `GET /api/feishu` → { apps, bindings } (see lib/feishu/overview-plan.ts). */
export async function GET() {
  try {
    return NextResponse.json(await feishuOverview());
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}
