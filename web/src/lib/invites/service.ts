import { randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { invites, type Invite } from "@/lib/db/schema";
import { user } from "@/lib/db/auth-schema";
import { auth } from "@/lib/auth";

/** Ошибка приёма инвайта (с пользовательским сообщением). */
export class InviteError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "InviteError";
  }
}

const DEFAULT_TTL_DAYS = 7;

export type InviteStatus = "active" | "used" | "expired";

export function inviteStatus(inv: Invite, now = new Date()): InviteStatus {
  if (inv.usedAt) return "used";
  if (inv.expiresAt && inv.expiresAt.getTime() < now.getTime()) return "expired";
  return "active";
}

/** Создаёт одноразовый инвайт, возвращает запись (token — в ней). */
export async function createInvite(opts: {
  role: "user" | "admin";
  email?: string | null;
  invitedBy?: string | null;
  ttlDays?: number;
}): Promise<Invite> {
  const token = randomBytes(24).toString("base64url");
  const ttlDays = opts.ttlDays ?? DEFAULT_TTL_DAYS;
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  const [row] = await db
    .insert(invites)
    .values({
      token,
      role: opts.role,
      email: opts.email?.trim().toLowerCase() || null,
      invitedBy: opts.invitedBy ?? null,
      expiresAt,
    })
    .returning();

  return row;
}

/** Все инвайты (новые сверху). */
export async function listInvites(): Promise<Invite[]> {
  return db.select().from(invites).orderBy(desc(invites.createdAt));
}

/** Удаляет (отзывает) инвайт. */
export async function revokeInvite(id: number): Promise<void> {
  await db.delete(invites).where(eq(invites.id, id));
}

/** Возвращает действующий инвайт по токену (не использован и не истёк), иначе null. */
export async function getValidInvite(token: string): Promise<Invite | null> {
  if (!token) return null;
  const [inv] = await db
    .select()
    .from(invites)
    .where(eq(invites.token, token))
    .limit(1);
  if (!inv) return null;
  if (inviteStatus(inv) !== "active") return null;
  return inv;
}

/**
 * Приём инвайта: создаёт аккаунт (in-process, минуя заблокированный публичный
 * sign-up), назначает роль и одноразово помечает инвайт использованным.
 */
export async function acceptInvite(input: {
  token: string;
  name: string;
  email: string;
  password: string;
}): Promise<{ userId: string | undefined }> {
  const inv = await getValidInvite(input.token);
  if (!inv) {
    throw new InviteError("Приглашение недействительно или уже использовано");
  }

  const email = (inv.email ?? input.email ?? "").trim().toLowerCase();
  if (!email) throw new InviteError("Email обязателен");
  if (inv.email && email !== inv.email.toLowerCase()) {
    throw new InviteError("Email не совпадает с приглашением");
  }
  if (!input.password || input.password.length < 8) {
    throw new InviteError("Пароль должен быть не короче 8 символов");
  }

  // Атомарно «забираем» инвайт — защита от двойного использования
  const claimed = await db
    .update(invites)
    .set({ usedAt: new Date() })
    .where(and(eq(invites.id, inv.id), isNull(invites.usedAt)))
    .returning({ id: invites.id });
  if (claimed.length === 0) {
    throw new InviteError("Приглашение уже использовано");
  }

  let newUserId: string | undefined;
  try {
    const created = await auth.api.signUpEmail({
      body: { email, password: input.password, name: input.name?.trim() || email },
    });
    newUserId = created?.user?.id;
  } catch (err) {
    // Откат «забора» инвайта, чтобы им можно было воспользоваться повторно
    await db.update(invites).set({ usedAt: null }).where(eq(invites.id, inv.id));
    throw new InviteError(
      err instanceof Error ? err.message : "Не удалось создать аккаунт",
    );
  }

  if (newUserId) {
    await db
      .update(invites)
      .set({ usedByUserId: newUserId })
      .where(eq(invites.id, inv.id));
    if (inv.role === "admin") {
      await db.update(user).set({ role: "admin" }).where(eq(user.id, newUserId));
    }
  }

  return { userId: newUserId };
}
