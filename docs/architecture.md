[← Начало работы](getting-started.md) · [Назад к README](../README.md) · [RAG-пайплайн →](rag-pipeline.md)

# Архитектура

Одно full-stack TypeScript-приложение `web/` (фронт и бэк вместе) на Next.js 16 App Router + Mastra v1. Без слоёв Clean Architecture, без DI-контейнера и converter-слоя — плоские модули и фабрики. Тяжёлая индексация вынесена в отдельный процесс `worker` поверх очереди pg-boss.

## Общая схема

```
web/ (Next.js 16)                          worker/ (отдельный процесс)
┌─────────────────────────────┐            ┌──────────────────────────┐
│ app/        страницы + API   │            │ pg-boss listener         │
│ components/ UI (assistant-ui)│            │ job "index-document"     │
│ mastra/     AI-ядро          │            │ → indexDocument()        │
│ lib/        сервисы (db/auth)│            └────────────┬─────────────┘
└──────────────┬──────────────┘                          │
               │  enqueue (pg-boss)  ─────────────────────┘
               ▼
   PostgreSQL 16 + pgvector (legal_agent_v2)
   documents · articles · chunks · embeddings(2000d) · domains · settings · uploads · invites
```

## Структура `web/src`

```
web/src/
├── app/                  # Next.js App Router: страницы + API-роуты
│   ├── (login|register|chat|documents|upload)/   # публичные/защищённые страницы
│   ├── admin/            # settings · moderation · users
│   └── api/              # chat · uploads · invites · admin/* · auth/[...all]
├── components/           # chat/ · ui/ (shadcn) · logout-button
├── mastra/               # AI-ядро (см. ниже)
├── lib/                  # сервисы: db · auth · settings · uploads · moderation · invites · queue
├── cli/                  # ingest-corpus.ts — bulk-инжест корпуса
├── worker/               # pg-boss воркер индексации
└── middleware.ts         # защита /chat и /admin, блок публичного sign-up
```

### `mastra/` — AI-ядро

| Модуль | Назначение |
|--------|------------|
| `index.ts` | Singleton Mastra: агенты, PostgresStore (память чата), PinoLogger |
| `agent.ts` | Легальный агент: динамические model/instructions из настроек, привязка tools + памяти |
| `provider.ts` | OpenRouter: резолв chat/classification/embedding моделей и ключа из БД; `embedText`/`embedTexts` (Qwen3, батч 50, 2000d) |
| `tools/` | `search_legal_documents` (гибридный поиск), `document_structure` (оглавление по regnum) |
| `search/` | Гибридный поиск: dense + FTS + RRF, дедуп по article_id, threshold 0.35 |
| `chunker/` | TS-порт чанкера: статья → глава → абзац, подчанки >8192 токенов |
| `classify/` | Классификация документа по доменам через LLM |
| `pipeline/` | `indexDocument`: chunk → upsert → embed (батч) → classify |

### `lib/` — сервисы

| Модуль | Назначение |
|--------|------------|
| `db/` | Drizzle: `schema.ts` (домен), `auth-schema.ts` (better-auth), `seed.ts` (20 доменов) |
| `auth/` | better-auth (email+пароль, admin-плагин), `seed-admin.ts` бутстрап |
| `settings/` | Сервис настроек: AES-256-GCM (`crypto.ts`), кэш, `keys.ts`, `seed-defaults.ts` |
| `uploads/` | Создание загрузки, парсинг docx→markdown (`parse.ts`, mammoth + LibreOffice) |
| `moderation/` | Очередь pending, approve (→ enqueue), reject |
| `invites/` | Одноразовые инвайты: создание, валидация, atomic accept |
| `queue/` | pg-boss singleton, `enqueueIndexing` (job `index-document`, ретраи) |

## Поток данных

### Запрос в чат
```
POST /api/chat → агент Mastra (streamVNext) → tool search_legal_documents
  → embed(query) + dense + FTS → RRF → топ-результаты
  → агент формирует ответ со ссылками → SSE-стрим в assistant-ui
  → история и рейтинги в PostgresStore / message_ratings
```

### Индексация документа
```
POST /api/uploads (docx) → mammoth → markdown → uploads.status = pending
  → админ approve → enqueueIndexing(pg-boss)
  → worker: indexDocument → chunk → upsert(articles, chunks) → embed → classify
  → uploads.status = indexed | failed
```

## Принципы и упрощения

- **Без слоёв и DI.** Вместо `model → repository → service → usecase → flows` — модули `lib/` и `mastra/` + фабрики. Зависимости передаются явно.
- **Без converter-слоя.** Типы Drizzle + zod-схемы вместо доменных моделей с конвертерами.
- **Настройки в БД, не в коде.** Модели, промпты и ключ OpenRouter — в таблице `settings`, кэш с инвалидацией; смена применяется без рестарта.
- **Ноль новой инфраструктуры для очереди.** pg-boss поверх той же PostgreSQL заменяет и Kafka, и outbox.
- **Целочисленные ID + ссылки-цитаты.** Документы/статьи/чанки — integer PK; цитаты ведут на `/documents/{id}/articles/{aid}` (фолбэк на `/chunks/{cid}`).
- **Память вместо ручной компрессии.** Mastra Memory (PostgresStore, lastMessages 20) заменяет старые compression/fact_extraction.

## См. также

- [RAG-пайплайн](rag-pipeline.md) — детали поиска, чанкера и классификации
- [Конфигурация](configuration.md) — настройки в БД и переменные окружения
- [API](api.md) — карта HTTP-эндпоинтов
