# Схема БД — старый Go RAG-сервис (legal_agent)

Справочник для проектирования Drizzle-схемы новой БД `legal_agent_v2`.
Источник: миграции `rag/migrations/00001–00033_*.sql` + Go-модели `rag/internal/model/`.

---

## Расширения PostgreSQL

```sql
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS vector;  -- pgvector
```

---

## Финальная схема (актуальное состояние после всех миграций)

### 1. `documents`

Перешли с UUID на BIGSERIAL в миграции 00032.

```sql
CREATE TABLE documents (
    id          BIGSERIAL PRIMARY KEY,
    regnum      VARCHAR(500)  NOT NULL UNIQUE,
    name        VARCHAR(1000) NOT NULL,
    adoption_date VARCHAR(100),           -- nullable
    link        VARCHAR(1000),            -- nullable
    description TEXT,                     -- nullable
    created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_documents_regnum       ON documents(regnum);
CREATE INDEX idx_documents_adoption_date ON documents(adoption_date DESC);
```

**Go-модель:** `model.Document` — `ID int64`, `AdoptionDate *string`, `Link *string`, `Description *string`.

---

### 2. `articles`

Добавлена в миграции 00032. Уровень статей для цитирования и ссылок на фронте.

```sql
CREATE TABLE articles (
    id                  BIGSERIAL PRIMARY KEY,
    document_id         BIGINT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    source_key          VARCHAR(1000) NOT NULL,
    article_number      VARCHAR(50),          -- nullable
    title               VARCHAR(1000) NOT NULL,
    hierarchical_path   VARCHAR(1000),        -- nullable, напр. "Раздел I → Глава 3"
    section_number      VARCHAR(500),         -- nullable
    chapter_number      VARCHAR(500),         -- nullable
    regnum              VARCHAR(500),         -- nullable, дублирует documents.regnum
    document_name_short VARCHAR(500),         -- nullable, краткое имя документа
    character_count     INTEGER,              -- nullable
    created_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT unique_article_source_key UNIQUE (document_id, source_key)
);

CREATE INDEX idx_articles_document_id   ON articles(document_id);
CREATE INDEX idx_articles_article_number ON articles(document_id, article_number);
```

**Go-модель:** `model.Article` — все поля `int64/string`, `CharacterCount *int`.

---

### 3. `chunks`

Финальная структура из миграции 00032. Единица retrieval/хранения.

```sql
CREATE TABLE chunks (
    id                  BIGSERIAL PRIMARY KEY,
    document_id         BIGINT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    article_id          BIGINT REFERENCES articles(id) ON DELETE SET NULL,  -- nullable (fallback-чанки без статей)
    external_id         VARCHAR(500) NOT NULL UNIQUE,
    title               VARCHAR(1000) NOT NULL,
    content_text        TEXT NOT NULL,   -- чистый текст статьи (для FTS и LLM)
    full_text           TEXT NOT NULL,   -- "DocName | Раздел X → Глава Y\n\ncontent_text" (для эмбеддинга)
    hierarchical_path   VARCHAR(1000),   -- nullable
    section_number      VARCHAR(500),    -- nullable
    chapter_number      VARCHAR(500),    -- nullable
    article_number      VARCHAR(50),     -- nullable
    regnum              VARCHAR(500),    -- nullable, дублирует documents.regnum
    document_name_short VARCHAR(500),    -- nullable
    character_count     INTEGER,         -- nullable
    is_sub_chunk        BOOLEAN DEFAULT FALSE NOT NULL,
    sub_chunk_index     INTEGER,         -- nullable, индекс подчанка внутри статьи
    created_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_chunks_external_id       ON chunks(external_id);
CREATE INDEX idx_chunks_document_id       ON chunks(document_id);
CREATE INDEX idx_chunks_article_id        ON chunks(article_id);
-- FTS по чистому тексту (language=russian)
CREATE INDEX idx_chunks_content_text      ON chunks USING gin(to_tsvector('russian', content_text));
-- FTS по иерархическому пути
CREATE INDEX idx_chunks_hierarchical_path ON chunks USING gin(to_tsvector('russian', hierarchical_path));
CREATE INDEX idx_chunks_regnum            ON chunks(regnum);
CREATE INDEX idx_chunks_is_sub_chunk      ON chunks(is_sub_chunk) WHERE is_sub_chunk = TRUE;
```

