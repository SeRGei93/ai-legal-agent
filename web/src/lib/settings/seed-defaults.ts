import "dotenv/config";
import { db, pool } from "@/lib/db";
import { logger } from "@/lib/logger";
import { settings } from "@/lib/db/schema";
import { SETTING_META, type SettingKeyValue } from "./keys";

/**
 * Идемпотентно вставляет дефолтные (незашифрованные, непустые) настройки:
 * модели (chat, embedding, classification), chunk_size и промпты
 * (system, classify, title — реальные тексты из mastra/prompts).
 * Пропускает: openrouter_api_key (encrypted).
 */
export async function seedDefaultSettings(): Promise<number> {
  const toInsert: Array<{ key: string; value: string; isEncrypted: boolean }> = [];

  const entries = Object.entries(SETTING_META) as Array<[SettingKeyValue, { encrypted: boolean; default: string }]>;
  for (const [key, meta] of entries) {
    if (!meta.encrypted && meta.default !== "") {
      toInsert.push({ key, value: meta.default, isEncrypted: false });
    }
  }

  if (toInsert.length === 0) {
    logger.info("нет дефолтных настроек для вставки");
    return 0;
  }

  const result = await db
    .insert(settings)
    .values(toInsert)
    .onConflictDoNothing({ target: settings.key })
    .returning({ key: settings.key });

  logger.info(
    { inserted: result.length, total: toInsert.length },
    "дефолтные настройки вставлены",
  );
  return result.length;
}

// Запуск напрямую: tsx src/lib/settings/seed-defaults.ts
const isMain =
  process.argv[1]?.includes("seed-defaults.ts") ||
  process.argv[1]?.includes("seed-defaults.js");

if (isMain) {
  seedDefaultSettings()
    .then(async (count) => {
      logger.info({ count }, "seed-defaults завершён");
      await pool.end();
      process.exit(0);
    })
    .catch((err) => {
      logger.error({ err }, "seed-defaults упал");
      process.exit(1);
    });
}
