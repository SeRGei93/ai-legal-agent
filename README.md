# AI Legal Agent

> Правовой ИИ-ассистент для поиска и анализа белорусского законодательства.

RAG-система для ответов на юридические вопросы с цитированием источников. Гибридный поиск (вектор + полнотекст), классификация по областям права, потоковый чат и кликабельные ссылки на статьи. Один full-stack TypeScript-сервис на **Next.js 16 + Mastra**.

## Быстрый старт

Общий postgres и Caddy — в [docker-server](docs/deployment.md); сначала подними его (`./up.sh`) и заведи БД (`./add-db.sh legal_agent_v2 legal_agent`).

```bash
cp env_template .env          # заполнить секреты + учётку БД из add-db.sh (см. ниже)
make up                       # web + worker (docker compose)
make migrate                  # применить Drizzle-миграции к legal_agent_v2
make seed                     # домены, дефолтные настройки, админ из .env
```

Откройте http://localhost:3000 → войдите под `ADMIN_EMAIL`/`ADMIN_PASSWORD` → в `/admin/settings` вставьте ключ OpenRouter → загрузите корпус командой `make ingest`.

В `.env` обязательно задайте секреты:

```bash
SETTINGS_ENCRYPTION_KEY=$(openssl rand -hex 32)   # AES-256-GCM для ключа OpenRouter
BETTER_AUTH_SECRET=$(openssl rand -hex 32)         # сессии better-auth
ADMIN_EMAIL=...                                     # первый администратор
ADMIN_PASSWORD=...
```

> Ключ OpenRouter в `.env` **не хранится** — он задаётся в админке и шифруется в БД.

## Ключевые возможности

- **Потоковый чат** — агент Mastra с памятью (PostgresStore), треды, рейтинги ответов, авто-заголовки; UI на assistant-ui.
- **Гибридный поиск** — dense-вектор (pgvector) + FTS (russian) с RRF-fusion, фильтр по областям права с фолбэком на глобальный.
- **Цитаты-ссылки** — ответы ссылаются на статьи (`/documents/{id}/articles/{aid}`), фолбэк на чанк.
- **Классификация** — LLM раскладывает документы по 20 областям права (по разделам для больших кодексов).
- **Загрузка и модерация** — пользователь грузит doc/docx → markdown → очередь админу → индексация.
- **Инвайт-онли доступ** — самостоятельная регистрация закрыта, аккаунты — по одноразовым инвайтам.
- **Настройки без рестарта** — модели, промпты и ключ OpenRouter правятся в админке и применяются на лету.

## Архитектура

```
                    ┌──────────────────────────┐
   браузер  ───────▶│  web (Next.js 16 + Mastra)│───▶ OpenRouter (LLM + embeddings)
 assistant-ui       │  агент · поиск · API      │
                    └────────────┬─────────────┘
                                 │ pg-boss (очередь)
                    ┌────────────▼─────────────┐
   docx-корпус ────▶│  worker (индексация)     │
                    │  chunk → embed → store   │
                    └────────────┬─────────────┘
                                 ▼
            общий PostgreSQL + pgvector (legal_agent_v2, docker-server)
```

## Команды Makefile

| Команда | Описание |
|---------|----------|
| `make up` | Поднять web + worker (postgres/Caddy — в docker-server) |
| `make up-prod` | Production: hardening + ресурсные лимиты |
| `make migrate` | Drizzle-миграции |
| `make seed` | Домены, дефолтные настройки, админ |
| `make ingest-sample` | Сухой прогон bulk-инжеста + оценка стоимости |
| `make ingest` | Реальная индексация корпуса (дорого) |
| `make db-backup` / `make db-restore FILE=...` | Бекап / восстановление БД |

## Структура проекта

```
ai-legal-agent/
├── web/         # Next.js 16 + Mastra — фронт и бэк в одном приложении
├── etalon/      # Скрейпер etalonline.by (профиль dev, ручной запуск)
├── storage/     # Корпус документов и загрузки пользователей
└── docker-compose*.yaml + Makefile   # web + worker (postgres/Caddy — в docker-server)
```

---

## Документация

| Раздел | Описание |
|--------|----------|
| [Начало работы](docs/getting-started.md) | Требования, установка, первый запуск, загрузка корпуса |
| [Архитектура](docs/architecture.md) | Структура `web/`, слои, поток данных |
| [RAG-пайплайн](docs/rag-pipeline.md) | Чанкер, гибридный поиск, классификация, эмбеддинги |
| [Конфигурация](docs/configuration.md) | Переменные окружения и настройки в БД |
| [Доступ и админка](docs/admin-auth.md) | Инвайт-онли auth, роли, настройки, модерация |
| [API](docs/api.md) | HTTP-эндпоинты: чат, загрузки, админка |
| [Развёртывание](docs/deployment.md) | Запуск внутри docker-server (общий Caddy + postgres), воркер, бекапы |

## Лицензия

Проприетарный проект.
