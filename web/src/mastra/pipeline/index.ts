/**
 * Пайплайн индексации редакций документов: resolve work → version → chunk →
 * (embed только для current) → store → classify.
 *
 * Модель: один Закон (documents) хранит несколько Редакций (document_versions).
 * Текст и чанки принадлежат редакции; эмбеддинги есть ТОЛЬКО у действующей
 * (current) редакции. Будущие/прошлые редакции индексируются как текст+чанки
 * для FTS и просмотра, но без вектора.
 */

import { db, pool } from "@/lib/db";
import { documents, documentVersions, documentTexts, chunks } from "@/lib/db/schema";
import { and, eq, ne } from "drizzle-orm";
import { embedTexts } from "@/mastra/provider";
import { extractChunks } from "@/mastra/chunker/markdown";
import { logger } from "@/lib/logger";
import { MAX_CHUNK_LENGTH, DEFAULT_CHUNK_SIZE } from "@/mastra/chunker/config";
import { classifyAndSave } from "@/mastra/classify";
import { settingsService } from "@/lib/settings/service";
import { SettingKey } from "@/lib/settings/keys";
import type { VersionStatus } from "@/lib/db/schema";

const EMBED_BATCH_SIZE = 50;

/** Ссылка на Закон (Work): существующий по id или новый по regnum+метаданным. */
export type WorkRef =
  | { workId: number }
  | {
      regnum: string;
      name: string;
      adoptionDate?: string | null;
      docNumber?: string | null;
    };

export interface IndexVersionInput {
  /** Закон, к которому относится редакция */
  work: WorkRef;
  /** Человекочитаемое название редакции ("Редакция от 01.01.2024") */
  versionLabel: string;
  /** Статус новой редакции: current (действует) или upcoming (вступит позже) */
  status: Extract<VersionStatus, "current" | "upcoming">;
  /** Дата вступления в силу (ISO YYYY-MM-DD); обязательна для current */
  inForceFrom?: string | null;
  /** Дата утраты силы (ISO YYYY-MM-DD) или null */
  inForceTo?: string | null;
  /** id предыдущей редакции (цепочка истории) */
  supersedesId?: number | null;
  /** Акт, внёсший изменения */
  amendingAct?: string | null;
  /** Загрузка-источник (провенанс) */
  sourceUploadId?: number | null;
  /** Полный нормализованный markdown редакции */
  markdown: string;
}

export interface IndexVersionResult {
  documentId: number;
  versionId: number;
  chunksCount: number;
  embeddedCount: number;
}

/**
 * Резолвит Закон (Work): возвращает documentId. Для нового закона делает upsert
 * по regnum (идемпотентно), для существующего — берёт workId.
 */
async function resolveWork(work: WorkRef): Promise<number> {
  if ("workId" in work) {
    const [row] = await db
      .select({ id: documents.id })
      .from(documents)
      .where(eq(documents.id, work.workId))
      .limit(1);
    if (!row) throw new Error(`Закон с id ${work.workId} не найден`);
    return row.id;
  }

  const [doc] = await db
    .insert(documents)
    .values({
      regnum: work.regnum,
      name: work.name,
      adoptionDate: work.adoptionDate ?? null,
      docNumber: work.docNumber ?? null,
    })
    .onConflictDoUpdate({
      target: documents.regnum,
      set: {
        name: work.name,
        adoptionDate: work.adoptionDate ?? null,
        docNumber: work.docNumber ?? null,
        updatedAt: new Date(),
      },
    })
    .returning({ id: documents.id });
  return doc.id;
}

/**
 * Снимает «действующесть» с прежней current редакции закона (кроме exceptId):
 * status → past, проставляет in_force_to, обнуляет эмбеддинги её чанков.
 */
async function demoteCurrentVersion(
  documentId: number,
  exceptId: number,
  inForceTo: string | null,
  log: typeof logger,
): Promise<void> {
  const prev = await db
    .select({ id: documentVersions.id, inForceTo: documentVersions.inForceTo })
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.status, "current"),
        ne(documentVersions.id, exceptId),
      ),
    );

  for (const v of prev) {
    await db
      .update(documentVersions)
      .set({
        status: "past",
        inForceTo: v.inForceTo ?? inForceTo,
        updatedAt: new Date(),
      })
      .where(eq(documentVersions.id, v.id));
    await pool.query(
      `UPDATE chunks SET embedding = NULL WHERE version_id = $1`,
      [v.id],
    );
    log.info({ demotedVersionId: v.id }, "indexVersion: previous current demoted");
  }
}

