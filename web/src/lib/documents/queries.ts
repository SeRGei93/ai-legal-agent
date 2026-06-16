import { db } from "@/lib/db";
import {
  documents,
  documentVersions,
  documentTexts,
  chunks,
  domains,
  documentDomains,
  type Document,
  type Domain,
  type VersionStatus,
} from "@/lib/db/schema";
import { eq, and, count, asc, desc, inArray } from "drizzle-orm";

// ---------------------------------------------------------------------------
// Типы результатов
// ---------------------------------------------------------------------------

export type DocumentWithDomains = Document & {
  domains: Pick<Domain, "slug" | "name">[];
  /** Есть ли у закона действующая (current) редакция */
  hasCurrentVersion?: boolean;
  /** Дата вступления действующей редакции в силу (для списка), если есть */
  currentInForceFrom?: string | null;
};

export type PaginatedDocuments = {
  items: DocumentWithDomains[];
  total: number;
  page: number;
  pageSize: number;
};

/** Чанк для разметки якорей/подсветки в полном тексте. */
export type ChunkAnchor = {
  chunkIndex: number;
  charStart: number | null;
  charEnd: number | null;
  title: string | null;
  articleNumber: string | null;
  headingPath: string | null;
};

/** Краткая инфо о редакции для переключателя и шапки. */
export type VersionSummary = {
  versionId: number;
  versionLabel: string;
  status: VersionStatus;
  inForceFrom: string | null;
  inForceTo: string | null;
};

export type DocumentView = {
  doc: DocumentWithDomains;
  /** Показываемая редакция (выбранная или действующая по умолчанию) */
  version: VersionSummary | null;
  /** Все редакции закона (для переключателя) */
  versions: VersionSummary[];
  fullText: string;
  chunks: ChunkAnchor[];
};

// ---------------------------------------------------------------------------
// listDocuments — список с пагинацией и фильтром по домену
// ---------------------------------------------------------------------------

export async function listDocuments({
  page = 1,
  pageSize = 20,
  domainSlug,
}: {
  page?: number;
  pageSize?: number;
  domainSlug?: string;
} = {}): Promise<PaginatedDocuments> {
  const offset = (page - 1) * pageSize;

  let domainId: number | undefined;
  if (domainSlug) {
    const domain = await db
      .select({ id: domains.id })
      .from(domains)
      .where(eq(domains.slug, domainSlug))
      .limit(1);
    if (domain.length === 0) {
      return { items: [], total: 0, page, pageSize };
    }
    domainId = domain[0].id;
  }

  let docIds: number[] | undefined;
  if (domainId !== undefined) {
    const rows = await db
      .select({ documentId: documentDomains.documentId })
      .from(documentDomains)
      .where(eq(documentDomains.domainId, domainId));
    docIds = rows.map((r) => r.documentId);
    if (docIds.length === 0) {
      return { items: [], total: 0, page, pageSize };
    }
  }

  const totalQuery = db.select({ value: count() }).from(documents);
  if (docIds !== undefined) {
    totalQuery.where(inArray(documents.id, docIds));
  }
  const [{ value: total }] = await totalQuery;

  const docsQuery = db
    .select()
    .from(documents)
    .orderBy(asc(documents.name))
    .limit(pageSize)
    .offset(offset);
  if (docIds !== undefined) {
    docsQuery.where(inArray(documents.id, docIds));
  }
  const docs = await docsQuery;

  if (docs.length === 0) {
    return { items: [], total: Number(total), page, pageSize };
  }

  const ids = docs.map((d) => d.id);
  const ddRows = await db
    .select({
      documentId: documentDomains.documentId,
      slug: domains.slug,
      name: domains.name,
    })
    .from(documentDomains)
    .innerJoin(domains, eq(documentDomains.domainId, domains.id))
    .where(inArray(documentDomains.documentId, ids));

  const domainsByDoc = new Map<number, Pick<Domain, "slug" | "name">[]>();
  for (const row of ddRows) {
    const list = domainsByDoc.get(row.documentId) ?? [];
    list.push({ slug: row.slug, name: row.name });
    domainsByDoc.set(row.documentId, list);
  }

  // Действующая редакция каждого документа (дата вступления в силу для списка)
  const cvRows = await db
    .select({
      documentId: documentVersions.documentId,
      inForceFrom: documentVersions.inForceFrom,
    })
    .from(documentVersions)
    .where(
      and(
        inArray(documentVersions.documentId, ids),
        eq(documentVersions.status, "current"),
      ),
    );
  const currentByDoc = new Map<number, string | null>();
  for (const row of cvRows) currentByDoc.set(row.documentId, row.inForceFrom);

  const items: DocumentWithDomains[] = docs.map((doc) => ({
    ...doc,
    domains: domainsByDoc.get(doc.id) ?? [],
    hasCurrentVersion: currentByDoc.has(doc.id),
    currentInForceFrom: currentByDoc.get(doc.id) ?? null,
  }));

  return { items, total: Number(total), page, pageSize };
}

