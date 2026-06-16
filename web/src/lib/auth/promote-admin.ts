#!/usr/bin/env tsx
import "dotenv/config";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { user } from "@/lib/db/auth-schema";

const email = process.argv[2];

if (!email) {
  console.error("Использование: tsx src/lib/auth/promote-admin.ts <email>");
  process.exit(1);
}

const result = await db
  .update(user)
  .set({ role: "admin" })
  .where(eq(user.email, email))
  .returning({ id: user.id, email: user.email, role: user.role });

if (result.length === 0) {
  console.error(`Пользователь с email ${email} не найден`);
  process.exit(1);
}

console.log(`Пользователь ${result[0].email} (${result[0].id}) получил роль admin`);