/** Извлекает чанки markdown и вставляет их строки для редакции. */
async function storeVersionChunks(
  versionId: number,
  documentId: number,
  markdown: string,
  name: string,
  chunkSize: number,
) {
  const docChunks = extractChunks(markdown, { documentName: name }, chunkSize);

  // переиндексация идемпотентна — удаляем прежние чанки редакции
  await db.delete(chunks).where(eq(chunks.versionId, versionId));

  if (docChunks.length === 0) return { docChunks, idByIndex: new Map<number, number>() };

  const chunkRows = docChunks.map((c, i) => ({
    versionId,
    documentId,
    chunkIndex: i,
    title: c.title,
    headingPath: c.headingPath,
    articleNumber: c.articleNumber,
    content: c.content,
    charStart: c.charStart,
    charEnd: c.charEnd,
    charCount: c.content.length,
  }));

  const inserted = await db
    .insert(chunks)
    .values(chunkRows)
    .returning({ id: chunks.id, chunkIndex: chunks.chunkIndex });

  const idByIndex = new Map<number, number>();
  for (const r of inserted) idByIndex.set(r.chunkIndex, r.id);
  return { docChunks, idByIndex };
}

/**
 * Генерирует и проставляет эмбеддинги чанкам редакции.
 * docChunks/idByIndex — результат storeVersionChunks (или ре-чанкинга).
 */
async function embedVersionChunks(
  docChunks: ReturnType<typeof extractChunks>,
  idByIndex: Map<number, number>,
  log: typeof logger,
): Promise<number> {
  const candidates = docChunks
    .map((c, i) => ({ chunk: c, index: i }))
    .filter(
      ({ chunk }) =>
        chunk.embedText.trim().length > 0 &&
        chunk.embedText.length <= MAX_CHUNK_LENGTH,
    );

  const skipped = docChunks.length - candidates.length;
  if (skipped > 0) {
    log.warn({ skipped }, "indexVersion: chunks skipped (empty or too large)");
  }

  let embeddedCount = 0;
  for (let i = 0; i < candidates.length; i += EMBED_BATCH_SIZE) {
    const batch = candidates.slice(i, i + EMBED_BATCH_SIZE);
    const vectors = await embedTexts(
      batch.map((b) => b.chunk.embedText),
      "document",
    );

    for (let j = 0; j < batch.length; j++) {
      const chunkId = idByIndex.get(batch[j].index);
      if (chunkId === undefined) continue;
      const vecStr = "[" + (vectors[j] as number[]).join(",") + "]";
      await pool.query(`UPDATE chunks SET embedding = $1::vector WHERE id = $2`, [
        vecStr,
        chunkId,
      ]);
    }
    embeddedCount += batch.length;
  }
  return embeddedCount;
}

/**
 * Индексирует одну редакцию документа: resolve work → версия → текст → чанки →
 * (эмбеддинги только для current) → классификация (для current).
 * Идемпотентно по (documentId, versionLabel): повторный вызов перезаписывает
 * текст и чанки редакции.
 */
export async function indexVersion(
  input: IndexVersionInput,
): Promise<IndexVersionResult> {
  const {
    work,
    versionLabel,
    status,
    inForceFrom,
    inForceTo,
    supersedesId,
    amendingAct,
    sourceUploadId,
    markdown,
  } = input;

  const log = logger.child({ versionLabel, status });
  log.info("indexVersion: start");

  // Строгая валидация дат — на уровне модерации (createUpload/approve). Здесь
  // лишь предупреждаем: действующая редакция без даты вступления в силу
  // допустима для bulk-ингеста корпуса, где дату не всегда удаётся распарсить.
  if (status === "current" && !inForceFrom) {
    log.warn("indexVersion: current без inForceFrom (дата не определена)");
  }

  // 1. Резолв/создание Закона
  const documentId = await resolveWork(work);
  log.info({ documentId }, "indexVersion: work resolved");

  // 2. Если ставим current — снять «действующесть» с прежней редакции
  //    (до вставки/обновления текущей, чтобы не нарушить частичный UNIQUE).
  if (status === "current") {
    await demoteCurrentVersion(documentId, -1, inForceFrom ?? null, log);
  }

  // 3. Upsert редакции по (documentId, versionLabel) — идемпотентность
  const [existing] = await db
    .select({ id: documentVersions.id })
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.versionLabel, versionLabel),
      ),
    )
    .limit(1);

  let versionId: number;
  if (existing) {
    versionId = existing.id;
    await db
      .update(documentVersions)
      .set({
        status,
        inForceFrom: inForceFrom ?? null,
        inForceTo: inForceTo ?? null,
        supersedesId: supersedesId ?? null,
        amendingAct: amendingAct ?? null,
        sourceUploadId: sourceUploadId ?? null,
        updatedAt: new Date(),
      })
      .where(eq(documentVersions.id, versionId));
    log.info({ versionId }, "indexVersion: version updated");
  } else {
    const [created] = await db
      .insert(documentVersions)
      .values({
        documentId,
        versionLabel,
        status,
        inForceFrom: inForceFrom ?? null,
        inForceTo: inForceTo ?? null,
        supersedesId: supersedesId ?? null,
        amendingAct: amendingAct ?? null,
        sourceUploadId: sourceUploadId ?? null,
      })
      .returning({ id: documentVersions.id });
    versionId = created.id;
    log.info({ versionId }, "indexVersion: version created");
  }

  // 4. Полный текст редакции
  await db
    .insert(documentTexts)
    .values({ versionId, fullText: markdown })
    .onConflictDoUpdate({
      target: documentTexts.versionId,
      set: { fullText: markdown, updatedAt: new Date() },
    });

  // 5. Чанки
  const chunkSize =
    Number(await settingsService.get(SettingKey.CHUNK_SIZE)) || DEFAULT_CHUNK_SIZE;
  const name =
    "workId" in work
      ? ((
          await db
            .select({ name: documents.name })
            .from(documents)
            .where(eq(documents.id, documentId))
            .limit(1)
        )[0]?.name ?? "")
      : work.name;

  const { docChunks, idByIndex } = await storeVersionChunks(
    versionId,
    documentId,
    markdown,
    name,
    chunkSize,
  );
  log.info({ count: docChunks.length }, "indexVersion: chunks stored");

  if (docChunks.length === 0) {
    log.warn("indexVersion: no chunks extracted");
    return { documentId, versionId, chunksCount: 0, embeddedCount: 0 };
  }

  // 6. Эмбеддинги — ТОЛЬКО для действующей редакции
  let embeddedCount = 0;
  if (status === "current") {
    embeddedCount = await embedVersionChunks(docChunks, idByIndex, log);
    log.info({ embeddedCount }, "indexVersion: embeddings done");
  } else {
    log.info("indexVersion: embeddings skipped (non-current version)");
  }

  // 7. Классификация по доменам (на уровне Закона) — по тексту current редакции
  if (status === "current") {
    try {
      await classifyAndSave(documentId, versionId);
    } catch (err) {
      log.error({ err }, "indexVersion: ошибка классификации (продолжаем)");
    }
  }

  log.info(
    { documentId, versionId, chunksCount: docChunks.length, embeddedCount },
    "indexVersion: done",
  );

  return { documentId, versionId, chunksCount: docChunks.length, embeddedCount };
}