// ---------------------------------------------------------------------------
// getDocument — карточка документа с доменами
// ---------------------------------------------------------------------------

export async function getDocument(
  id: number,
): Promise<DocumentWithDomains | null> {
  const rows = await db
    .select()
    .from(documents)
    .where(eq(documents.id, id))
    .limit(1);

  if (rows.length === 0) return null;
  const doc = rows[0];

  const ddRows = await db
    .select({ slug: domains.slug, name: domains.name })
    .from(documentDomains)
    .innerJoin(domains, eq(documentDomains.domainId, domains.id))
    .where(eq(documentDomains.documentId, id));

  return { ...doc, domains: ddRows };
}

// ---------------------------------------------------------------------------
// getDocumentView — документ целиком: метаданные + полный текст + якоря чанков
// ---------------------------------------------------------------------------

export async function getDocumentView(
  id: number,
  versionId?: number,
): Promise<DocumentView | null> {
  const doc = await getDocument(id);
  if (!doc) return null;

  // Все редакции закона (для переключателя): действующая → будущие → прошлые
  const versionRows = await db
    .select({
      versionId: documentVersions.id,
      versionLabel: documentVersions.versionLabel,
      status: documentVersions.status,
      inForceFrom: documentVersions.inForceFrom,
      inForceTo: documentVersions.inForceTo,
    })
    .from(documentVersions)
    .where(eq(documentVersions.documentId, id))
    .orderBy(desc(documentVersions.inForceFrom));

  const versions: VersionSummary[] = versionRows.map((v) => ({
    versionId: v.versionId,
    versionLabel: v.versionLabel,
    status: v.status as VersionStatus,
    inForceFrom: v.inForceFrom,
    inForceTo: v.inForceTo,
  }));

  // Выбранная редакция: явная по versionId, иначе действующая, иначе самая свежая
  const selected =
    (versionId != null
      ? versions.find((v) => v.versionId === versionId)
      : undefined) ??
    versions.find((v) => v.status === "current") ??
    versions[0] ??
    null;

  if (!selected) {
    return { doc, version: null, versions, fullText: "", chunks: [] };
  }

  const [textRow] = await db
    .select({ fullText: documentTexts.fullText })
    .from(documentTexts)
    .where(eq(documentTexts.versionId, selected.versionId))
    .limit(1);

  const chunkRows = await db
    .select({
      chunkIndex: chunks.chunkIndex,
      charStart: chunks.charStart,
      charEnd: chunks.charEnd,
      title: chunks.title,
      articleNumber: chunks.articleNumber,
      headingPath: chunks.headingPath,
    })
    .from(chunks)
    .where(eq(chunks.versionId, selected.versionId))
    .orderBy(asc(chunks.chunkIndex));

  return {
    doc,
    version: selected,
    versions,
    fullText: textRow?.fullText ?? "",
    chunks: chunkRows,
  };
}

// ---------------------------------------------------------------------------
// listDomains — все домены для фильтра
// ---------------------------------------------------------------------------

export async function listDomains(): Promise<Domain[]> {
  return db.select().from(domains).orderBy(asc(domains.name));
}