**Go-модель:** `model.Chunk` — `ArticleID *int64`, `SubChunkIndex *int`, `CharacterCount *int`.

**Поля content_text vs full_text:**
- `content_text` — чистый текст статьи, используется для FTS и передачи в LLM
- `full_text` — контекстный заголовок + content_text, используется для генерации эмбеддинга
  - Формат заголовка: `"КодексName | Раздел X → Глава Y"`

---

### 4. `embeddings`

Финальная структура из миграции 00032.

```sql
CREATE TABLE embeddings (
    id              BIGSERIAL PRIMARY KEY,   -- инкрементный ID для работы с LLM
    chunk_id        BIGINT NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
    text            TEXT NOT NULL,           -- текст фрагмента, по которому сгенерирован вектор
    fragment_index  INTEGER NOT NULL DEFAULT 0,
    embedding       vector(2000),            -- dense-вектор (Qwen3-Embedding-8B Matryoshka)
    sparse_embedding sparsevec(30522),       -- DEPRECATED: sparse-вектор, не используется (заменён PostgreSQL FTS)
    is_enriched     BOOLEAN NOT NULL DEFAULT false,  -- DEPRECATED: обогащение через LLM удалено
    enrichment_prompt TEXT,                  -- DEPRECATED
    created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT unique_chunk_fragment_enriched UNIQUE (chunk_id, fragment_index, is_enriched)
);

CREATE INDEX idx_embeddings_chunk_id ON embeddings(chunk_id);
-- HNSW-индекс для косинусного поиска
CREATE INDEX idx_embeddings_vector ON embeddings
    USING hnsw (embedding vector_cosine_ops)
    WITH (m = 32, ef_construction = 128);
```

**Векторная колонка:**
- Тип: `vector(2000)` — pgvector (лимит HNSW = 2000)
- Модель: Qwen3-Embedding-8B через OpenRouter API, Matryoshka (настраиваемая размерность через `EMBEDDING_DIMENSIONS`)
- HNSW-параметры: `m=32`, `ef_construction=128`, оператор `vector_cosine_ops`

**Go-модель:** `model.Embedding` — `SparseEmbedding []float32` помечен Deprecated.

---

### 5. `enriched_texts`

**DEPRECATED** — удалена в миграции 00032 вместе с пересозданием pipeline.
Хранила LLM-обогащённые тексты фрагментов. В новой БД не нужна.

```sql
-- Была структура (для справки):
CREATE TABLE enriched_texts (
    enriched_uuid  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    chunk_id       BIGINT NOT NULL REFERENCES chunks(id) ON DELETE CASCADE,
    fragment_index INTEGER NOT NULL,
    original_text  TEXT NOT NULL,
    enriched_text  TEXT NOT NULL,
    created_at     TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at     TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(chunk_id, fragment_index)
);
```

---

### 6. `domains`

Справочник областей права. Seed-данные вставляются в миграции 00025.

```sql
CREATE TABLE domains (
    id          SERIAL PRIMARY KEY,
    slug        VARCHAR(100) UNIQUE NOT NULL,
    name        VARCHAR(500) NOT NULL,
    description TEXT   -- nullable
);
```

**Полный список seed-данных (20 доменов):**

