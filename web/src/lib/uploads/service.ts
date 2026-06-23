import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { eq, desc, and, notInArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { uploads, documents, type Upload } from "@/lib/db/schema";
import { childLogger } from "@/lib/logger";
import { convertDocToDocx, parseDocxToMarkdown } from "./parse";
import { extractModerationMeta } from "./extract-meta";

const log = childLogger({ module: "uploads/service" });

const UPLOADS_PATH = process.env.UPLOADS_PATH ?? "../storage/uploads";

const ALLOWED_EXTENSIONS = new Set([".docx", ".doc"]);

const STATUS_RU: Record<string, string> = {
  pending: "на модерации",
  approved: "одобрен",
  indexing: "индексируется",
  indexed: "проиндексирован",
  failed: "ошибка индексации",
};

/**
 * Ищет уже существующую активную загрузку с ПОБАЙТНО тем же файлом (contentHash).
 * Только это считается настоящим дублем — тот же docNumber может быть новой
 * редакцией закона и дублем НЕ является.
 */
async function findContentDuplicate(
  contentHash: string,
): Promise<{ title: string | null; status: string } | null> {
  const byHash = await db
    .select({ title: uploads.title, status: uploads.status })
    .from(uploads)
    .where(
      and(
        eq(uploads.contentHash, contentHash),
        notInArray(uploads.status, ["rejected", "failed"]),
      ),
    )
    .limit(1);
  return byHash[0] ?? null;
}

/**
 * Находит существующий Закон (Work) по официальному номеру (docNumber).
 * Это НЕ повод отклонить загрузку — подсказка админу, что загрузка может быть
 * новой редакцией этого закона.
 */
async function findWorkByDocNumber(
  docNumber: string | null,
): Promise<{ id: number; name: string } | null> {
  if (!docNumber) return null;
  const [work] = await db
    .select({ id: documents.id, name: documents.name })
    .from(documents)
    .where(eq(documents.docNumber, docNumber))
    .limit(1);
  return work ?? null;
}

export class ValidationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

interface FileInput {
  name: string;
  type: string;
  size: number;
  buffer: Buffer;
}

interface CreateUploadParams {
  userId: string;
  file: FileInput;
}

/**
 * Создаёт запись об uploaded документе:
 * - проверяет расширение/mime
 * - сохраняет файл на диск
 * - конвертирует и парсит в markdown
 * - записывает в таблицу uploads со статусом 'pending'
 */
export async function createUpload({
  userId,
  file,
}: CreateUploadParams): Promise<Upload> {
  const ext = path.extname(file.name).toLowerCase();

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new ValidationError(
      "Разрешены только файлы форматов .doc и .docx",
    );
  }

  // Дедуп ТОЧНЫХ повторов по содержимому (побайтно) — до записи на диск.
  // Тот же docNumber дублем НЕ считается: это может быть новая редакция.
  const contentHash = createHash("sha256").update(file.buffer).digest("hex");
  const dupByHash = await findContentDuplicate(contentHash);
  if (dupByHash) {
    log.warn({ contentHash }, "upload rejected: точный дубль файла");
    throw new ValidationError(
      `Этот файл уже загружен: «${dupByHash.title ?? "без названия"}» (${STATUS_RU[dupByHash.status] ?? dupByHash.status}).`,
    );
  }

  // UUID для изоляции файлов
  const uploadId = randomUUID();
  const uploadDir = path.join(UPLOADS_PATH, uploadId);
  const storedFilePath = path.join(uploadDir, file.name);

  // Создаём директорию
  await fs.mkdir(uploadDir, { recursive: true });

  // Сохраняем оригинал
  await fs.writeFile(storedFilePath, file.buffer);
  log.info({ uploadId, filename: file.name, size: file.size }, "file saved");

  let markdown: string;

  try {
    if (ext === ".doc") {
      // .doc → конвертируем в .docx через LibreOffice
      const docxPath = await convertDocToDocx(storedFilePath);
      const docxBuffer = await fs.readFile(docxPath);
      markdown = await parseDocxToMarkdown(docxBuffer);
      // Убираем временный .docx
      await fs.unlink(docxPath).catch(() => undefined);
    } else {
      // .docx → парсим напрямую
      markdown = await parseDocxToMarkdown(file.buffer);
    }
  } catch (err) {
    log.error({ err, uploadId }, "parse failed");
    // Удаляем сохранённые файлы при ошибке парсинга
    await fs.rm(uploadDir, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }

  // LLM-извлечение метаданных из шапки для предзаполнения формы одобрения.
  // Никогда не бросает: при сбое LLM возвращает детерминированный результат.
  const suggested = await extractModerationMeta({
    folder: file.name,
    regnum: "",
    markdown,
  });

  // Детект существующего Закона по официальному номеру — НЕ дубль, а подсказка
  // админу: загрузка может быть новой редакцией этого закона.
  const matchedWork = await findWorkByDocNumber(suggested.docNumber);
  if (matchedWork) {
    log.debug(
      { docNumber: suggested.docNumber, matchedWorkId: matchedWork.id },
      "upload: найден закон-кандидат по docNumber",
    );
  }

  // INSERT в БД
  const [record] = await db
    .insert(uploads)
    .values({
      userId,
      originalFilename: file.name,
      storedPath: storedFilePath,
      mimeType: file.type || null,
      sizeBytes: file.size,
      title: suggested.name,
      markdown,
      contentHash,
      docNumber: suggested.docNumber,
      matchedWorkId: matchedWork?.id ?? null,
      suggestedMeta: suggested,
      status: "pending",
    })
    .returning();

  if (!record) {
    throw new Error("Не удалось создать запись в БД");
  }

  log.info(
    {
      uploadId: record.id,
      userId,
      title: suggested.name,
      matchedWorkId: matchedWork?.id ?? null,
    },
    "upload created",
  );
  return record;
}

/**
 * Возвращает все загрузки пользователя, отсортированные по дате (новые первые).
 */
export async function listUserUploads(userId: string): Promise<Upload[]> {
  return db
    .select()
    .from(uploads)
    .where(eq(uploads.userId, userId))
    .orderBy(desc(uploads.createdAt));
}
