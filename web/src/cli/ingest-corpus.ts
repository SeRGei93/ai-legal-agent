/**
 * Bulk-инжест docx-корпуса storage/documents.
 *
 * Каждая папка: document.docx. Метаданные (название, дата, номер) извлекаются
 * из шапки самого docx — metadata.json больше не используется.
 * Пайплайн: docx → markdown (mammoth+cleanup) → чанкер → (embed → store → classify).
 *
 * Режимы:
 *   (по умолчанию) --sample N — сухой прогон: чанкинг N документов БЕЗ эмбеддингов,
 *                               оценка числа чанков и токенов. Ничего не пишет.
 *   --full                    — реальная индексация (embed+store+classify).
 *                               Resume: пропускает уже проиндексированные regnum.
 *
 * Опции: --sample N | --limit N | --offset N | --concurrency N | --price <usd_per_1M>
 */
import "dotenv/config";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { db, pool } from "@/lib/db";
import { documents } from "@/lib/db/schema";
import { extractChunks } from "@/mastra/chunker/markdown";
import { estimateTokens } from "@/mastra/chunker/tokens";
import { parseDocxToMarkdown, extractDocMeta } from "@/lib/uploads/parse";
import { indexVersion } from "@/mastra/pipeline";
import { parseRuDate } from "@/lib/versions/dates";
import { logger } from "@/lib/logger";

const DOCUMENTS_PATH = process.env.DOCUMENTS_PATH ?? "../storage/documents";

interface CorpusDoc {
  folder: string;
  regnum: string;
  docxPath: string;
}

interface CliOptions {
  full: boolean;
  sample: number;
  limit?: number;
  offset: number;
  concurrency: number;
  pricePer1M?: number;
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = { full: false, sample: 100, offset: 0, concurrency: 4 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--full") opts.full = true;
    else if (a === "--sample") opts.sample = Number(argv[++i]);
    else if (a === "--limit") opts.limit = Number(argv[++i]);
    else if (a === "--offset") opts.offset = Number(argv[++i]);
    else if (a === "--concurrency") opts.concurrency = Number(argv[++i]);
    else if (a === "--price") opts.pricePer1M = Number(argv[++i]);
  }
  return opts;
}

/** regnum — префикс имени папки до '_'. */
function extractRegnum(folder: string): string {
  const idx = folder.indexOf("_");
  return idx > 0 ? folder.slice(0, idx) : folder;
}

/** Простой пул промисов с ограничением параллельности. */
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

// ---------------------------------------------------------------------------
// Sample (dry-run): оценка числа чанков и токенов
// ---------------------------------------------------------------------------
async function runSample(docs: CorpusDoc[], opts: CliOptions) {
  console.log(`\n=== SAMPLE (dry-run): ${docs.length} документов ===\n`);

  let totalTokens = 0;
  let totalChunks = 0;
  const rows: string[] = [];

  for (const doc of docs) {
    try {
      const markdown = await parseDocxToMarkdown(await readFile(doc.docxPath));
      const meta = extractDocMeta(doc.folder, markdown);
      const chunks = extractChunks(markdown, { documentName: meta.title });
      const docTokens = chunks.reduce(
        (s, c) => s + estimateTokens(c.embedText),
        0,
      );
      totalTokens += docTokens;
      totalChunks += chunks.length;
      rows.push(
        `${doc.regnum.padEnd(14)} чанков=${String(chunks.length).padStart(4)} | ${meta.title.slice(0, 50)}`,
      );
    } catch (err) {
      rows.push(`${doc.regnum.padEnd(14)} ОШИБКА: ${(err as Error).message}`);
    }
  }

  console.log(rows.join("\n"));

  const corpusTotal = 91618;
  const avgTokens = totalTokens / docs.length;
  const estTotalTokens = Math.round(avgTokens * corpusTotal);

  console.log(`\n=== ИТОГ САМПЛА ===`);
  console.log(`Документов: ${docs.length}`);
  console.log(`Чанков: ${totalChunks} (avg ${(totalChunks / docs.length).toFixed(1)}/док)`);
  console.log(`Токенов эмбеддингов (сэмпл): ${totalTokens.toLocaleString()}`);
  console.log(
    `Экстраполяция на корпус (~${corpusTotal.toLocaleString()} док): ~${estTotalTokens.toLocaleString()} токенов`,
  );
  if (opts.pricePer1M) {
    const cost = (estTotalTokens / 1_000_000) * opts.pricePer1M;
    console.log(`Оценка стоимости при $${opts.pricePer1M}/1M: ~$${cost.toFixed(2)}`);
  }
  console.log(`\nДля реальной индексации запустите с флагом --full\n`);
}

