import { NextResponse } from "next/server";
import { getValidInvite } from "@/lib/invites/service";

export const runtime = "nodejs";

/** GET /api/invites/[token] — проверка инвайта (публичный, для страницы приёма). */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<NextResponse> {
  const { token } = await params;
  const inv = await getValidInvite(token);
  if (!inv) {
    return NextResponse.json({ error: "invalid" }, { status: 404 });
  }
  return NextResponse.json({ email: inv.email, role: inv.role });
}
