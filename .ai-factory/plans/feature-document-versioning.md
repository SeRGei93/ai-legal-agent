# План: Темпоральное версионирование юридических документов

**Ветка:** `feature/document-versioning`
**Дата:** 2026-06-15
**Тип:** feature (архитектурное изменение модели данных)

## Цель

Сделать работу с документами строгой и темпорально корректной: один **Закон** (Work) хранит несколько **Редакций** (Versions) — действующую, будущую (вступает в силу позже) и прошлые (утратившие силу). Агент по умолчанию опирается ТОЛЬКО на действующую редакцию как на источник истины, предупреждает о грядущих изменениях и обращается к прошлым редакциям только по явному историческому запросу.

## Ключевые решения (из explore-сессии)

- **Схема — Вариант B (Work/Version split):** `documents` = Закон (identity, name, domains, флаг `repealed`); новая `document_versions` = редакция (`status`, `in_force_from/to`, `supersedes_id`); `document_texts` и `chunks` переезжают на `version_id`.
- **База пустая** → миграция без backfill/сохранения данных: обновить schema.ts, `drizzle-kit generate`, применить на чистой БД, seed, `make ingest`.
- **Статус редакции — явный enum** `current|upcoming|past`, проставляется **вручную админом** (не парсится автоматически, нет крона). Инвариант: максимум одна `current` на закон (частичный UNIQUE-индекс). Даты `in_force_*` — реальный тип `date`, метаданные для показа и будущего point-in-time.
- **Эмбеддинги — только для `current`** редакции. `upcoming`/`past` хранятся как `full_text` + chunks для FTS/просмотра, но `embedding = NULL`.
- **Дедуп переосмыслен:** тот же `contentHash` → reject (настоящий дубль); тот же `docNumber` → НЕ дубль, а кандидат в новую редакцию существующего закона (подсказка админу). `regnum` больше не выводится из имени файла — идентичность Work задаёт админ.
- **Поиск:** дефолт только `current`; параметр `scope` (current/upcoming/historical); каждый результат несёт `hasUpcomingVersion`/`upcomingFrom`.
- **URL/viewer:** `/documents/{workId}` показывает current; `?v={versionId}` — конкретная редакция + переключатель.
- **Вне scope (фаза 2):** point-in-time «как было на дату X», диффы между редакциями, авто-активация upcoming по крону. Модель данных их не блокирует.

## Settings

- **Тесты:** да (vitest, чистая логика валидации/переходов/обогащения — без БД).
- **Логирование:** стандартное (pino) — `info` на этапах пайплайна/модерации, `debug` на счётчиках/вызовах инструментов, `warn/error` на нарушениях инвариантов и сбоях. Без новых уровней.
- **Документация:** не обновляем (по правилам проекта).

## Целевая модель данных

```
documents (Закон/Work)            document_versions (Редакция)
  id, regnum UNIQUE, name           id, document_id→documents
  adoption_date, doc_number         version_label, status(current|upcoming|past)
  repealed, repealed_at             in_force_from date, in_force_to date
        │                           supersedes_id→self, amending_act, source_upload_id
        │                           UNIQUE(document_id) WHERE status='current'
        ├──< document_domains >── domains   (домены на уровне Work)
        │
        └──< document_versions ──1:1── document_texts (full_text, PK=version_id)
                     │
                     └──< chunks (version_id + document_id, embedding только у current)
```

## Tasks (фазы)

### Фаза 1 — Данные
- [x] 1. **Схема: разделить Work/Version + миграция** — `schema.ts`, drizzle-generate, чистый стейт + ре-ингест.

### Фаза 2 — Индексация
- [x] 2. **Версионный пайплайн индексации** (blocked by 1) — `mastra/pipeline/index.ts`, `promoteVersionToCurrent`. _(+ обновлён `classify` под версии)_
- [x] 3. **Очередь и воркер: версионный payload** (blocked by 2) — `lib/queue`, `worker`.
- [x] 11. **CLI bulk-ингест: Work + current версия** (blocked by 2) — `cli/ingest-corpus.ts`. _(+ хелпер `lib/versions/dates.ts` parseRuDate)_

### Фаза 3 — Поиск и агент
- [x] 4. **Поиск: дефолт current + scope + подсказки upcoming** (blocked by 1) — `mastra/search/sql.ts`, `index.ts`.
- [x] 5. **Инструменты агента: история редакций + версионный текст** (blocked by 4) — `tools`, `structure`, `tools/meta`, `keys`.
- [x] 6. **Промпт агента: правила работы с редакциями** (blocked by 5) — `mastra/prompts.ts`.

### Фаза 4 — Загрузка/модерация
- [x] 7. **Загрузка: строгий дедуп + детект существующего закона** (blocked by 1) — `lib/uploads/*`. _(+ `uploads.matchedWorkId`, миграция 0001)_
- [x] 8. **Модерация: ручное назначение редакции (сервис+API)** (blocked by 2,7) — `lib/moderation`, `api/admin/uploads/.../approve`. _(+ `versions/validate.ts`, роут `versions/[id]/promote`)_
- [x] 9. **Модерация UI: форма редакции при одобрении** (blocked by 8) — `admin/moderation/*`.

### Фаза 5 — Просмотр
- [x] 10. **Просмотрщик и список: переключатель редакций + статусы** (blocked by 1) — `lib/documents/queries.ts`, `documents/[id]`, `document-viewer.tsx`, `documents/page.tsx`.

### Фаза 6 — Тесты
- [x] 12. **Тесты vitest для версионности** (blocked by 1,2,4,8) — `web/test/dates.test.ts`, `web/test/versions-validate.test.ts`.

## Commit Plan (чекпоинты)

- **C1 (после 1):** `feat(db): work/version split schema + migration` — схема и миграция, чистый стейт.
- **C2 (после 2,3,11):** `feat(index): version-aware indexing pipeline, queue, CLI` — индексация по редакциям, эмбеддинг только current.
- **C3 (после 4,5,6):** `feat(agent): current-only search, version tools, prompt rules` — поиск/инструменты/промпт.
- **C4 (после 7,8,9):** `feat(moderation): strict dedup + manual version assignment UI` — загрузка/модерация.
- **C5 (после 10):** `feat(web): document version switcher + status badges` — просмотрщик/список.
- **C6 (после 12):** `test: versioning validation and search-hint units` — тесты.

## Риски и заметки

- **База пустая — backfill не нужен.** Миграция применяется на чистой БД: schema.ts → `drizzle-kit generate` → migrate → seed → `make ingest`. Никакого переноса данных и предосторожностей сброса.
- **FTS теперь обязан фильтровать по статусу:** dense уже отсекает не-current через `embedding IS NULL`, но FTS бьёт по всем chunks → без join по `document_versions.status` прошлые/будущие редакции «протекут» в выдачу. Критично.
- **Демоут прежней current:** при продвижении новой редакции — снять «текущесть», проставить `in_force_to`, обнулить эмбеддинги старой (`embedding = NULL`). Иначе в индексе окажутся две действующие редакции.
- **Активация upcoming:** пока ручная (админ жмёт «сделать действующей»). Авто-активация по дате — фаза 2 (крон), осознанно отложена т.к. конфликтует с «эмбеддинги только у current» (нужен ре-эмбеддинг в момент активации).

## Next steps

```
/aif-implement      # начать реализацию по задачам (с фазы 1)
/tasks              # посмотреть задачи и зависимости
```