// ---------------------------------------------------------------------------
// Full: реальная индексация
// ---------------------------------------------------------------------------
async function runFull(docs: CorpusDoc[], opts: CliOptions) {
  console.log(`\n=== FULL ingest: ${docs.length} документов ===\n`);

  const existing = new Set(
    (await db.select({ regnum: documents.regnum }).from(documents)).map(
      (r) => r.regnum,
    ),
  );
  const todo = docs.filter((d) => !existing.has(d.regnum));
  console.log(
    `Уже в БД: ${existing.size}. К обработке: ${todo.length} (пропущено ${docs.length - todo.length})\n`,
  );

  let done = 0;
  let failed = 0;
  const startTs = Date.now();

  await runPool(todo, opts.concurrency, async (doc) => {
    try {
      const markdown = await parseDocxToMarkdown(await readFile(doc.docxPath));
      const meta = extractDocMeta(doc.folder, markdown);
      // Каждый документ корпуса = новый Закон + одна действующая редакция.
      // Дата вступления в силу = распарсенная дата принятия (если получилось).
      const res = await indexVersion({
        work: {
          regnum: doc.regnum,
          name: meta.title,
          adoptionDate: meta.adoptionDate,
          docNumber: meta.docNumber,
        },
        versionLabel: "Действующая редакция",
        status: "current",
        inForceFrom: parseRuDate(meta.adoptionDate),
        markdown,
      });
      done++;
      if (done % 25 === 0 || done === todo.length) {
        const rate = done / ((Date.now() - startTs) / 1000);
        console.log(
          `[${done}/${todo.length}] ${doc.regnum} → ${res.chunksCount} чанков (${rate.toFixed(1)} док/с)`,
        );
      }
    } catch (err) {
      failed++;
      logger.error({ regnum: doc.regnum, err }, "ingest doc failed");
    }
  });

  console.log(
    `\n=== ГОТОВО === обработано ${done}, ошибок ${failed} за ${((Date.now() - startTs) / 1000).toFixed(0)}с\n`,
  );
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  // Поддерживаем две раскладки DOCUMENTS_PATH:
  //  - папки с document.docx (корпус storage/documents)
  //  - плоские .docx прямо в каталоге (напр. storage/short_docs)
  const entries = await readdir(DOCUMENTS_PATH, { withFileTypes: true });
  const layoutItems = [
    ...entries
      .filter((e) => e.isDirectory())
      .map((e) => ({
        folder: e.name,
        docxPath: join(DOCUMENTS_PATH, e.name, "document.docx"),
      })),
    ...entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".docx"))
      .map((e) => ({
        folder: e.name.replace(/\.docx$/i, ""),
        docxPath: join(DOCUMENTS_PATH, e.name),
      })),
  ].sort((a, b) => a.folder.localeCompare(b.folder));

  const sliced = opts.full
    ? layoutItems.slice(opts.offset, opts.limit ? opts.offset + opts.limit : undefined)
    : layoutItems.slice(opts.offset, opts.offset + opts.sample);

  const docs: CorpusDoc[] = sliced.map((it) => ({
    folder: it.folder,
    regnum: extractRegnum(it.folder),
    docxPath: it.docxPath,
  }));

  if (opts.full) await runFull(docs, opts);
  else await runSample(docs, opts);

  await pool.end();
  process.exit(0);
}

main().catch((err) => {
  logger.error({ err }, "ingest-corpus failed");
  process.exit(1);
});
