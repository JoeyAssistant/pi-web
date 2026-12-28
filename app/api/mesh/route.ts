import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { meshOverview } from "@/lib/mesh/overview";

export const dynamic = "force-dynamic";

/** Settings › Mesh: `GET /api/mesh` → { nodes } (see lib/mesh/overview.ts). */
export async function GET() {
  try {
    return NextResponse.json(await meshOverview());
  } catch (error) {
    return NextResponse.json({ error: errorMessage(error) }, { status: 500 });
  }
}
