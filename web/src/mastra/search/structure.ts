import { eq, and, asc, desc } from "drizzle-orm";
import { db } from "@/lib/db";
import { documents, documentVersions, documentTexts, chunks } from "@/lib/db/schema";
import type { VersionStatus } from "@/lib/db/schema";

/** Резолвит редакцию документа: явную по versionId или действующую по умолчанию. */
async function resolveVersion(
  documentId: number,
  versionId?: number,
): Promise<{
  id: number;
  versionLabel: string;
  status: VersionStatus;
  isDefaultCurrent: boolean;
} | null> {
  if (versionId != null) {
    const [v] = await db
      .select({
        id: documentVersions.id,
        versionLabel: documentVersions.versionLabel,
        status: documentVersions.status,
      })
      .from(documentVersions)
      .where(
        and(
          eq(documentVersions.id, versionId),
          eq(documentVersions.documentId, documentId),
        ),
      )
      .limit(1);
    if (!v) return null;
    return {
      id: v.id,
      versionLabel: v.versionLabel,
      status: v.status as VersionStatus,
      isDefaultCurrent: v.status === "current",
    };
  }

  // По умолчанию — действующая редакция
  const [current] = await db
    .select({
      id: documentVersions.id,
      versionLabel: documentVersions.versionLabel,
      status: documentVersions.status,
    })
    .from(documentVersions)
    .where(
      and(
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.status, "current"),
      ),
    )
    .limit(1);
  if (current) {
    return {
      id: current.id,
      versionLabel: current.versionLabel,
      status: "current",
      isDefaultCurrent: true,
    };
  }

  // Нет действующей — берём самую свежую (например, только upcoming)
  const [latest] = await db
    .select({
      id: documentVersions.id,
      versionLabel: documentVersions.versionLabel,
      status: documentVersions.status,
    })
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId))
    .orderBy(desc(documentVersions.createdAt))
    .limit(1);
  if (!latest) return null;
  return {
    id: latest.id,
    versionLabel: latest.versionLabel,
    status: latest.status as VersionStatus,
    isDefaultCurrent: false,
  };
}

/** Ссылка-якорь на просмотрщик с учётом редакции (?v добавляем для не-current). */
function chunkUrl(
  documentId: number,
  chunkIndex: number,
  versionId: number,
  isDefaultCurrent: boolean,
): string {
  return isDefaultCurrent
    ? `/documents/${documentId}#c${chunkIndex}`
    : `/documents/${documentId}?v=${versionId}#c${chunkIndex}`;
}

export interface StructureItem {
  chunkIndex: number;
  articleNumber: string | null;
  title: string;
  headingPath: string | null;
  url: string;
}

export interface DocumentStructure {
  found: boolean;
  documentId?: number;
  name?: string;
  versionId?: number;
  versionLabel?: string;
  status?: VersionStatus;
  items?: StructureItem[];
  message?: string;
}

/**
 * Оглавление документа по числовому id: чанки с заголовками (статьи/главы) и
 * ссылками-якорями. По умолчанию — действующая редакция; versionId — конкретная.
 * Для tool document_structure.
 */
export async function getDocumentStructure(
  documentId: number,
  versionId?: number,
): Promise<DocumentStructure> {
  const [doc] = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);

  if (!doc) {
    return { found: false, message: `Документ с id ${documentId} не найден` };
  }

  const version = await resolveVersion(documentId, versionId);
  if (!version) {
    return {
      found: false,
      message: `У документа ${documentId} нет доступных редакций`,
    };
  }

  const rows = await db
    .select({
      chunkIndex: chunks.chunkIndex,
      articleNumber: chunks.articleNumber,
      title: chunks.title,
      headingPath: chunks.headingPath,
    })
    .from(chunks)
    .where(eq(chunks.versionId, version.id))
    .orderBy(asc(chunks.chunkIndex));

  const items: StructureItem[] = rows
    .filter((r) => r.title)
    .map((r) => ({
      chunkIndex: r.chunkIndex,
      articleNumber: r.articleNumber,
      title: r.title!,
      headingPath: r.headingPath,
      url: chunkUrl(doc.id, r.chunkIndex, version.id, version.isDefaultCurrent),
    }));

  return {
    found: true,
    documentId: doc.id,
    name: doc.name,
    versionId: version.id,
    versionLabel: version.versionLabel,
    status: version.status,
    items,
  };
}

export interface DocumentTextResult {
  found: boolean;
  documentId?: number;
  name?: string;
  versionId?: number;
  versionLabel?: string;
  status?: VersionStatus;
  fullText?: string;
  message?: string;
}

/**
 * Полный текст документа по числовому id. По умолчанию — действующая редакция;
 * versionId — конкретная редакция. Для tool get_document_text.
 */
export async function getDocumentText(
  documentId: number,
  versionId?: number,
): Promise<DocumentTextResult> {
  const [doc] = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);

  if (!doc) {
    return { found: false, message: `Документ с id ${documentId} не найден` };
  }

  const version = await resolveVersion(documentId, versionId);
  if (!version) {
    return {
      found: false,
      message: `У документа ${documentId} нет доступных редакций`,
    };
  }

  const [textRow] = await db
    .select({ fullText: documentTexts.fullText })
    .from(documentTexts)
    .where(eq(documentTexts.versionId, version.id))
    .limit(1);

  return {
    found: true,
    documentId: doc.id,
    name: doc.name,
    versionId: version.id,
    versionLabel: version.versionLabel,
    status: version.status,
    fullText: textRow?.fullText ?? "",
  };
}

export interface VersionHistoryItem {
  versionId: number;
  versionLabel: string;
  status: VersionStatus;
  inForceFrom: string | null;
  inForceTo: string | null;
  url: string;
}

export interface VersionHistoryResult {
  found: boolean;
  documentId?: number;
  name?: string;
  repealed?: boolean;
  versions?: VersionHistoryItem[];
  message?: string;
}

/**
 * История редакций закона: все редакции со статусами, датами и ссылками.
 * Для tool get_version_history (доступ агента к будущим/прошлым редакциям).
 */
export async function getVersionHistory(
  documentId: number,
): Promise<VersionHistoryResult> {
  const [doc] = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);

  if (!doc) {
    return { found: false, message: `Документ с id ${documentId} не найден` };
  }

  const rows = await db
    .select({
      id: documentVersions.id,
      versionLabel: documentVersions.versionLabel,
      status: documentVersions.status,
      inForceFrom: documentVersions.inForceFrom,
      inForceTo: documentVersions.inForceTo,
    })
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId))
    // действующая → будущие → прошлые (по дате вступления, свежие выше)
    .orderBy(desc(documentVersions.inForceFrom));

  const versions: VersionHistoryItem[] = rows.map((r) => {
    const status = r.status as VersionStatus;
    return {
      versionId: r.id,
      versionLabel: r.versionLabel,
      status,
      inForceFrom: r.inForceFrom,
      inForceTo: r.inForceTo,
      url:
        status === "current"
          ? `/documents/${doc.id}`
          : `/documents/${doc.id}?v=${r.id}`,
    };
  });

  return {
    found: true,
    documentId: doc.id,
    name: doc.name,
    repealed: doc.repealed,
    versions,
  };
}
