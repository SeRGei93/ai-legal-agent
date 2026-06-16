export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { requireAdmin } from "@/lib/auth";
import { listUploadsByStatus } from "@/lib/moderation/queries";

/** GET /api/admin/uploads?status=pending — список загрузок */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const status = req.nextUrl.searchParams.get("status") ?? undefined;
  const rows = await listUploadsByStatus(status);
  return NextResponse.json(rows);
}
