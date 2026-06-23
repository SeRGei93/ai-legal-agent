/**
 * Бэкфилл метаданных модерации по корпусу storage/documents.
 *
 * Для каждой папки: берёт document.md (если есть — быстро) либо парсит
 * document.docx, извлекает метаданные через LLM (extractModerationMeta) и
 * пишет рядом moderation.json. Resume: папки с уже существующим moderation.json
 * пропускаются (если не задан --force).
 *
 * Требует поднятую БД и настроенный ключ OpenRouter (модель — classification_model).
 *
 * Опции: --limit N | --offset N | --concurrency N | --force | --dry
 */
import "dotenv/config";
import { readFile, writeFile, readdir, access } from "node:fs/promises";
import { join } from "node:path";
import { pool } from "@/lib/db";
import { parseDocxToMarkdown } from "@/lib/uploads/parse";
import { extractModerationMeta } from "@/lib/uploads/extract-meta";
import { logger } from "@/lib/logger";

const DOCUMENTS_PATH = process.env.DOCUMENTS_PATH ?? "../storage/documents";

interface CliOptions {
  limit?: number;
  offset: number;
  concurrency: number;
  force: boolean;
  dry: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const o: CliOptions = { offset: 0, concurrency: 4, force: false, dry: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--limit") o.limit = Number(argv[++i]);
    else if (a === "--offset") o.offset = Number(argv[++i]);
    else if (a === "--concurrency") o.concurrency = Number(argv[++i]);
    else if (a === "--force") o.force = true;
    else if (a === "--dry") o.dry = true;
  }
  return o;
}

/** regnum — префикс имени папки до '_'. */
function extractRegnum(folder: string): string {
  const idx = folder.indexOf("_");
  return idx > 0 ? folder.slice(0, idx) : folder;
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

/** Пул промисов с ограничением параллельности. */
async function runPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  async function next(): Promise<void> {
    const i = cursor++;
    if (i >= items.length) return;
    await worker(items[i], i);
    return next();
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => next()),
  );
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  const entries = await readdir(DOCUMENTS_PATH, { withFileTypes: true });
  const folders = entries
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const sliced = folders.slice(
    opts.offset,
    opts.limit ? opts.offset + opts.limit : undefined,
  );

  console.log(
    `\n=== extract-meta: ${sliced.length} папок (offset ${opts.offset}${opts.force ? ", force" : ""}${opts.dry ? ", dry" : ""}) ===\n`,
  );

  let done = 0;
  let skipped = 0;
  let failed = 0;
  const startTs = Date.now();

  await runPool(sliced, opts.concurrency, async (folder) => {
    const dir = join(DOCUMENTS_PATH, folder);
    const outPath = join(dir, "moderation.json");
    try {
      if (!opts.force && (await exists(outPath))) {
        skipped++;
        return;
      }

      const mdPath = join(dir, "document.md");
      const markdown = (await exists(mdPath))
        ? await readFile(mdPath, "utf8")
        : await parseDocxToMarkdown(await readFile(join(dir, "document.docx")));

      const regnum = extractRegnum(folder);
      const meta = await extractModerationMeta({ folder, regnum, markdown });
      const out = { regnum, ...meta };

      if (!opts.dry) {
        await writeFile(outPath, JSON.stringify(out, null, 2) + "\n", "utf8");
      }
      done++;
      if (done % 50 === 0) {
        const rate = done / ((Date.now() - startTs) / 1000);
        console.log(
          `[${done}] ${regnum} → ${meta.name.slice(0, 50)} (${rate.toFixed(1)} док/с)`,
        );
      }
    } catch (err) {
      failed++;
      logger.error({ folder, err }, "extract-meta doc failed");
    }
  });

  console.log(
    `\n=== ГОТОВО === записано ${done}, пропущено ${skipped}, ошибок ${failed} за ${((Date.now() - startTs) / 1000).toFixed(0)}с\n`,
  );

  await pool.end();
  process.exit(0);
}

main().catch((err) => {
  logger.error({ err }, "extract-meta-corpus failed");
  process.exit(1);
});