| id | slug | name | description |
|----|------|------|-------------|
| 1 | constitutional | Конституционное право | Конституция, госустройство, права человека, избирательное право |
| 2 | labor | Трудовое право | Трудовой кодекс, охрана труда, зарплата, отпуска, увольнение |
| 3 | civil | Гражданское право | ГК, договоры, собственность, обязательства, наследование |
| 4 | family | Семейное право | Брак, развод, алименты, усыновление, опека, семейный капитал |
| 5 | criminal | Уголовное право | УК, преступления, наказания |
| 6 | administrative | Административное право | КоАП, правонарушения, штрафы |
| 7 | tax | Налоговое право | НК общая + особенная, налогообложение |
| 8 | housing | Жилищное право | ЖК, аренда, коммуналка, выселение |
| 9 | land | Земельное право | Кодекс о земле, участки, кадастр |
| 10 | pension | Пенсионное и социальное обеспечение | Пенсии, стаж, пособия, соцзащита |
| 11 | healthcare | Здравоохранение | Медицина, больничные, инвалидность |
| 12 | education | Образование | Кодекс об образовании, школы, вузы |
| 13 | banking | Банковское право | Банковский кодекс, кредиты, вклады |
| 14 | business | Предпринимательское право | ИП, юрлица, лицензирование, банкротство |
| 15 | procedural | Процессуальное право | ГПК, ХПК, УПК, судопроизводство, исполнение |
| 16 | environmental | Экологическое право | Водный, Лесной кодекс, недра, экология |
| 17 | transport | Транспортное право | Воздушный, морской, водный транспорт |
| 18 | budget | Бюджетное право | Бюджетный кодекс, госфинансы |
| 19 | construction | Строительство и архитектура | Градостроительство, строительная деятельность |
| 20 | culture | Культура | Кодекс о культуре |

**Go-модель:** `model.Domain` — `Description *string`.

---

### 7. `document_domains`

M:N связь документ ↔ домен. Перешла с UUID на BIGINT в миграции 00032.

```sql
CREATE TABLE document_domains (
    document_id BIGINT  NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    domain_id   INTEGER NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
    PRIMARY KEY (document_id, domain_id)
);

CREATE INDEX idx_document_domains_domain   ON document_domains(domain_id);
CREATE INDEX idx_document_domains_document ON document_domains(document_id);
```

---

### 8. `chats`

Воссоздана в миграции 00029 без FK на users (таблица users удалена в 00018).

```sql
CREATE TABLE chats (
    chat_uuid                     UUID PRIMARY KEY,   -- без DEFAULT, генерируется приложением
    user_uuid                     UUID NOT NULL,      -- внешний ID из auth-сервиса, без FK
    title                         VARCHAR(500) NOT NULL,
    compressed_context            TEXT,               -- nullable, LLM-сжатая история диалога
    compressed_context_updated_at TIMESTAMP WITH TIME ZONE,  -- nullable
    compression_version           INTEGER,            -- nullable, версия алгоритма сжатия (default 1)
    extracted_facts               TEXT,               -- nullable, JSON-строка с фактами из диалога
    created_at                    TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at                    TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_chats_user_uuid  ON chats(user_uuid);
CREATE INDEX idx_chats_created_at ON chats(created_at DESC);
```

**Go-модель:** `model.Chat` — `CompressedContext *string`, `CompressedContextUpdatedAt *time.Time`, `CompressionVersion *int`, `ExtractedFacts *string`.

---

### 9. `messages`

Воссоздана в миграции 00029.

```sql
CREATE TABLE messages (
    message_uuid UUID PRIMARY KEY,  -- без DEFAULT, генерируется приложением
    chat_uuid    UUID NOT NULL,
    role         VARCHAR(50) NOT NULL,  -- 'user' | 'model' (Genkit ai.Role)
    content      JSONB NOT NULL,        -- массив Genkit Part объектов
    created_at   TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    llm_model    VARCHAR(255),          -- nullable, название LLM
    rating       BOOLEAN,               -- nullable: NULL=нет оценки, true=like, false=dislike
    CONSTRAINT fk_messages_chat FOREIGN KEY (chat_uuid) REFERENCES chats(chat_uuid) ON DELETE CASCADE
);

CREATE INDEX idx_messages_chat_uuid  ON messages(chat_uuid);
CREATE INDEX idx_messages_created_at ON messages(created_at DESC);
```

**Go-модель:** `model.Message` — `LLM *string`, `Rating *bool`, `Content json.RawMessage`.

---

### 10. `outbox`

Паттерн Outbox для надёжной публикации событий в Kafka. В миграции 00032 `aggregate_id` изменён с UUID на BIGINT.

