import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createInvite, listInvites, inviteStatus } from "@/lib/invites/service";

export const runtime = "nodejs";

/** GET /api/admin/invites — список инвайтов со статусом. */
export async function GET(): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) return new NextResponse("Forbidden", { status: 403 });

  const rows = await listInvites();
  const invites = rows.map((inv) => ({
    id: inv.id,
    token: inv.token,
    email: inv.email,
    role: inv.role,
    status: inviteStatus(inv),
    createdAt: inv.createdAt,
    expiresAt: inv.expiresAt,
    usedAt: inv.usedAt,
  }));
  return NextResponse.json({ invites });
}

/** POST /api/admin/invites — создать одноразовый инвайт. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) return new NextResponse("Forbidden", { status: 403 });

  const body = await req.json().catch(() => ({}));
  const role: "user" | "admin" = body.role === "admin" ? "admin" : "user";
  const email =
    typeof body.email === "string" && body.email.trim()
      ? body.email.trim()
      : null;
  const ttlDays =
    typeof body.ttlDays === "number" && body.ttlDays > 0 ? body.ttlDays : undefined;

  const invite = await createInvite({
    role,
    email,
    invitedBy: session.user.id,
    ttlDays,
  });

  return NextResponse.json({
    invite: {
      id: invite.id,
      token: invite.token,
      email: invite.email,
      role: invite.role,
      status: "active",
      createdAt: invite.createdAt,
      expiresAt: invite.expiresAt,
      usedAt: null,
    },
  });
}
