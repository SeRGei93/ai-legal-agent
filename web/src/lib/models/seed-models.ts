import "dotenv/config";
import { db, pool } from "@/lib/db";
import { logger } from "@/lib/logger";
import { models } from "@/lib/db/schema";

/**
 * Дефолтные разрешённые модели. Пока — только deepseek-v4-flash:nitro;
 * остальные админ добавляет в /admin/models.
 */
const DEFAULT_MODELS: Array<{ modelId: string; label: string }> = [
  { modelId: "deepseek/deepseek-v4-flash:nitro", label: "DeepSeek V4 Flash (nitro)" },
];

/** Идемпотентно вставляет дефолтные модели в справочник. */
export async function seedModels(): Promise<number> {
  const result = await db
    .insert(models)
    .values(
      DEFAULT_MODELS.map((m) => ({ modelId: m.modelId, label: m.label })),
    )
    .onConflictDoNothing({ target: models.modelId })
    .returning({ id: models.id });

  logger.info(
    { inserted: result.length, total: DEFAULT_MODELS.length },
    "справочник моделей засеян",
  );
  return result.length;
}

// Запуск напрямую: tsx src/lib/models/seed-models.ts
const isMain =
  process.argv[1]?.includes("seed-models.ts") ||
  process.argv[1]?.includes("seed-models.js");

if (isMain) {
  seedModels()
    .then(async (count) => {
      logger.info({ count }, "seed-models завершён");
      await pool.end();
      process.exit(0);
    })
    .catch((err) => {
      logger.error({ err }, "seed-models упал");
      process.exit(1);
    });
}
