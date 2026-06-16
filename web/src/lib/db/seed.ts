import "dotenv/config";
import { db, pool } from "./index";
import { domains } from "./schema";
import { logger } from "@/lib/logger";

/**
 * Seed справочника доменов права (20 слагов).
 * Список должен совпадать со слагами в промпте классификации и поиска —
 * портирован из старой миграции 00025_seed_domains.sql.
 */
export const DOMAIN_SEED: Array<{
  slug: string;
  name: string;
  description: string;
}> = [
  { slug: "constitutional", name: "Конституционное право", description: "Конституция, госустройство, права человека, избирательное право" },
  { slug: "labor", name: "Трудовое право", description: "Трудовой кодекс, охрана труда, зарплата, отпуска, увольнение" },
  { slug: "civil", name: "Гражданское право", description: "ГК, договоры, собственность, обязательства, наследование" },
  { slug: "family", name: "Семейное право", description: "Брак, развод, алименты, усыновление, опека, семейный капитал" },
  { slug: "criminal", name: "Уголовное право", description: "УК, преступления, наказания" },
  { slug: "administrative", name: "Административное право", description: "КоАП, правонарушения, штрафы" },
  { slug: "tax", name: "Налоговое право", description: "НК общая + особенная, налогообложение" },
  { slug: "housing", name: "Жилищное право", description: "ЖК, аренда, коммуналка, выселение" },
  { slug: "land", name: "Земельное право", description: "Кодекс о земле, участки, кадастр" },
  { slug: "pension", name: "Пенсионное и социальное обеспечение", description: "Пенсии, стаж, пособия, соцзащита" },
  { slug: "healthcare", name: "Здравоохранение", description: "Медицина, больничные, инвалидность" },
  { slug: "education", name: "Образование", description: "Кодекс об образовании, школы, вузы" },
  { slug: "banking", name: "Банковское право", description: "Банковский кодекс, кредиты, вклады" },
  { slug: "business", name: "Предпринимательское право", description: "ИП, юрлица, лицензирование, банкротство" },
  { slug: "procedural", name: "Процессуальное право", description: "ГПК, ХПК, УПК, судопроизводство, исполнение" },
  { slug: "environmental", name: "Экологическое право", description: "Водный, Лесной кодекс, недра, экология" },
  { slug: "transport", name: "Транспортное право", description: "Воздушный, морской, водный транспорт" },
  { slug: "budget", name: "Бюджетное право", description: "Бюджетный кодекс, госфинансы" },
  { slug: "construction", name: "Строительство и архитектура", description: "Градостроительство, строительная деятельность" },
  { slug: "culture", name: "Культура", description: "Кодекс о культуре" },
];

export async function seedDomains() {
  const result = await db
    .insert(domains)
    .values(DOMAIN_SEED)
    .onConflictDoNothing({ target: domains.slug })
    .returning({ slug: domains.slug });
  logger.info({ inserted: result.length, total: DOMAIN_SEED.length }, "domains seeded");
  return result.length;
}

async function main() {
  logger.info("seeding database…");
  await seedDomains();
  await pool.end();
  logger.info("seed done");
}

// Запуск напрямую: tsx src/lib/db/seed.ts
const isMain =
  process.argv[1]?.endsWith("seed.ts") || process.argv[1]?.endsWith("seed.js");
if (isMain) {
  main().catch((err) => {
    logger.error({ err }, "seed failed");
    process.exit(1);
  });
}
