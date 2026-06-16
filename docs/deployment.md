[← API](api.md) · [Назад к README](../README.md)

# Развёртывание

Проект больше **не поднимает свои postgres и Caddy** — они общие и живут в
[`docker-server`](/Users/serg/GolandProjects/docker-server) (edge-прокси на одном
сервере для нескольких проектов). AI Legal Agent даёт только два контейнера —
`web` и `worker` — и подключается к общим сетям docker-server.

```
            :80 / :443
                │
          ┌─────▼──────┐
          │   Caddy    │  docker-server: TLS + маршрутизация по домену
          └─────┬──────┘
          edge  │                       (общая публичная сеть)
       ┌────────▼─────────┐
       │ legal-agent-web  │  Next.js 16 (порт 3000, наружу не публикуется)
       └───┬──────────┬───┘
 shared-db │          │ default
       ┌───▼───────┐  │
       │ postgres  │  └── legal-agent-worker (pg-boss индексация)
       │ pgvector  │       └── shared-db ──┘
       └───────────┘  docker-server: общий postgres, портов наружу нет
```

- **`edge`** — публичная маршрутная сеть Caddy ↔ бэкенды. На неё садится только `web`.
- **`shared-db`** — приватная сеть к общему postgres. На неё садятся `web` и `worker`.
- Обе сети создаёт `docker-server/up.sh`, в нашем compose они `external: true`.

## Сервисы проекта

| Сервис | Образ / сборка | Сети | Роль |
|--------|----------------|------|------|
| `web` (контейнер `legal-agent-web`) | `web/Dockerfile` target `runner` | default, edge, shared-db | Next.js 16 (standalone), порт 3000 |
| `worker` (контейнер `legal-agent-worker`) | `web/Dockerfile` target `worker` | default, shared-db | pg-boss индексация (`tsx src/worker/index.ts`) |
| `etalon` (профиль dev) | `etalon/Dockerfile` | default | Скрейпер etalonline.by, ручной запуск |

Образ `web` собирается многостадийно (`deps → builder → runner | worker`).
В рантайм-стадии ставится `libreoffice-writer-nogui` — для конвертации старых
`.doc` → `.docx` при загрузке.

Postgres (`pgvector/pgvector`, PostgreSQL 18) и Caddy (`caddy:2-alpine`) —
**в docker-server**, не в этом репозитории.

## Предпосылки на сервере

docker-server должен быть поднят — он создаёт сети и общий postgres:

```bash
cd /Users/serg/GolandProjects/docker-server
./up.sh          # создаёт сети edge + shared-db, поднимает Caddy и postgres
```

## Развёртывание проекта

1. **Положить проект** в `docker-server/projects/ai-legal-agent/` (или симлинком).
   Папка `projects/` в docker-server не версионируется — это нормально.

2. **Завести БД и выделенного пользователя** в общем postgres (идемпотентно,
   включает расширение `vector`):

   ```bash
   cd /Users/serg/GolandProjects/docker-server
   ./add-db.sh legal_agent_v2 legal_agent     # пароль сгенерируется и напечатается один раз
   ```

   Скопируйте напечатанный пароль — он понадобится в `.env`.

3. **Заполнить `.env`** проекта (`cp env_template .env`):

   ```bash
   POSTGRES_HOST=postgres                 # имя контейнера общего postgres
   POSTGRES_PORT=5432                     # внутренний порт (наружу не публикуется)
   POSTGRES_USER=legal_agent              # пользователь из add-db.sh
   POSTGRES_PASSWORD=<из add-db.sh>       # его пароль
   WEB_POSTGRES_DB=legal_agent_v2
   SETTINGS_ENCRYPTION_KEY=$(openssl rand -hex 32)
   BETTER_AUTH_SECRET=$(openssl rand -hex 32)
   BETTER_AUTH_URL=https://<домен>        # публичный https-домен
   ADMIN_EMAIL=...  ADMIN_PASSWORD=...
   ```

4. **Миграции и сидирование** (выполняются контейнером `worker`, он уже в shared-db):

   ```bash
   make migrate   # Drizzle-миграции → legal_agent_v2
   make seed      # домены, настройки, справочник моделей, админ из .env
   ```