```sql
CREATE TABLE outbox (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_type   VARCHAR(100) NOT NULL,
    aggregate_id BIGINT NOT NULL,       -- ID чанка (chunk_id)
    payload      JSONB NOT NULL,
    status       VARCHAR(50) NOT NULL DEFAULT 'pending',
    retry_count  INTEGER NOT NULL DEFAULT 0,
    created_at   TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    processed_at TIMESTAMP WITH TIME ZONE  -- nullable
);

CREATE INDEX idx_outbox_status_created ON outbox(status, created_at);
CREATE INDEX idx_outbox_retry_count    ON outbox(retry_count) WHERE status = 'pending';
```

---

## Таблицы удалённые / устаревшие

| Таблица | Статус | Причина |
|---------|--------|---------|
| `users` | Удалена (миграция 00018) | auth вынесен в отдельный сервис auth_db |
| `chat_facts` | Создана (00022) и удалена (00024) | Факты перенесены в `chats.extracted_facts` JSON |
| `enriched_texts` | Удалена (00032) | LLM-обогащение отменено |
| `outbox` | Существует, но pipeline переработан | aggregate_id теперь BIGINT |

---

## Deprecated поля в активных таблицах

| Таблица | Поле | Статус |
|---------|------|--------|
| `embeddings` | `sparse_embedding sparsevec(30522)` | Deprecated — sparse поиск заменён PostgreSQL FTS |
| `embeddings` | `is_enriched BOOLEAN` | Deprecated — обогащение LLM удалено |
| `embeddings` | `enrichment_prompt TEXT` | Deprecated — связано с is_enriched |

---

## Сводная таблица всех индексов

| Таблица | Индекс | Тип | Поле(я) |
|---------|--------|-----|---------|
| documents | idx_documents_regnum | btree | regnum |
| documents | idx_documents_adoption_date | btree | adoption_date DESC |
| articles | idx_articles_document_id | btree | document_id |
| articles | idx_articles_article_number | btree | (document_id, article_number) |
| chunks | idx_chunks_external_id | btree | external_id |
| chunks | idx_chunks_document_id | btree | document_id |
| chunks | idx_chunks_article_id | btree | article_id |
| chunks | idx_chunks_content_text | GIN | to_tsvector('russian', content_text) |
| chunks | idx_chunks_hierarchical_path | GIN | to_tsvector('russian', hierarchical_path) |
| chunks | idx_chunks_regnum | btree | regnum |
| chunks | idx_chunks_is_sub_chunk | btree partial | is_sub_chunk WHERE is_sub_chunk = TRUE |
| embeddings | idx_embeddings_chunk_id | btree | chunk_id |
| embeddings | idx_embeddings_vector | **HNSW** | embedding vector_cosine_ops (m=32, ef=128) |
| document_domains | idx_document_domains_domain | btree | domain_id |
| document_domains | idx_document_domains_document | btree | document_id |
| chats | idx_chats_user_uuid | btree | user_uuid |
| chats | idx_chats_created_at | btree | created_at DESC |
| messages | idx_messages_chat_uuid | btree | chat_uuid |
| messages | idx_messages_created_at | btree | created_at DESC |
| outbox | idx_outbox_status_created | btree | (status, created_at) |
| outbox | idx_outbox_retry_count | btree partial | retry_count WHERE status = 'pending' |

---

## Ключевые архитектурные решения

1. **Integer IDs вместо UUID** для documents/articles/chunks/embeddings (миграция 00032) — быстрее для больших объёмов данных и удобнее для LLM.
2. **UUID для chats/messages** — генерируется на стороне приложения (фронт присылает chat UUID).
3. **FTS на `content_text`** (русский язык, GIN), а не на `full_text` — чистый текст без заголовка.
4. **Эмбеддинг на `full_text`** — включает контекстный заголовок `"DocName | Раздел X → Глава Y"`.
5. **Иерархия:** document → article (один-к-одному логически) → chunk (один-ко-многим, is_sub_chunk для семантических подчанков).
6. **articles** — отдельная таблица для citation URL на фронте; chunk.article_id nullable для fallback-чанков.
7. **users** отсутствует в RAG БД — аутентификация через отдельный auth-сервис (auth_db).
