import { sql, relations } from "drizzle-orm";
import type { ModerationMeta } from "@/lib/uploads/meta-prompt";
import {
  pgTable,
  bigserial,
  bigint,
  serial,
  integer,
  varchar,
  text,
  boolean,
  timestamp,
  date,
  jsonb,
  vector,
  index,
  uniqueIndex,
  unique,
  primaryKey,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";

/**
 * Схема БД legal_agent_v2 (Drizzle).
 *
 * Доменные таблицы портированы со старой Go-схемы (миграции 00001–00033),
 * БЕЗ deprecated полей/таблиц: sparse_embedding, enriched_texts, is_enriched,
 * outbox, chats/messages (память чатов ведёт Mastra PostgresStore).
 *
 * Новые таблицы: settings (промпты/модели/ключ), uploads (модерация),
 * message_ratings (лайки/дизлайки ответов, ключ — id сообщения Mastra).
 */

// ---------------------------------------------------------------------------
// documents — Закон (Work): стабильная identity нормативного акта. Конкретный
// текст живёт в редакциях (document_versions). Метаданные ниже — исходного акта.
// ---------------------------------------------------------------------------
export const documents = pgTable(
  "documents",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    regnum: varchar("regnum", { length: 500 }).notNull().unique(),
    name: varchar("name", { length: 1000 }).notNull(),
    // дата принятия из шапки docx ("26 июля 1999 г."), может быть пусто
    adoptionDate: varchar("adoption_date", { length: 100 }),
    // официальный номер документа из шапки ("296-З", "165"), может быть пусто
    docNumber: varchar("doc_number", { length: 200 }),
    // закон отменён целиком (не просто заменён новой редакцией)
    repealed: boolean("repealed").notNull().default(false),
    // дата утраты силы закона (если repealed)
    repealedAt: date("repealed_at"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("idx_documents_regnum").on(t.regnum),
    index("idx_documents_adoption_date").on(t.adoptionDate.desc()),
  ],
);

// ---------------------------------------------------------------------------
// document_versions — Редакция закона. Статус (current|upcoming|past) явный,
// ставится админом. Действующая (current) — источник истины и единственная, у
// которой есть эмбеддинги; будущие/прошлые хранятся как текст+chunks для FTS.
// Инвариант: максимум одна current редакция на закон (частичный UNIQUE-индекс).
// ---------------------------------------------------------------------------
export const documentVersions = pgTable(
  "document_versions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    documentId: bigint("document_id", { mode: "number" })
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    // человекочитаемое название редакции ("Редакция от 01.01.2024")
    versionLabel: varchar("version_label", { length: 500 }).notNull(),
    // current — действует; upcoming — вступает в силу позже; past — утратила силу
    status: varchar("status", { length: 20 }).notNull().default("current"),
    // дата вступления редакции в силу (обязательна для current)
    inForceFrom: date("in_force_from"),
    // дата утраты силы редакции (null — действует бессрочно/до отмены)
    inForceTo: date("in_force_to"),
    // предыдущая редакция, которую эта заменяет (цепочка истории)
    supersedesId: bigint("supersedes_id", { mode: "number" }).references(
      (): AnyPgColumn => documentVersions.id,
      { onDelete: "set null" },
    ),
    // акт, внёсший изменения ("Закон от ... № ..."), опционально
    amendingAct: varchar("amending_act", { length: 500 }),
    // провенанс: загрузка, из которой создана редакция (без FK — мягкая связь)
    sourceUploadId: bigint("source_upload_id", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("idx_document_versions_document").on(t.documentId),
    index("idx_document_versions_status").on(t.status),
    // максимум одна действующая редакция на закон
    uniqueIndex("uq_document_versions_current")
      .on(t.documentId)
      .where(sql`${t.status} = 'current'`),
  ],
);

// ---------------------------------------------------------------------------
// document_texts — полный нормализованный текст КОНКРЕТНОЙ РЕДАКЦИИ
// (шапка+оглавление+тело). Источник истины для показа редакции целиком и для
// агента. 1:1 с document_versions, вынесен отдельно, чтобы списки не тянули текст.
// ---------------------------------------------------------------------------
export const documentTexts = pgTable("document_texts", {
  versionId: bigint("version_id", { mode: "number" })
    .primaryKey()
    .references(() => documentVersions.id, { onDelete: "cascade" }),
  fullText: text("full_text").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

// ---------------------------------------------------------------------------
// chunks — единица retrieval, показа и цитирования (вектор хранится здесь же).
// Принадлежит редакции (version_id); document_id денормализован (Work) для
// дедупа по статье и построения ссылок. embedding заполняется только у current.
// ---------------------------------------------------------------------------
export const chunks = pgTable(
  "chunks",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    versionId: bigint("version_id", { mode: "number" })
      .notNull()
      .references(() => documentVersions.id, { onDelete: "cascade" }),
    documentId: bigint("document_id", { mode: "number" })
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    // порядковый номер в редакции (0..N) — стабильный якорь ссылки #c{index}
    chunkIndex: integer("chunk_index").notNull(),
    // заголовок чанка ("Статья 5. ...", "Глава 1. ...") — может быть пусто
    title: text("title"),
    // иерархия "Раздел I → Глава 1 → Ст.5" — для контекста и показа
    headingPath: text("heading_path"),
    // номер статьи/главы для отображения, может быть пусто
    articleNumber: varchar("article_number", { length: 50 }),
    // чистый текст чанка — для FTS, показа и выдачи агенту
    content: text("content").notNull(),
    // смещения в document_texts.full_text для подсветки фрагмента
    charStart: integer("char_start"),
    charEnd: integer("char_end"),
    charCount: integer("char_count"),
    // dense-вектор (Qwen3-Embedding-8B, Matryoshka 2000d)
    embedding: vector("embedding", { dimensions: 2000 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    unique("unique_chunk_index").on(t.versionId, t.chunkIndex),
    index("idx_chunks_version_id").on(t.versionId),
    index("idx_chunks_document_id").on(t.documentId),
    // FTS по чистому тексту (русский язык)
    index("idx_chunks_content").using(
      "gin",
      sql`to_tsvector('russian', ${t.content})`,
    ),
    // HNSW для косинусного поиска
    index("idx_chunks_embedding")
      .using("hnsw", t.embedding.op("vector_cosine_ops"))
      .with({ m: 32, ef_construction: 128 }),
  ],
);

// ---------------------------------------------------------------------------
// domains — справочник областей права (seed в seed.ts)
// ---------------------------------------------------------------------------
export const domains = pgTable("domains", {
  id: serial("id").primaryKey(),
  slug: varchar("slug", { length: 100 }).notNull().unique(),
  name: varchar("name", { length: 500 }).notNull(),
  description: text("description"),
});

// ---------------------------------------------------------------------------
// document_domains — M:N документ ↔ домен
// ---------------------------------------------------------------------------
export const documentDomains = pgTable(
  "document_domains",
  {
    documentId: bigint("document_id", { mode: "number" })
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    domainId: integer("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.documentId, t.domainId] }),
    index("idx_document_domains_domain").on(t.domainId),
    index("idx_document_domains_document").on(t.documentId),
  ],
);

// ---------------------------------------------------------------------------
// settings — промпты, модели, зашифрованный ключ OpenRouter (key-value)
// ---------------------------------------------------------------------------
export const settings = pgTable("settings", {
  key: varchar("key", { length: 200 }).primaryKey(),
  value: text("value"),
  isEncrypted: boolean("is_encrypted").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

// ---------------------------------------------------------------------------
// models — справочник разрешённых LLM-моделей (выбираются в настройках чата/
// классификации). Редактируется админом в /admin/models.
// ---------------------------------------------------------------------------
export const models = pgTable("models", {
  id: serial("id").primaryKey(),
  // OpenRouter-идентификатор, напр. "deepseek/deepseek-v4-flash:nitro"
  modelId: varchar("model_id", { length: 255 }).notNull().unique(),
  // человекочитаемое название (опционально)
  label: varchar("label", { length: 255 }),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

// ---------------------------------------------------------------------------
// uploads — загруженные документы и их модерация
// статусы: pending → approved/rejected → indexing → indexed/failed
// ---------------------------------------------------------------------------
export const uploads = pgTable(
  "uploads",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    userId: text("user_id").notNull(),
    originalFilename: varchar("original_filename", { length: 1000 }).notNull(),
    storedPath: varchar("stored_path", { length: 1000 }),
    mimeType: varchar("mime_type", { length: 200 }),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    title: varchar("title", { length: 1000 }),
    markdown: text("markdown"),
    // sha256 содержимого файла — дедуп точных повторных загрузок
    contentHash: varchar("content_hash", { length: 64 }),
    // официальный номер из шапки — детект редакции существующего закона
    docNumber: varchar("doc_number", { length: 200 }),
    // закон-кандидат (по docNumber): подсказка админу «это новая редакция X»
    matchedWorkId: bigint("matched_work_id", { mode: "number" }),
    // предзаполнение формы одобрения: метаданные, извлечённые LLM из шапки
    // (см. extractModerationMeta). null — если извлечение не выполнялось.
    suggestedMeta: jsonb("suggested_meta").$type<ModerationMeta>(),
    status: varchar("status", { length: 50 }).notNull().default("pending"),
    rejectReason: text("reject_reason"),
    error: text("error"),
    documentId: bigint("document_id", { mode: "number" }).references(
      () => documents.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("idx_uploads_status").on(t.status),
    index("idx_uploads_user_id").on(t.userId),
    index("idx_uploads_created_at").on(t.createdAt.desc()),
    index("idx_uploads_content_hash").on(t.contentHash),
    index("idx_uploads_doc_number").on(t.docNumber),
  ],
);

// ---------------------------------------------------------------------------
// message_ratings — оценки ответов ассистента
// ключ = id сообщения Mastra Memory (uuid/text), rating: null/true/false
// ---------------------------------------------------------------------------
export const messageRatings = pgTable(
  "message_ratings",
  {
    messageId: text("message_id").primaryKey(),
    threadId: text("thread_id").notNull(),
    userId: text("user_id"),
    rating: boolean("rating"),
    llmModel: varchar("llm_model", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [index("idx_message_ratings_thread").on(t.threadId)],
);

// ---------------------------------------------------------------------------
// Relations (для drizzle relational queries)
// ---------------------------------------------------------------------------
export const documentsRelations = relations(documents, ({ many }) => ({
  versions: many(documentVersions),
  chunks: many(chunks),
  documentDomains: many(documentDomains),
}));

export const documentVersionsRelations = relations(
  documentVersions,
  ({ one, many }) => ({
    document: one(documents, {
      fields: [documentVersions.documentId],
      references: [documents.id],
    }),
    text: one(documentTexts, {
      fields: [documentVersions.id],
      references: [documentTexts.versionId],
    }),
    chunks: many(chunks),
    supersedes: one(documentVersions, {
      fields: [documentVersions.supersedesId],
      references: [documentVersions.id],
      relationName: "supersedes",
    }),
  }),
);

export const documentTextsRelations = relations(documentTexts, ({ one }) => ({
  version: one(documentVersions, {
    fields: [documentTexts.versionId],
    references: [documentVersions.id],
  }),
}));

export const chunksRelations = relations(chunks, ({ one }) => ({
  document: one(documents, {
    fields: [chunks.documentId],
    references: [documents.id],
  }),
  version: one(documentVersions, {
    fields: [chunks.versionId],
    references: [documentVersions.id],
  }),
}));

export const domainsRelations = relations(domains, ({ many }) => ({
  documentDomains: many(documentDomains),
}));

export const documentDomainsRelations = relations(documentDomains, ({ one }) => ({
  document: one(documents, {
    fields: [documentDomains.documentId],
    references: [documents.id],
  }),
  domain: one(domains, {
    fields: [documentDomains.domainId],
    references: [domains.id],
  }),
}));

// Типы
export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;
export type DocumentVersion = typeof documentVersions.$inferSelect;
export type NewDocumentVersion = typeof documentVersions.$inferInsert;
/** Статус редакции (значения колонки document_versions.status). */
export type VersionStatus = "current" | "upcoming" | "past";
export type DocumentText = typeof documentTexts.$inferSelect;
export type NewDocumentText = typeof documentTexts.$inferInsert;
export type Chunk = typeof chunks.$inferSelect;
export type NewChunk = typeof chunks.$inferInsert;
export type Domain = typeof domains.$inferSelect;
export type Upload = typeof uploads.$inferSelect;
export type NewUpload = typeof uploads.$inferInsert;
export type Setting = typeof settings.$inferSelect;
export type MessageRating = typeof messageRatings.$inferSelect;
export type Model = typeof models.$inferSelect;
export type NewModel = typeof models.$inferInsert;

// invites — одноразовые приглашения (регистрация только по инвайту от админа)
export const invites = pgTable("invites", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  token: text("token").notNull().unique(),
  // если задан — приглашение привязано к конкретному email
  email: text("email"),
  role: text("role").notNull().default("user"),
  // user.id админа, выдавшего инвайт
  invitedBy: text("invited_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  expiresAt: timestamp("expires_at"),
  // отметка одноразового использования
  usedAt: timestamp("used_at"),
  usedByUserId: text("used_by_user_id"),
});

export type Invite = typeof invites.$inferSelect;
export type NewInvite = typeof invites.$inferInsert;