5. **Поднять сервисы** (hardening + ресурсные лимиты):

   ```bash
   make up-prod   # docker compose -f docker-compose.yaml -f docker-compose.prod.yaml up -d
   ```

   `make up-prod` собирает и запускает `web` + `worker`, подключает их к
   `edge`/`shared-db`. Своих postgres/Caddy не поднимает.

6. **Привязать домен** в общем Caddy (docker-server проверит, что контейнер в
   сети `edge` и порт отвечает, добавит блок и перечитает конфиг):

   ```bash
   cd /Users/serg/GolandProjects/docker-server
   ./add-site.sh <домен> legal-agent-web:3000
   ```

   Цель reverse_proxy — `container_name` бэкенда (`legal-agent-web`) и порт
   **внутри** контейнера (`3000`). Имя контейнера и домен должны быть уникальны
   по серверу (на `edge` они общие для всех проектов); внутренний порт `3000`
   изолирован в контейнере и ни с чем не конфликтует.

   `add-site.sh` пишет голый блок `reverse_proxy` — этого достаточно (по
   умолчанию Caddy сразу флашит SSE-стримы и не лимитирует тело запроса).
   Опционально дополните блок в `docker-server/Caddyfile` под стриминг чата и
   загрузку docx, затем `docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile`:

   ```
   <домен> {
       request_body { max_size 25MB }            # лимит на загрузку docx
       reverse_proxy legal-agent-web:3000 {
           transport http { read_timeout 360s }  # длинные LLM-стримы чата
       }
   }
   ```

## Dev

Локально docker-server тоже должен быть поднят (`./up.sh`) — он даёт сети и postgres.

```bash
make up        # docker compose up --build web + worker (postgres/Caddy — из docker-server)
make migrate   # миграции
make seed      # домены, настройки, админ
make logs      # логи web + worker
make ps        # статус
make down      # остановить web + worker (общий postgres продолжает работать)
```

В dev `docker-compose.override.yaml` пробрасывает порт web на хост
(`WEB_HOST_PORT`, дефолт 3000) — открывайте `http://localhost:<WEB_HOST_PORT>`
без Caddy. На сервере override не нужен — запускайте `make up-prod` (или
`docker compose -f docker-compose.yaml up -d`).

## Индексация в проде

Воркер (`restart: unless-stopped`) слушает очередь pg-boss и индексирует
одобренные загрузки. Параллелизм — `WORKER_CONCURRENCY`. Bulk-инжест корпуса
запускается вручную:

```bash
make ingest-sample N=100   # оценка стоимости перед полным прогоном
make ingest CONCURRENCY=4  # полная индексация (дорого по времени и эмбеддингам)
```

## Бекапы

Логический дамп БД проекта (работает напрямую с общим контейнером `postgres`):

```bash
make db-backup                       # дамп legal_agent_v2 → backups/db_backup_<ts>.dump
make db-restore FILE=backups/...dump # восстановление (--clean --if-exists)
```

Физические данные общего postgres лежат в `docker-server/storage/pg` и входят в
бэкап storage docker-server (`tar czf … docker-server/storage`).

## Чек-лист перед prod

- [ ] docker-server поднят (`./up.sh`): сети `edge`/`shared-db` и общий postgres работают.
- [ ] БД и пользователь заведены (`./add-db.sh legal_agent_v2 legal_agent`), пароль — в `.env`.
- [ ] Секреты в `.env` сгенерированы (`openssl rand -hex 32`), не дефолтные.
- [ ] `BETTER_AUTH_URL` указывает на публичный https-домен.
- [ ] `make migrate` и `make seed` выполнены.
- [ ] `make up-prod` поднял `web` + `worker`.
- [ ] Домен привязан: `./add-site.sh <домен> legal-agent-web:3000`, DNS резолвится на сервер, порты 80/443 открыты.
- [ ] Ключ OpenRouter введён в `/admin/settings`, «Проверить ключ» проходит.
- [ ] Настроен бекап БД (cron `make db-backup`).
- [ ] Каталог `storage/documents` смонтирован, если нужен корпус.

## См. также

- [Конфигурация](configuration.md) — переменные окружения и настройки в БД
- [Начало работы](getting-started.md) — первичная установка
- [Доступ и админка](admin-auth.md) — настройка ключа и пользователей
- [`docker-server/README.md`](/Users/serg/GolandProjects/docker-server/README.md) — общий Caddy + postgres, `up.sh`/`add-db.sh`/`add-site.sh`
