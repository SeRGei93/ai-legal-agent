import { NextRequest, NextResponse } from "next/server";
import { acceptInvite, InviteError } from "@/lib/invites/service";

export const runtime = "nodejs";

/** POST /api/invites/accept — приём инвайта: создаёт аккаунт по токену. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const body = await req.json().catch(() => ({}));
  const token = String(body.token ?? "");
  const name = String(body.name ?? "");
  const email = String(body.email ?? "");
  const password = String(body.password ?? "");

  try {
    await acceptInvite({ token, name, email, password });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof InviteError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const msg = err instanceof Error ? err.message : "Внутренняя ошибка";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
