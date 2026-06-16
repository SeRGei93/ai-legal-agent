# Architecture: Full-stack Next.js + Mastra (модульный монолит)

## Overview
После реврайта 2026 проект — **одно full-stack приложение `web/`** (фронт и бэк вместе)
на Next.js 16 App Router + Mastra v1. Тяжёлая индексация вынесена в отдельный процесс
`worker` поверх очереди pg-boss (та же PostgreSQL). Никаких микросервисов, Kafka, outbox,
DI-контейнера, converter-слоя и one-method-per-file — плоские модули и фабрики.

Старый Go/Python/React-стек (rag, auth, front, extractor) удалён. Рядом с `web/` остаётся
только `etalon/` — скрейпер etalonline.by (ручной запуск).

## Decision Rationale
- **Project type:** RAG-ассистент по законодательству (чат + индексация корпуса)
- **Tech stack:** Next.js 16, TypeScript strict, Mastra v1, Drizzle, pg-boss, PostgreSQL + pgvector
- **Key factor:** Go-версия (~283 файла, 4 слоя, DI, converters, 98 методов интерфейсов) была
  переусложнена. Один TS-проект с фронтом и бэком убирает межсервисные контракты, а pg-boss
  заменяет Kafka+outbox без новой инфраструктуры. Бизнес-логика поиска (hybrid + RRF) живёт
  в `mastra/`, сервисы данных — в `lib/`.

## Folder Structure
```
web/src/
├── app/                      # Presentation: Next.js App Router
│   ├── (login|register|chat|documents|upload)/  # страницы (server + client components)
│   ├── admin/                # settings · moderation · users
│   └── api/                  # API-роуты: chat · uploads · invites · admin/* · auth/[...all]
├── components/               # UI: chat/ · ui/ (shadcn/ui)
├── mastra/                   # AI-ядро
│   ├── index.ts              # инстанс Mastra (агенты, PostgresStore, логгер)
│   ├── agent.ts              # легальный агент (динамические model/instructions)
│   ├── provider.ts           # OpenRouter: резолв ключа/моделей из настроек, embed
│   ├── tools/                # search_legal_documents, document_structure
│   ├── search/               # dense + FTS + RRF
│   ├── chunker/              # markdown → чанки (статья/глава/абзац)
│   ├── classify/             # классификация по доменам
│   └── pipeline/             # indexDocument: chunk → embed → store → classify
├── lib/                      # сервисы данных и инфраструктуры
│   ├── db/                   # Drizzle: schema.ts, auth-schema.ts, seed.ts
│   ├── auth/                 # better-auth + seed-admin
│   ├── settings/             # AES-256-GCM, кэш, ключи, дефолты
│   ├── uploads/ · moderation/ · invites/   # загрузки, модерация, инвайты
│   └── queue/                # pg-boss singleton + enqueueIndexing
├── cli/ingest-corpus.ts      # bulk-инжест корпуса
├── worker/index.ts           # pg-boss listener (job index-document)
└── middleware.ts             # защита /chat и /admin, блок публичного sign-up
```

## Dependency Rules
Зависимости направлены к данным; слои не зеркалят Clean Architecture, но порядок такой:

```
app (pages/API)  →  mastra (AI) + lib (services)  →  db (Drizzle)  →  PostgreSQL
worker / cli     →  mastra/pipeline + lib          →  db           →  PostgreSQL
```

- `app/api/*` — тонкие хендлеры: валидируют вход (zod), вызывают `lib/` и `mastra/`, стримят ответ.
- `mastra/` — агент, инструменты, поиск, чанкер, классификация, пайплайн индексации.
- `lib/` — сервисы данных (db, auth, settings, uploads, moderation, invites, queue).
- `worker/` и `cli/` — переиспользуют `mastra/pipeline` и `lib/` напрямую, без HTTP.
- Конфигурация (модели, промпты, ключ) — из таблицы `settings` через `lib/settings` (кэш).

## Key Principles
1. **Модульный монолит.** Один деплой-артефакт `web/` + воркер; общая БД и общий код пайплайна.
2. **Фабрики вместо DI.** Зависимости создаются и передаются явно; нет контейнера и lifecycle-магии.
3. **Типы Drizzle + zod вместо converter-слоя.** Доменные структуры — это типы схемы; валидация — zod.
4. **Настройки в БД, не в env.** Промпты/модели/ключ OpenRouter — в `settings`, кэш с инвалидацией,
   смена без рестарта. В env — только инфраструктурные секреты.
5. **Очередь на pg-boss.** Индексация ставится в очередь и обрабатывается отдельным воркером;
   ретраи и resume встроены. Ноль новой инфраструктуры.
6. **Целочисленные ID и ссылки-цитаты.** documents/articles/chunks — integer PK; модель цитирует
   `/documents/{id}/articles/{aid}` (фолбэк `/chunks/{cid}`), не `etalonline.by`.

## Layer/Module Communication
- **app ↔ lib/mastra** — прямой импорт функций/фабрик (без межсервисных контрактов).
- **app → worker** — асинхронно через pg-boss (`enqueueIndexing`); воркер — отдельный процесс.
- **Память чата** — Mastra Memory на PostgresStore (lastMessages 20), общая с агентом.
- **Поиск** — агент вызывает tool `search_legal_documents`, тот идёт в `mastra/search` → SQL (pgvector + FTS).

## Anti-Patterns
- ❌ **Бизнес-логика в API-роуте.** Роут валидирует и делегирует в `lib/`/`mastra/`.
- ❌ **Ключ OpenRouter из env.** Только из `settings` (зашифрован); env-ключа нет.
- ❌ **Синхронная индексация в запросе.** Индексация — через pg-boss и воркер, не в HTTP-хендлере.
- ❌ **Возрождение слоёв Go-версии.** Не вводить DI-контейнер, converter-слой, one-method-per-file.
- ❌ **Хардкод размерности эмбеддингов.** Вектор — 2000d (Matryoshka, лимит pgvector HNSW), колонка `vector(2000)`.
- ❌ **Внешние ссылки в цитатах.** Только внутренние `/documents/...`.
