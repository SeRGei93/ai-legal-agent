export const runtime = "nodejs";

import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { requireAdmin } from "@/lib/auth";
import { rejectUpload } from "@/lib/moderation/queries";

/** POST /api/admin/uploads/[id]/reject — отклонить загрузку */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const uploadId = Number(id);
  if (!Number.isFinite(uploadId)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const body: { reason?: string } = await req.json().catch(() => ({}));
  const reason = typeof body.reason === "string" ? body.reason : "";

  try {
    await rejectUpload(uploadId, reason);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Ошибка отклонения";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
