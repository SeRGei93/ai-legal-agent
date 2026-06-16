import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { desc } from "drizzle-orm";
import { db } from "@/lib/db";
import { user } from "@/lib/db/auth-schema";
import { requireAdmin } from "@/lib/auth";

export const runtime = "nodejs";

/** GET /api/admin/users — список пользователей. Создание — только через инвайты. */
export async function GET(): Promise<NextResponse> {
  const session = await requireAdmin(await headers());
  if (!session) return new NextResponse("Forbidden", { status: 403 });

  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      banned: user.banned,
      createdAt: user.createdAt,
    })
    .from(user)
    .orderBy(desc(user.createdAt));

  return NextResponse.json({ users: rows });
}
