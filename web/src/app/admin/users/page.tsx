import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { desc } from "drizzle-orm";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { user } from "@/lib/db/auth-schema";
import { listInvites, inviteStatus } from "@/lib/invites/service";
import { UsersClient } from "./users-client";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const session = await requireAdmin(await headers());
  if (!session) redirect("/login");

  const userRows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      createdAt: user.createdAt,
    })
    .from(user)
    .orderBy(desc(user.createdAt));

  const inviteRows = await listInvites();

  const users = userRows.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role ?? "user",
    createdAt: u.createdAt.toISOString(),
  }));

  const invites = inviteRows.map((inv) => ({
    id: inv.id,
    token: inv.token,
    email: inv.email,
    role: inv.role,
    status: inviteStatus(inv),
    expiresAt: inv.expiresAt ? inv.expiresAt.toISOString() : null,
    usedAt: inv.usedAt ? inv.usedAt.toISOString() : null,
  }));

  return (
    <UsersClient
      currentUserId={session.user.id}
      initialUsers={users}
      initialInvites={invites}
    />
  );
}
