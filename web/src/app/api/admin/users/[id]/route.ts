import { headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { auth, requireAdmin } from "@/lib/auth";

export const runtime = "nodejs";

/** PATCH /api/admin/users/[id] — сменить роль (user/admin). */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const h = await headers();
  const session = await requireAdmin(h);
  if (!session) return new NextResponse("Forbidden", { status: 403 });

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const role: "user" | "admin" = body.role === "admin" ? "admin" : "user";

  if (session.user.id === id && role !== "admin") {
    return NextResponse.json(
      { error: "Нельзя снять роль администратора с самого себя" },
      { status: 400 },
    );
  }

  try {
    await auth.api.setRole({ body: { userId: id, role }, headers: h });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

/** DELETE /api/admin/users/[id] — удалить пользователя. */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const h = await headers();
  const session = await requireAdmin(h);
  if (!session) return new NextResponse("Forbidden", { status: 403 });

  const { id } = await params;
  if (session.user.id === id) {
    return NextResponse.json(
      { error: "Нельзя удалить самого себя" },
      { status: 400 },
    );
  }

  try {
    await auth.api.removeUser({ body: { userId: id }, headers: h });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
