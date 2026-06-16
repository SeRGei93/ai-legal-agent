/**
 * Серверные функции модерации загруженных документов.
 * При одобрении админ ВРУЧНУЮ назначает редакцию: новый закон или новая
 * редакция существующего закона + статус и даты действия (строгая валидация).
 */

import { db } from "@/lib/db";
import { uploads, documents, documentVersions } from "@/lib/db/schema";
import { eq, desc, asc } from "drizzle-orm";
import { enqueueIndexing } from "@/lib/queue";
import { promoteVersionToCurrent } from "@/mastra/pipeline";
import {
  validateVersionDecision,
  type DateRange,
} from "@/lib/versions/validate";
import { childLogger } from "@/lib/logger";

const log = childLogger({ module: "moderation/queries" });

/** Решение админа при одобрении загрузки. */
export type ApproveDecision =
  | {
      kind: "new_work";
      regnum: string;
      name: string;
      adoptionDate?: string | null;
      docNumber?: string | null;
      versionLabel: string;
      status: "current" | "upcoming";
      inForceFrom?: string | null;
      inForceTo?: string | null;
      amendingAct?: string | null;
    }
  | {
      kind: "new_version";
      workId: number;
      versionLabel: string;
      status: "current" | "upcoming";
      inForceFrom?: string | null;
      inForceTo?: string | null;
      supersedesId?: number | null;
      amendingAct?: string | null;
    };

export class ModerationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "ModerationError";
  }
}

/** Список загрузок с фильтрацией по статусу (если не указан — все) */
export async function listUploadsByStatus(status?: string) {
  if (status) {
    return db
      .select()
      .from(uploads)
      .where(eq(uploads.status, status))
      .orderBy(desc(uploads.createdAt));
  }
  return db.select().from(uploads).orderBy(desc(uploads.createdAt));
}

/** Получить одну загрузку по ID */
export async function getUpload(id: number) {
  const rows = await db
    .select()
    .from(uploads)
    .where(eq(uploads.id, id))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Список законов (Works) для выпадающего списка в модерации (привязка редакции).
 */
export async function listWorks() {
  return db
    .select({
      id: documents.id,
      name: documents.name,
      regnum: documents.regnum,
      docNumber: documents.docNumber,
    })
    .from(documents)
    .orderBy(asc(documents.name));
}

/**
 * Интервалы действия редакций закона для проверки пересечений. Если новая
 * редакция тоже current — исключаем существующую current (её демоутит пайплайн).
 */
async function existingRanges(
  workId: number,
  newStatusIsCurrent: boolean,
): Promise<DateRange[]> {
  const rows = await db
    .select({
      status: documentVersions.status,
      inForceFrom: documentVersions.inForceFrom,
      inForceTo: documentVersions.inForceTo,
    })
    .from(documentVersions)
    .where(eq(documentVersions.documentId, workId));

  return rows
    .filter((r) => !(newStatusIsCurrent && r.status === "current"))
    .map((r) => ({ from: r.inForceFrom, to: r.inForceTo }));
}

/**
 * Одобрить загрузку: провалидировать решение админа, перевести в 'approved' и
 * поставить индексацию редакции в очередь.
 */
export async function approveUpload(
  id: number,
  decision: ApproveDecision,
): Promise<void> {
  const upload = await getUpload(id);
  if (!upload) {
    throw new ModerationError(`Загрузка ${id} не найдена`);
  }
  if (upload.status !== "pending" && upload.status !== "rejected") {
    throw new ModerationError(
      `Загрузка ${id} имеет статус '${upload.status}', одобрение невозможно`,
    );
  }
  if (!upload.markdown) {
    throw new ModerationError(`Загрузка ${id} не содержит markdown-контента`);
  }

  const inForceFrom = decision.inForceFrom ?? null;
  const inForceTo = decision.inForceTo ?? null;
  const versionLabel =
    decision.versionLabel?.trim() ||
    (inForceFrom ? `Редакция от ${inForceFrom}` : "Редакция");

  // Строгая валидация дат/пересечений
  const ranges =
    decision.kind === "new_version"
      ? await existingRanges(decision.workId, decision.status === "current")
      : [];
  try {
    validateVersionDecision(
      { status: decision.status, inForceFrom, inForceTo },
      ranges,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Ошибка валидации редакции";
    log.warn({ uploadId: id, err: msg }, "approveUpload: валидация не пройдена");
    throw new ModerationError(msg);
  }

  if (decision.kind === "new_work") {
    if (!decision.regnum?.trim()) {
      throw new ModerationError("Для нового закона необходим регистрационный номер");
    }
    if (!decision.name?.trim()) {
      throw new ModerationError("Для нового закона необходимо название");
    }
  }

  // Перевод загрузки в approved
  await db
    .update(uploads)
    .set({ status: "approved", rejectReason: null, updatedAt: new Date() })
    .where(eq(uploads.id, id));

  // Постановка индексации в очередь
  const base = {
    uploadId: id,
    versionLabel,
    status: decision.status,
    inForceFrom,
    inForceTo,
    amendingAct: decision.amendingAct ?? null,
    markdown: upload.markdown,
  };

  if (decision.kind === "new_work") {
    await enqueueIndexing({
      ...base,
      regnum: decision.regnum.trim(),
      name: decision.name.trim(),
      adoptionDate: decision.adoptionDate ?? null,
      docNumber: decision.docNumber ?? null,
    });
  } else {
    await enqueueIndexing({
      ...base,
      workId: decision.workId,
      supersedesId: decision.supersedesId ?? null,
    });
  }

  log.info(
    {
      uploadId: id,
      kind: decision.kind,
      status: decision.status,
      inForceFrom,
      versionLabel,
    },
    "approveUpload: поставлено в очередь индексации",
  );
}

/** Отклонить загрузку с причиной */
export async function rejectUpload(id: number, reason: string): Promise<void> {
  const upload = await getUpload(id);
  if (!upload) {
    throw new ModerationError(`Загрузка ${id} не найдена`);
  }
  if (upload.status === "indexed") {
    throw new ModerationError(
      `Загрузка ${id} уже проиндексирована, отклонение невозможно`,
    );
  }

  await db
    .update(uploads)
    .set({
      status: "rejected",
      rejectReason: reason.trim() || "Без указания причины",
      updatedAt: new Date(),
    })
    .where(eq(uploads.id, id));
}

/**
 * Сделать редакцию действующей (активация будущей редакции вручную).
 * Демоутит прежнюю current и эмбеддит новую (см. promoteVersionToCurrent).
 */
export async function promoteVersion(versionId: number): Promise<void> {
  const [v] = await db
    .select({ id: documentVersions.id })
    .from(documentVersions)
    .where(eq(documentVersions.id, versionId))
    .limit(1);
  if (!v) throw new ModerationError(`Редакция ${versionId} не найдена`);

  log.info({ versionId }, "promoteVersion: старт");
  await promoteVersionToCurrent(versionId);
  log.info({ versionId }, "promoteVersion: готово");
}
