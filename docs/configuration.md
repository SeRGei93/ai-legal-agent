[← RAG-пайплайн](rag-pipeline.md) · [Назад к README](../README.md) · [Доступ и админка →](admin-auth.md)

# Конфигурация

Два источника настроек: **`.env`** (инфраструктура и секреты бутстрапа) и **таблица `settings` в БД** (модели, промпты, ключ OpenRouter — правятся в админке без рестарта).

## Переменные окружения (`.env`)

Шаблон — `env_template`. Скопируйте в `.env` и заполните.

### Обязательные секреты

| Переменная | Описание |
|------------|----------|
| `SETTINGS_ENCRYPTION_KEY` | Ключ AES-256-GCM для шифрования ключа OpenRouter в БД. `openssl rand -hex 32` |
| `BETTER_AUTH_SECRET` | Подпись сессий better-auth. `openssl rand -hex 32` |
| `BETTER_AUTH_URL` | Базовый URL приложения; должен совпадать с хостом:портом web (`http://localhost:3000`) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Первый администратор (бутстрап через `make seed` / `make seed-admin`) |

### База данных

Общий postgres — в [docker-server](../docs/deployment.md) (сеть `shared-db`). БД и выделенного пользователя заводит его `./add-db.sh legal_agent_v2 legal_agent`.

| Переменная | Дефолт | Описание |
|------------|--------|----------|
| `POSTGRES_HOST` / `POSTGRES_PORT` | `postgres` / `5432` | Имя контейнера общего postgres и его внутренний порт |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` | — | Выделенная учётка из `add-db.sh` |
| `WEB_POSTGRES_DB` | `legal_agent_v2` | БД приложения (web + worker) |

`DATABASE_URL` приложение получает в compose, собранным из `POSTGRES_*` + `WEB_POSTGRES_DB`.

### Web и воркер

| Переменная | Дефолт | Описание |
|------------|--------|----------|
| `WEB_HOST_PORT` | `3000` | Проброс порта web на хост (dev, `docker-compose.override.yaml`) |
| `LOG_LEVEL` | `info` | Уровень логов pino |
| `OPENROUTER_BASE_URL` | `https://openrouter.ai/api/v1` | Базовый URL OpenRouter (ключ — только в БД!) |
| `WORKER_CONCURRENCY` | `2` | Параллелизм воркера индексации |

> Домен и TLS настраиваются в docker-server (`./add-site.sh <домен> legal-agent-web:3000`), а не через переменные этого проекта.

### Скрейпер etalon (профиль dev)

| Переменная | Описание |
|------------|----------|
| `ETALON_USER` / `ETALON_PASSWORD` | Учётка etalonline.by для скрейпера |

### Опциональные (есть дефолты в коде)

| Переменная | Дефолт | Описание |
|------------|--------|----------|
| `DOCUMENTS_PATH` | `../storage/documents` | Путь к корпусу |
| `UPLOADS_PATH` | `../storage/uploads` | Путь к загрузкам пользователей |
| `DB_POOL_MAX` | `10` | Размер пула соединений |
| `SEARCH_USE_HYBRID` | `true` | Включить гибридный поиск (иначе только dense) |
| `EMBEDDING_QUERY_INSTRUCTION` | — | Инструкция-префикс для эмбеддинга запроса |
| `EMBEDDING_DOCUMENT_INSTRUCTION` | — | Инструкция-префикс для эмбеддинга документа |
| `OLD_DATABASE_URL` | — | Старая БД `legal_agent` для сверки при `--sample` инжесте |

> **Ключ OpenRouter в `.env` не задаётся.** Он вводится в `/admin/settings`, шифруется `SETTINGS_ENCRYPTION_KEY` и хранится в БД.

## Настройки в БД (таблица `settings`)

Правятся в `/admin/settings`, кэшируются в памяти с инвалидацией, применяются без рестарта. Сидируются дефолтами через `make seed`.

| Ключ | Шифр. | Описание |
|------|:-----:|----------|
| `openrouter_api_key` | ✅ | Ключ OpenRouter (маскируется в UI, кнопка «Проверить ключ») |
| `chat_model` | — | Модель чат-агента |
| `classification_model` | — | Модель классификации документов |
| `embedding_model` | — | Модель эмбеддингов (**readonly** — размерность жёстко 2000) |
| `chunk_size` | — | Лимит чанка в символах (дефолт 3000) |
| `system_prompt` | — | Системный промпт легального агента |
| `classify_document_prompt` | — | Промпт классификации документа |
| `classify_sections_prompt` | — | Промпт доклассификации по разделам |
| `title_prompt` | — | Промпт генерации заголовка чата |

## См. также

- [Начало работы](getting-started.md) — где эти переменные применяются
- [Доступ и админка](admin-auth.md) — как редактировать настройки и ключ
- [Развёртывание](deployment.md) — prod-конфигурация
