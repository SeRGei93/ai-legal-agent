[← Архитектура](architecture.md) · [Назад к README](../README.md) · [Конфигурация →](configuration.md)

# RAG-пайплайн

Как документ превращается в индекс и как агент его находит: чанкер → эмбеддинги → классификация → гибридный поиск. Код — в `web/src/mastra/`.

## Индексация документа

`mastra/pipeline/index.ts` → `indexDocument()` выполняет шаги по порядку:

```
upsert document → extractChunks → удалить старые чанки/статьи
  → upsert articles → upsert chunks → embed (батч 50) → classify → save domains
```

Запускается из воркера (после approve загрузки) и из CLI bulk-инжеста. Источник текста — markdown (`document.md` с заголовками `#### Статья` или результат mammoth для загрузок).

## Чанкер

`mastra/chunker/` — TS-порт Python-экстрактора. Разбивка с фолбэком по уровням:

| Уровень | Маркер | Когда |
|---------|--------|-------|
| Статья | `#### Статья` | Основной режим для кодексов/законов |
| Глава | `### Глава` | Если статьи не найдены |
| Абзац | — | Фолбэк для неструктурированных документов |

- **Подчанки.** Статья длиннее `8192` токенов делится на под-чанки (`is_sub_chunk`, `sub_chunk_index`) семантической разбивкой (`text_splitter.ts`).
- **Лимиты.** `chunk_size` (настройка, дефолт **3000 символов** ≈ 1200 токенов); чанки >50 000 символов пропускаются.
- **Два текста на чанк.** `content_text` — чистый текст статьи (для FTS); `full_text` — с контекстным заголовком (раздел/глава/документ), именно он эмбеддится.
- **Иерархия.** У каждого чанка есть `hierarchical_path`, `section_number`, `chapter_number`, `article_number`, `regnum`.

## Эмбеддинги

`mastra/provider.ts` → `embedTexts()`:

- Модель **Qwen3-Embedding-8B** через OpenRouter `/embeddings`.
- Вектор обрезается до **2000 измерений** (Matryoshka) — лимит pgvector HNSW; колонка `embeddings.embedding vector(2000)`.
- Батч ≤ **50** текстов на запрос.
- Раздельные инструкции для запроса и документа (`EMBEDDING_QUERY_INSTRUCTION` / `EMBEDDING_DOCUMENT_INSTRUCTION`).

Смена `embedding_model` делает старые векторы несовместимыми — нужна переиндексация (предупреждение в админке).

## Классификация по доменам

`mastra/classify/` — шаг пайплайна:

1. LLM (`classification_model` из настроек) получает документ и список доменов, возвращает JSON `{"domains": [...]}` (1–3 слага).
2. Для больших кодексов (**>5 разделов**) — доклассификация по разделам отдельным промптом.
3. Результат пишется в `document_domains` (M:N).

Домены (**20 слагов**, сид в `lib/db/seed.ts`): `constitutional`, `labor`, `civil`, `family`, `criminal`, `administrative`, `tax`, `housing`, `land`, `pension`, `healthcare`, `education`, `banking`, `business`, `procedural`, `environmental`, `transport`, `budget`, `construction`, `culture`.

## Гибридный поиск

`mastra/search/` → `performSearch()`. Используется агентом через tool `search_legal_documents`.

```
embed(query) ─┬─▶ searchDense  (pgvector cosine, HNSW, дедуп по article_id)
              └─▶ searchFts    (plainto_tsquery('russian'), ts_rank_cd по content_text)
                        │
                        ▼
                   RRF-fusion (k=60, веса 0.7 dense / 0.3 FTS)
                        │
                        ▼
              threshold 0.35 · топ-20 · фильтр по доменам
```

| Параметр | Значение |
|----------|----------|
| RRF `k` | 60 |
| Веса | dense **0.7** / FTS **0.3** |
| Порог score | 0.35 |
| Лимит на запрос | 20 |
| Дедуп | по `article_id` (PARTITION BY), фолбэк по `chunk_id` |
| Доменный фильтр | по `domains`; **фолбэк на глобальный** поиск при <3 результатов |

Reranking из Go-версии **не портировался** (был выключен). Переключатель гибрида — `SEARCH_USE_HYBRID` (по умолчанию `true`).

## Инструменты агента

| Tool | Вход | Выход |
|------|------|-------|
| `search_legal_documents` | `queries[]`, `domains[]` | Топ-фрагменты с `frontend_url`, `preview`, иерархией |
| `document_structure` | `regnum` | Оглавление документа (разделы → главы → статьи) |

## Цитаты

Агент ссылается на источники внутренними ссылками, не на `etalonline.by`:

- статья: `/documents/{documentId}/articles/{articleId}`
- фолбэк (нет статьи): `/documents/{documentId}/chunks/{chunkId}`

`document_id` и `article_id` остаются внутренними параметрами маршрута и не отдаются модели отдельными полями.

## Bulk-инжест корпуса

`cli/ingest-corpus.ts` (`make ingest`): перебирает `storage/documents/*`, читает `document.md` + `metadata.json`, гонит через общий пайплайн.

| Флаг | Значение |
|------|----------|
| `--full` | Реальная индексация (embed + store + classify) |
| `--sample N` | Сухой прогон: счёт чанков, оценка стоимости, сверка со старой БД |
| `--limit` / `--offset` | Окно по корпусу |
| `--concurrency` | Параллелизм (дефолт `WORKER_CONCURRENCY`) |
| `--price` | Цена за 1M токенов для оценки |

Уже проиндексированные документы (по `regnum`) пропускаются — поддержан resume.

## См. также

- [Архитектура](architecture.md) — где живёт каждый модуль
- [Конфигурация](configuration.md) — модели, промпты, `chunk_size`
- [API](api.md) — эндпоинты чата и загрузок
