import "dotenv/config";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, pool } from "@/lib/db";
import { user, account } from "@/lib/db/auth-schema";
import { auth } from "@/lib/auth";
import { logger } from "@/lib/logger";

const log = logger.child({ module: "seed-admin" });

/**
 * Бутстрап администратора из ADMIN_EMAIL / ADMIN_PASSWORD.
 * Идемпотентно и авторитетно: создаёт админа, если его нет, и приводит роль и
 * пароль в соответствие с .env (пароль — единственный «секрет логина» в env;
 * остальные ключи берутся из БД). Нужен, т.к. регистрация только по инвайту.
 */
export async function seedAdmin(): Promise<void> {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    log.warn("ADMIN_EMAIL/ADMIN_PASSWORD не заданы — пропуск сидинга админа");
    return;
  }
  if (password.length < 8) {
    log.error("ADMIN_PASSWORD должен быть не короче 8 символов");
    return;
  }

  let [u] = await db.select().from(user).where(eq(user.email, email)).limit(1);

  if (!u) {
    // Создаём через better-auth (хэширует пароль, создаёт credential-аккаунт)
    await auth.api.signUpEmail({
      body: { email, password, name: "Администратор" },
    });
    [u] = await db.select().from(user).where(eq(user.email, email)).limit(1);
    log.info({ email }, "админ создан");
  }

  if (!u) {
    log.error({ email }, "не удалось создать админа");
    return;
  }

  // Гарантируем роль admin
  if (u.role !== "admin") {
    await db.update(user).set({ role: "admin" }).where(eq(user.id, u.id));
    log.info({ email }, "роль admin назначена");
  }

  // Приводим пароль к значению из .env (авторитетно)
  const ctx = await auth.$context;
  const hashed = await ctx.password.hash(password);
  const [acc] = await db
    .select()
    .from(account)
    .where(and(eq(account.userId, u.id), eq(account.providerId, "credential")))
    .limit(1);

  if (acc) {
    await db
      .update(account)
      .set({ password: hashed, updatedAt: new Date() })
      .where(eq(account.id, acc.id));
  } else {
    await db.insert(account).values({
      id: randomUUID(),
      accountId: u.id,
      providerId: "credential",
      userId: u.id,
      password: hashed,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }
  log.info({ email }, "пароль админа синхронизирован с .env");
}

// Запуск напрямую: tsx src/lib/auth/seed-admin.ts
const isMain =
  process.argv[1]?.includes("seed-admin.ts") ||
  process.argv[1]?.includes("seed-admin.js");

if (isMain) {
  seedAdmin()
    .then(async () => {
      await pool.end();
      process.exit(0);
    })
    .catch((err) => {
      log.error({ err }, "seed-admin упал");
      process.exit(1);
    });
}
