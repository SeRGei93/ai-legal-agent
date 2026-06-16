import "dotenv/config";

import { getBoss, QUEUE_INDEX_DOCUMENT } from "@/lib/queue";
import type { IndexDocumentJobPayload } from "@/lib/queue";
import { indexVersion, type WorkRef } from "@/mastra/pipeline";
import { db } from "@/lib/db";
import { uploads } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { logger } from "@/lib/logger";
import type { Job, WorkOptions } from "pg-boss";

const WORKER_CONCURRENCY = Number(process.env.WORKER_CONCURRENCY ?? 2);

async function processJob(job: Job<IndexDocumentJobPayload>): Promise<void> {
  const payload = job.data;
  const log = logger.child({
    jobId: job.id,
    workId: payload.workId,
    regnum: payload.regnum,
    versionLabel: payload.versionLabel,
    status: payload.status,
    uploadId: payload.uploadId,
  });

  log.info("worker: processing job");

  // Обновляем статус загрузки в начале
  if (payload.uploadId != null) {
    await db
      .update(uploads)
      .set({ status: "indexing", updatedAt: new Date() })
      .where(eq(uploads.id, payload.uploadId));
    log.debug("worker: upload status → indexing");
  }

  try {
    // Закон: существующий по id, либо новый по regnum+метаданным
    const work: WorkRef =
      payload.workId != null
        ? { workId: payload.workId }
        : {
            regnum: payload.regnum ?? "",
            name: payload.name ?? "",
            adoptionDate: payload.adoptionDate,
            docNumber: payload.docNumber,
          };

    const result = await indexVersion({
      work,
      versionLabel: payload.versionLabel,
      status: payload.status,
      inForceFrom: payload.inForceFrom,
      inForceTo: payload.inForceTo,
      supersedesId: payload.supersedesId,
      amendingAct: payload.amendingAct,
      sourceUploadId: payload.uploadId,
      markdown: payload.markdown,
    });

    // Обновляем статус загрузки при успехе
    if (payload.uploadId != null) {
      await db
        .update(uploads)
        .set({
          status: "indexed",
          documentId: result.documentId,
          updatedAt: new Date(),
        })
        .where(eq(uploads.id, payload.uploadId));
      log.info(
        { documentId: result.documentId },
        "worker: upload status → indexed",
      );
    }

    log.info(
      {
        documentId: result.documentId,
        chunksCount: result.chunksCount,
      },
      "worker: job completed",
    );
  } catch (err: unknown) {
    log.error({ err }, "worker: job failed");

    // Обновляем статус загрузки при ошибке
    if (payload.uploadId != null) {
      const errorMessage =
        err instanceof Error ? err.message : String(err);
      await db
        .update(uploads)
        .set({
          status: "failed",
          error: errorMessage,
          updatedAt: new Date(),
        })
        .where(eq(uploads.id, payload.uploadId));
      log.debug("worker: upload status → failed");
    }

    // Пробрасываем ошибку чтобы pg-boss сделал retry
    throw err;
  }
}

async function main() {
  logger.info("worker: starting");

  const boss = await getBoss();

  const workOptions: WorkOptions = {
    localConcurrency: WORKER_CONCURRENCY,
  };

  await boss.work<IndexDocumentJobPayload>(
    QUEUE_INDEX_DOCUMENT,
    workOptions,
    async (jobs: Job<IndexDocumentJobPayload>[]) => {
      // pg-boss v12 передаёт массив jobs в handler
      for (const job of jobs) {
        await processJob(job);
      }
    },
  );

  logger.info(
    { queue: QUEUE_INDEX_DOCUMENT, concurrency: WORKER_CONCURRENCY },
    "worker: listening for jobs",
  );

  // Graceful shutdown
  async function shutdown(signal: string) {
    logger.info({ signal }, "worker: shutting down");
    await boss.stop();
    logger.info("worker: stopped");
    process.exit(0);
  }

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  logger.error({ err }, "worker: fatal error");
  process.exit(1);
});
