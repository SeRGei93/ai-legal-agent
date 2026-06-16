import pino from "pino";

const isProd = process.env.NODE_ENV === "production";

/**
 * Структурированный логгер (pino).
 * Уровень управляется через LOG_LEVEL; в dev — debug + pino-pretty, в prod — info, JSON.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (isProd ? "info" : "debug"),
  ...(isProd
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true, translateTime: "SYS:HH:MM:ss" },
        },
      }),
});

/** Дочерний логгер с привязкой к модулю/компоненту. */
export function childLogger(bindings: Record<string, unknown>) {
  return logger.child(bindings);
}
