export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { requireAdmin } from "@/lib/auth";
import { promoteVersion } from "@/lib/moderation/queries";

/** POST /api/admin/versions/[id]/promote — сделать редакцию действующей */
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const versionId = Number(id);
  if (!Number.isFinite(versionId)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  try {
    await promoteVersion(versionId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ошибка активации редакции";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
