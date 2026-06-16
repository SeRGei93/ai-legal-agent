import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins/admin";
import { db } from "@/lib/db";
import * as authSchema from "@/lib/db/auth-schema";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: authSchema,
  }),
  emailAndPassword: {
    enabled: true,
  },
  // Google-вход временно отключён. Самостоятельная регистрация закрыта —
  // аккаунты создаются только по одноразовому инвайту из админки
  // (публичный POST /api/auth/sign-up блокируется в middleware, а инвайт-приём
  // вызывает auth.api.signUpEmail в процессе).
  plugins: [admin()],
});

export type Session = typeof auth.$Infer.Session;

// Получить сессию из заголовков запроса
export async function getSession(headers: Headers) {
  return auth.api.getSession({ headers });
}

// Требовать наличия сессии — иначе null
export async function requireUser(headers: Headers) {
  const session = await getSession(headers);
  if (!session) return null;
  return session;
}

// Требовать роли admin
export async function requireAdmin(headers: Headers) {
  const session = await getSession(headers);
  if (!session) return null;
  const user = session.user as { role?: string } & typeof session.user;
  if (user.role !== "admin") return null;
  return session;
}
