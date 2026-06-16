# Implementation Plan: Переписывание на TypeScript + Mastra (без Kafka)

Branch: refactor/typescript-mastra-rewrite
Created: 2026-06-12

## Settings
- Testing: yes (ключевые тесты, без полного покрытия)
- Logging: verbose (pino, DEBUG в dev, уровень через LOG_LEVEL)
- Docs: yes (/aif-docs после реализации)

## Контекст и решения

Текущая система: Go (rag — 222 файла, auth — 61 файл) + Genkit + Kafka (producer,
2 consumer'а, outbox-паттерн) + Python extractor + React/Vite front. Архитектура
переусложнена: converter-слой, one-method-per-file (86 файлов в repository),
DI-контейнер, 98 методов интерфейсов.

Целевая архитектура — **одно full-stack приложение `web/`** (фронт и бэк в одном):

| Было | Станет |
|------|--------|
| Go rag + Genkit (4 слоя, DI, converters) | Next.js 15 + Mastra v1 (agents/tools/workflows), embedded |
| Go auth-сервис (отдельная БД auth_db) | better-auth внутри web/ (credentials + Google, роли user/admin) |
| Kafka + outbox + producer + 2 consumers | pg-boss поверх существующей PostgreSQL + Mastra workflow |
| Genkit flows + compression/fact_extraction | Mastra Agent + Memory (PostgresStore) |
| React/Vite front (свой чат руками) | assistant-ui (треды, стриминг, вложения) в Next.js |
| Конфиг моделей/промптов в .env | Таблица settings + админ-UI (промпты, модели, ключ OpenRouter шифруется) |
| Ручная подкладка документов в storage/ | Загрузка doc/docx в UI → модерация админом → индексация |
| Python extractor (docx-корпус) | TS-порт чанкера в web/, перепарсинг корпуса через общий pg-boss пайплайн |
| Классификация доменов (cmd/classify, gemma) | Шаг пайплайна индексации, classification_model в настройках |

**Ключевые решения:**
- Режим модерации: **только админ** (без LLM-проверки). Статусы upload:
  pending → approved/rejected → indexing → indexed/failed.
- Очередь: **pg-boss** — ноль новой инфраструктуры, заменяет и Kafka, и outbox.
- Chat UI: **assistant-ui** — официальная интеграция с Mastra через AI SDK runtime
  (`useChatRuntime` + `handleChatStream` из @mastra/ai-sdk), на shadcn/ui, как текущий фронт.
- **Полный реврайт с нуля**: новая БД (`legal_agent_v2` в том же PostgreSQL) и чистая
  Drizzle-схема — без baseline, без миграции данных, пользователей и чатов.
  Старый код (rag/, auth/, front/, extractor/, etalon/) НЕ удаляется — остаётся
  в репозитории как референс для портирования и сверки.
- Корпус storage/documents (91 618 папок) — полностью docx (card.html не осталось),
  HTML-парсер НЕ портируется. **Полный перепарсинг docx новым TS-чанкером** через общий
  пайплайн (решение пользователя); готовые parsed.json не импортируются, используются
  только как фикстуры для тестов чанкера — Task 12.
- Доменная классификация обязательна: поиск фильтрует по доменам (EnableDomainFilter,
  tool-параметр domains, 20 слагов в промпте) — порт cmd/classify как шаг пайплайна (Task 11).
- НЕ портируем: reranking (выключен в Go), compression и fact_extraction (заменяет
  Mastra Memory; fact_extraction — мёртвый код), sparse_embedding и enriched_texts
  (deprecated), outbox и chunks-consumer (заменяет pg-boss).
- OpenRouter: провайдер AI SDK с динамическим резолвом ключа/моделей из настроек
  на каждый запрос (смена в админке без рестарта).
- Node etalon/ (скрейпер etalonline.by) — **вне скоупа**: скачивание новых документов
  редкое и ручное, HTML кладётся в storage/documents и индексируется новым пайплайном.
- Упрощения: без converter-слоя (Drizzle-типы + zod), без one-method-per-file,
  без DI-контейнера (фабрики/модули), вместо ~283 Go-файлов — компактный TS-проект.

## Commit Plan
- **Commit 1** (после задач 1-2): `chore(web): scaffold Next.js+Mastra app, Drizzle schema baseline`
- **Commit 2** (после задач 3-4): `feat(web): settings service (prompts/models/key) and better-auth`
- **Commit 3** (после задач 5-8): `feat(ai): Mastra legal agent, hybrid search tools, streaming chat API`
- **Commit 4** (после задач 9-13): `feat(ingest): docx upload, classification, corpus ingest, moderation`
- **Commit 5** (после задач 14-16): `feat(ui): assistant-ui chat, documents browser, admin settings`
- **Commit 6** (после задач 17-18): `test+chore: key tests, remove legacy services from compose`

## Tasks

### Phase 1: Фундамент
- [x] Task 1: Заскаффолдить Next.js + Mastra приложение в `web/`
      (Next.js 15 App Router, TS strict, Tailwind+shadcn/ui, assistant-ui,
      @mastra/core|pg|rag|ai-sdk, Drizzle, pg-boss, pino; сервис web в compose)
- [x] Task 2: Спроектировать схему БД в Drizzle с нуля (depends on 1)
      (новая БД legal_agent_v2: documents, chunks (content_text/full_text, подчанки),
      embeddings vector(2000) HNSW, articles, domains + seed 22 доменов,
      document_domains M:N, settings, uploads, рейтинг сообщений;
      БЕЗ deprecated: sparse_embedding, enriched_texts, outbox)
<!-- Commit checkpoint: tasks 1-2 -->

### Phase 2: Настройки и аутентификация
- [x] Task 3: Сервис настроек: промпты, модели, ключ OpenRouter из БД (depends on 2)
      (AES-256-GCM для ключа, кэш с инвалидацией, admin API, маскирование ключа;
      модели: chat_model, embedding_model, classification_model)
- [x] Task 4: better-auth: credentials + Google OAuth, роли user/admin (depends on 2)
      (middleware для /admin и /chat; без миграции — пользователи регистрируются заново)
<!-- Commit checkpoint: tasks 3-4 -->

### Phase 3: AI-ядро (Mastra)
- [x] Task 5: Ядро Mastra: инстанс, динамический OpenRouter-провайдер, PgStore (depends on 3)
- [x] Task 6: Портировать гибридный поиск (dense + FTS + RRF) как tools (depends on 2, 5)
      (порт из rag/internal/usecase/search + service/embedding: RRF k=60, веса 0.7/0.3,
      дедуп по article_id, score threshold 0.35, доменный фильтр с фолбэком на глобальный
      при <3 результатов, FTS plainto_tsquery('russian') по content_text, лимит 20/запрос,
      батч эмбеддингов ≤50 с query/document-инструкциями; reranking НЕ портировать;
      два tool: search_legal_documents (queries, domains) и document_structure (regnum);
      ссылки цитат /documents/{id}/articles/{aid}, фолбэк /documents/{id}/chunks/{cid})
- [x] Task 7: Легальный агент + Mastra Memory вместо compression/fact_extraction (depends on 5, 6)
      (динамические instructions/model из настроек; порт промпта из
      genkit/prompts/orchestrator_prompt.go, список доменов в промпт — из БД;
      maxTurns 5, temperature 0.0, maxTokens 12000)
- [x] Task 8: Chat API: handleChatStream + createUIMessageStreamResponse → assistant-ui,
      треды, рейтинг сообщений (null/true/false), генерация заголовка чата (depends on 4, 7)
<!-- Commit checkpoint: tasks 5-8 -->

### Phase 4: Загрузка, модерация, индексация
- [x] Task 9: Загрузка doc/docx: API + парсинг в markdown (mammoth) + страница /upload (depends on 2, 4)
- [x] Task 10: pg-boss + воркер: пайплайн индексации chunk → embed → store (depends on 5, 9)
      (Mastra workflow, отдельный процесс worker в compose, ретраи; заменяет Kafka+outbox;
      порт чанкера как общий модуль для загрузок и корпуса: chunker/markdown.py —
      article → chapter → paragraph fallback; text_splitter.py — семантическая разбивка
      статей >8192 токенов на подчанки is_sub_chunk; параметры из config.py;
      пропуск чанков >50k символов)
- [x] Task 11: Классификация документов по доменам как шаг пайплайна (depends on 3, 10)
      (порт cmd/classify: LLM с classification_model из настроек, промпт из
      prompts.GetClassifyDocumentPrompt, запись в document_domains;
      для кодексов >5 разделов — доклассификация по разделам)
- [x] Task 12: Bulk-инжест docx-корпуса: перепарсинг storage/documents (depends on 10, 11)
      (91 618 папок: document.docx + metadata.json; CLI-команда → общий пайплайн
      docx → markdown → чанкер → embed → classify; батчи, resume, прогресс;
      перед полным прогоном — сэмпл ~100 документов со сверкой числа чанков/статей
      со старой БД legal_agent и оценкой стоимости эмбеддингов)
- [x] Task 13: Админ-UI модерации: очередь pending, предпросмотр, approve/reject (depends on 9, 10)
<!-- Commit checkpoint: tasks 9-13 -->

### Phase 5: UI
- [x] Task 14: Chat UI на assistant-ui: треды, стриминг, цитаты, рейтинги (depends on 8)
- [x] Task 15: Портировать браузер документов (/documents...) на server components (depends on 2, 4)
      (список с пагинацией и фильтром по доменам, контент документа, статья/чанк —
      форматы ссылок согласованы с Task 6)
- [x] Task 16: Админ-UI настроек: модели, промпты, ключ OpenRouter + «Проверить ключ» (depends on 3, 4)
<!-- Commit checkpoint: tasks 14-16 -->

### Phase 6: Тесты и очистка
- [x] Task 17: Ключевые тесты (vitest): RRF, чанкер (фикстуры из parsed.json как эталон),
      docx-парсинг, шифрование ключа, интеграционный тест пайплайна индексации и модерации
      (depends on 8, 10, 12)
- [x] Task 18: Очистка compose: убрать kafka/producer/consumers/classify/rag/auth/front/extractor
      из docker-compose; каталоги старого кода НЕ удаляем — остаются как референс;
      обновить Makefile/Caddyfile/env_template (depends on 13-17)
<!-- Commit checkpoint: tasks 17-18 -->

## Чек-лист паритета (перед Task 18)
- [ ] Корпус (91 618 docx) переиндексирован новым пайплайном; число документов совпадает,
      число чанков/статей сопоставимо (новый чанкер — допустимы малые расхождения)
- [ ] Документы классифицированы по доменам, доменный фильтр работает в поиске и браузере
- [ ] Чат отвечает со стримингом, цитаты кликабельны и ведут на документы
- [ ] Гибридный поиск возвращает сопоставимые результаты (выборочно сравнить с Go-версией)
- [ ] Логин email+пароль и через Google работает (регистрация заново, без миграции)
- [ ] Загрузка docx → pending → approve админом → indexed, документ ищется в чате
- [ ] Reject с причиной виден пользователю на /upload
- [ ] Смена system_prompt/chat_model/ключа в админке применяется без рестарта
- [ ] Браузер документов: список, структура, статьи, чанки

## Заметки реализации (факт)
- **Next.js 16**, не 15: assistant-ui требует `useEffectEvent` (React 19.2), а бандл React в Next 15.5 его не содержит. Next 16 нативно бандлит React 19.2+. Код использует общие для 15/16 App Router API.
- **AI SDK v6** (`ai@6`, `@ai-sdk/provider@3`): Mastra 1.42 поддерживает v5/v6; стриминг агента — `streamVNext`/`handleChatStream`.
- **Чанкер vs старая БД — систематическая разница Δ-1** на документ: преамбульный чанк `article "0"` («Общая информация») в Python синтезировался из `card.html` (`card_metadata.main_text`), которого в docx-корпусе НЕ осталось. Принципиально невоспроизводимо; заголовок документа и так есть в каждом `full_text`. Тесты Task 17 сверяют чанки статей (article_number != "0") против parsed.json.
- **Bulk-инжест источник markdown**: `document.md` (готовый, с заголовками `#### Статья`), а не mammoth(docx) — mammoth не воспроизводит заголовки для неструктурированных документов. Sample-сверка: 20/20 в пределах ±10%, оценка ~200M токенов на корпус. Полный прогон — по команде `make ingest`.
- **Task 14**: история существующего треда загружается через `GET /api/chat/threads/:id/messages` (Mastra Memory `recall` → AIV6.UI) + history-адаптер `useAISDKRuntime` в chat-app.tsx. Закрыто при /aif-verify.

## Риски
- **Переиндексация корпуса** (Task 12): 91 618 документов — существенное время
  и стоимость эмбеддингов через OpenRouter; перед полным прогоном — оценка стоимости
  на сэмпле ~100 документов; батчинг ≤50, ретраи, resume по документам.
- **Расхождения TS-чанкера с Python-эталоном**: другая токенизация и markdown-конверсия
  сдвигают границы чанков — сверка на сэмпле со старой БД до полного прогона (Task 12),
  юнит-тесты чанкера против фикстур из parsed.json (Task 17).
- **.doc (старый формат)**: mammoth не читает; решение в Task 9 — libreoffice headless
  в контейнере или отклонять с просьбой сохранить как .docx.
- **Смена embedding_model в админке** делает старые эмбеддинги несовместимыми —
  предупреждение в UI (Task 16), переиндексация по кнопке вне скоупа.
