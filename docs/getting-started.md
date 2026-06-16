[Назад к README](../README.md) · [Архитектура →](architecture.md)

# Начало работы

Поднять AI Legal Agent локально: окружение, миграции, сидирование, загрузка корпуса.

## Требования

| Инструмент | Зачем |
|------------|-------|
| Docker + Docker Compose | Всё собирается и запускается в контейнерах |
| Аккаунт OpenRouter | LLM и эмбеддинги (ключ вводится в админке, не в `.env`) |
| Корпус `storage/documents` | ~91 618 docx-документов для индексации (опционально) |

Локальный Node.js не нужен — сборка и команды идут через `docker compose` (см. `Makefile`).

## 1. Настройка окружения

```bash
cp env_template .env
```

Заполните секреты в `.env` (без них web и worker не стартуют корректно):

```bash
SETTINGS_ENCRYPTION_KEY=$(openssl rand -hex 32)   # AES-256-GCM для ключа OpenRouter в БД
BETTER_AUTH_SECRET=$(openssl rand -hex 32)         # подпись сессий better-auth
BETTER_AUTH_URL=http://localhost:3000              # должен совпадать с хостом:портом web
ADMIN_EMAIL=admin@example.com                      # первый администратор
ADMIN_PASSWORD=change-me                            # пароль админа (авторитетно из .env)
```

Полный список переменных и настроек из БД — в [Конфигурации](configuration.md).

## 2. Запуск сервисов

Общий postgres и Caddy живут в [docker-server](deployment.md) — сначала поднимите его (`./up.sh` создаёт сети `edge`/`shared-db` и postgres) и заведите БД проекта (`./add-db.sh legal_agent_v2 legal_agent`).

```bash
make up        # docker compose up --build web + worker
```

`make up` поднимает два контейнера проекта: `web` (Next.js 16) и `worker` (pg-boss индексация); они подключаются к общему postgres из docker-server.

## 3. Миграции и сидирование

```bash
make migrate   # Drizzle-миграции → БД legal_agent_v2
make seed      # домены (20 слагов) + дефолтные настройки + админ из .env
```

`make seed` выполняет три шага: `seed.ts` (домены), `seed-defaults.ts` (промпты/модели по умолчанию) и `seed-admin.ts` (создаёт/обновляет администратора из `ADMIN_EMAIL`/`ADMIN_PASSWORD`).

## 4. Первый вход и ключ OpenRouter

1. Откройте **http://localhost:3000** и войдите под `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
2. Зайдите в `/admin/settings`, вставьте **ключ OpenRouter** и нажмите «Проверить ключ».
3. При необходимости поменяйте модели (chat / classification) и промпты — применяется без рестарта.

Ключ хранится только в БД (зашифрован AES-256-GCM), в `.env` его нет. Подробнее — [Доступ и админка](admin-auth.md).

## 5. Загрузка корпуса (опционально)

```bash
make ingest-sample N=100   # сухой прогон: счёт чанков + оценка стоимости эмбеддингов
make ingest                # РЕАЛЬНАЯ индексация корпуса (время и деньги!)
```

Bulk-инжест читает `storage/documents/*` (`document.md` + `metadata.json`), чанкует, считает эмбеддинги, классифицирует по доменам. Поддерживает `LIMIT`, `OFFSET`, `CONCURRENCY` и resume по `regnum`. Детали — [RAG-пайплайн](rag-pipeline.md).

## Проверка работоспособности

```bash
make ps        # статус контейнеров (web/worker — running)
make logs      # логи web + worker
```

Признаки успешного старта:
- `/login` открывается, вход админом проходит;
- в `/admin/settings` «Проверить ключ» возвращает успех;
- после `make ingest` документы видны в `/documents` и находятся в чате с кликабельными цитатами.

## Дальнейшие шаги

- Пригласите пользователей одноразовыми инвайтами из `/admin/users` — [Доступ и админка](admin-auth.md).
- Разберитесь, как устроен поиск и индексация — [RAG-пайплайн](rag-pipeline.md).
- Выкатывайте в production внутри docker-server (общий Caddy + postgres) — [Развёртывание](deployment.md).

## См. также

- [Конфигурация](configuration.md) — переменные окружения и настройки в БД
- [Архитектура](architecture.md) — как устроено приложение `web/`
- [Развёртывание](deployment.md) — production-запуск
