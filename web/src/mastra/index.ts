import { Mastra } from "@mastra/core";
import { PinoLogger } from "@mastra/loggers";
import { storage } from "./storage";
import { legalAgent } from "./agent";

type LogLevel = "debug" | "info" | "warn" | "error";

/**
 * Инстанс Mastra.
 *
 * storage — PostgresStore (память чатов). Агент и tools регистрируются в Task 7
 * (легальный агент с динамической моделью/инструкциями из настроек).
 */
const globalForMastra = globalThis as unknown as { __mastra?: Mastra };

export const mastra =
  globalForMastra.__mastra ??
  new Mastra({
    storage,
    agents: { legalAgent },
    logger: new PinoLogger({
      name: "mastra",
      level: (process.env.LOG_LEVEL as LogLevel) ?? "info",
    }),
  });

if (process.env.NODE_ENV !== "production") {
  globalForMastra.__mastra = mastra;
}
