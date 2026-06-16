import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { revokeInvite } from "@/lib/invites/service";

export const runtime = "nodejs";

/** DELETE /api/admin/invites/[id] — отозвать инвайт. */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) return new NextResponse("Forbidden", { status: 403 });

  const { id } = await params;
  const inviteId = Number(id);
  if (!Number.isInteger(inviteId)) {
    return NextResponse.json({ error: "Некорректный id" }, { status: 400 });
  }

  await revokeInvite(inviteId);
  return NextResponse.json({ ok: true });
}
