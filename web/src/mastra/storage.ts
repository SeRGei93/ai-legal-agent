import { PostgresStore } from "@mastra/pg";

/**
 * Хранилище Mastra (память чатов: треды и сообщения) поверх той же
 * PostgreSQL (legal_agent_v2). Таблицы Mastra создаёт сама при инициализации.
 */
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}

const globalForStore = globalThis as unknown as {
  __mastraStore?: PostgresStore;
};

export const storage =
  globalForStore.__mastraStore ??
  new PostgresStore({ id: "legal_agent_v2", connectionString });

if (process.env.NODE_ENV !== "production") {
  globalForStore.__mastraStore = storage;
}
