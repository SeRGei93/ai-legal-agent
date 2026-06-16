/**
 * pg-boss очередь для индексации документов.
 * Синглтон — getBoss() гарантирует один экземпляр на процесс.
 */

import { PgBoss } from "pg-boss";
import { logger } from "@/lib/logger";

/** Имя очереди индексации */
export const QUEUE_INDEX_DOCUMENT = "index-document";

export interface IndexDocumentJobPayload {
  /** ID загрузки (для обновления статуса uploads) */
  uploadId?: number;

  // --- Закон (Work): либо существующий по id, либо новый по regnum+метаданным ---
  /** id существующего закона (если редакция привязывается к нему) */
  workId?: number;
  /** Регистрационный номер нового закона */
  regnum?: string;
  /** Название нового закона (из шапки docx) */
  name?: string;
  /** Дата принятия из шапки docx (опционально, для нового закона) */
  adoptionDate?: string | null;
  /** Официальный номер документа из шапки (опционально, для нового закона) */
  docNumber?: string | null;

  // --- Редакция (Version) ---
  /** Название редакции ("Редакция от 01.01.2024") */
  versionLabel: string;
  /** Статус редакции: current (действует) или upcoming (вступит позже) */
  status: "current" | "upcoming";
  /** Дата вступления редакции в силу (ISO), обязательна для current */
  inForceFrom?: string | null;
  /** Дата утраты силы редакции (ISO) или null */
  inForceTo?: string | null;
  /** id предыдущей редакции (цепочка истории) */
  supersedesId?: number | null;
  /** Акт, внёсший изменения */
  amendingAct?: string | null;

  /** Полный нормализованный markdown редакции */
  markdown: string;
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}

let bossInstance: PgBoss | null = null;
let startPromise: Promise<PgBoss> | null = null;

/**
 * Возвращает запущенный экземпляр PgBoss.
 * Запускает один раз, последующие вызовы возвращают тот же экземпляр.
 */
export async function getBoss(): Promise<PgBoss> {
  if (bossInstance) return bossInstance;

  if (startPromise) return startPromise;

  startPromise = (async () => {
    const boss = new PgBoss({
      connectionString,
      // Мониторинг каждые 10 секунд
      monitorIntervalSeconds: 10,
    });

    boss.on("error", (err: Error) => {
      logger.error({ err }, "pg-boss error");
    });

    await boss.start();
    // Очередь нужно создать до work()/send() (pg-boss v10+). Идемпотентно.
    await boss.createQueue(QUEUE_INDEX_DOCUMENT);
    bossInstance = boss;
    logger.info("pg-boss started");
    return boss;
  })();

  return startPromise;
}

/**
 * Ставит задачу индексации документа в очередь.
 * Возвращает ID задачи.
 */
export async function enqueueIndexing(
  payload: IndexDocumentJobPayload,
): Promise<string> {
  const boss = await getBoss();

  const jobId = await boss.send(QUEUE_INDEX_DOCUMENT, payload, {
    retryLimit: 3,
    retryBackoff: true,
    retryDelay: 10, // начальная задержка 10 секунд, экспоненциально растёт
  });

  if (!jobId) {
    throw new Error(
      `Failed to enqueue indexing job for ${payload.regnum ?? `workId=${payload.workId}`} (${payload.versionLabel})`,
    );
  }

  logger.info(
    {
      jobId,
      workId: payload.workId,
      regnum: payload.regnum,
      versionLabel: payload.versionLabel,
      status: payload.status,
      uploadId: payload.uploadId,
    },
    "indexing job enqueued",
  );

  return jobId;
}