/**
 * Продвигает редакцию в действующую (current): снимает «действующесть» с прежней
 * current (status→past, обнуление эмбеддингов), делает эту current и генерирует
 * ей эмбеддинги (ре-чанкинг из сохранённого full_text, т.к. embedText не хранится).
 * Используется админ-экшеном «сделать действующей» (активация upcoming-редакции).
 */
export async function promoteVersionToCurrent(versionId: number): Promise<void> {
  const log = logger.child({ versionId, fn: "promoteVersionToCurrent" });

  const [version] = await db
    .select()
    .from(documentVersions)
    .where(eq(documentVersions.id, versionId))
    .limit(1);
  if (!version) throw new Error(`Редакция ${versionId} не найдена`);
  if (version.status === "current") {
    log.info("promoteVersionToCurrent: уже действующая, пропуск");
    return;
  }
  if (!version.inForceFrom) {
    throw new Error(
      "Для перевода в действующую редакции необходима дата вступления в силу",
    );
  }

  // 1. Снять «действующесть» с прежней current
  await demoteCurrentVersion(version.documentId, versionId, version.inForceFrom, log);

  // 2. Сделать эту редакцию действующей
  await db
    .update(documentVersions)
    .set({ status: "current", updatedAt: new Date() })
    .where(eq(documentVersions.id, versionId));
  log.info("promoteVersionToCurrent: версия помечена current");

  // 3. Эмбеддинги: ре-чанкинг из текста редакции (чанки уже в БД с теми же
  //    индексами — обновляем embedding по (version_id, chunk_index)).
  const [textRow] = await db
    .select({ fullText: documentTexts.fullText })
    .from(documentTexts)
    .where(eq(documentTexts.versionId, versionId))
    .limit(1);

  if (textRow?.fullText) {
    const [doc] = await db
      .select({ name: documents.name })
      .from(documents)
      .where(eq(documents.id, version.documentId))
      .limit(1);
    const chunkSize =
      Number(await settingsService.get(SettingKey.CHUNK_SIZE)) ||
      DEFAULT_CHUNK_SIZE;
    const docChunks = extractChunks(
      textRow.fullText,
      { documentName: doc?.name ?? "" },
      chunkSize,
    );

    // сопоставляем chunk_index → chunk.id из БД
    const existingChunks = await db
      .select({ id: chunks.id, chunkIndex: chunks.chunkIndex })
      .from(chunks)
      .where(eq(chunks.versionId, versionId));
    const idByIndex = new Map<number, number>();
    for (const c of existingChunks) idByIndex.set(c.chunkIndex, c.id);

    const embeddedCount = await embedVersionChunks(docChunks, idByIndex, log);
    log.info({ embeddedCount }, "promoteVersionToCurrent: embeddings done");
  } else {
    log.warn("promoteVersionToCurrent: нет текста редакции для эмбеддингов");
  }

  // 4. Переклассификация Закона по новой действующей редакции
  try {
    await classifyAndSave(version.documentId, versionId);
  } catch (err) {
    log.error({ err }, "promoteVersionToCurrent: ошибка классификации (продолжаем)");
  }
}
