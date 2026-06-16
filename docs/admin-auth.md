[← Конфигурация](configuration.md) · [Назад к README](../README.md) · [API →](api.md)

# Доступ и админка

Аутентификация на better-auth, инвайт-онли доступ, роли `user`/`admin` и админ-инструменты: настройки, модерация загрузок, управление пользователями.

## Аутентификация

- **Вход — email + пароль** (`lib/auth/`, better-auth + Drizzle-адаптер).
- **Самостоятельная регистрация и Google-вход отключены.** `middleware.ts` блокирует публичный sign-up; новые аккаунты — только по инвайту.
- **Роли:** `user` и `admin` (admin-плагин better-auth).
- **Защита маршрутов:** `middleware.ts` требует сессию для `/chat` и `/admin` (редирект на `/login?redirect=...`); доступ в `/admin` — только роли `admin`.

### Первый администратор

Бутстрапится из `.env` (`ADMIN_EMAIL` / `ADMIN_PASSWORD`) идемпотентным сидом:

```bash
make seed          # среди прочего создаёт/обновляет админа
make seed-admin    # только админ (пароль авторитетно из .env)
```

## Инвайты

Аккаунты заводятся одноразовыми инвайтами (таблица `invites`):

1. Админ в `/admin/users` создаёт инвайт (email + роль) → токен.
2. Пользователь открывает `/register` с токеном, задаёт пароль.
3. Приём инвайта (`acceptInvite`) — атомарный claim через `auth.api.signUpEmail` in-process, в обход закрытой публичной регистрации.

Инвайт привязан к email, имеет срок жизни и одноразовый (`usedAt` / `usedByUserId`). Управление — `lib/invites/` и `POST /api/admin/invites`.

## Админ-страницы

| Страница | Что делает |
|----------|-----------|
| `/admin/settings` | Модели, промпты, ключ OpenRouter (маска + «Проверить ключ») — применяется без рестарта |
| `/admin/moderation` | Очередь загрузок: предпросмотр, approve / reject |
| `/admin/users` | Список пользователей и инвайтов, создание/отзыв инвайтов |

## Настройки (`/admin/settings`)

Редактирует таблицу `settings` (см. [Конфигурацию](configuration.md)):

- **Ключ OpenRouter** — вводится здесь, шифруется AES-256-GCM, в UI маскируется; «Проверить ключ» дёргает OpenRouter.
- **Модели** — `chat_model`, `classification_model` (поле `embedding_model` — readonly, размерность жёстко 2000).
- **Промпты** — системный, классификации, доклассификации, заголовка чата.
- **`chunk_size`** — лимит чанка.

Изменения кэшируются в памяти с инвалидацией — рестарт не нужен.

## Модерация загрузок

Пользователь грузит doc/docx на `/upload`; документ проходит статусы:

```
pending ──approve──▶ indexing ──▶ indexed
   │                                  │
   └────reject(причина)──▶ rejected   └─(ошибка)─▶ failed
```

- **pending** — загружен, ждёт админа (`/admin/moderation`).
- **approve** → `enqueueIndexing` (pg-boss) → воркер индексирует → `indexed` или `failed`.
- **reject** — с причиной; пользователь видит её на `/upload`.

Логика — `lib/moderation/` и `lib/uploads/`; индексацией занимается [воркер](rag-pipeline.md#индексация-документа).

## См. также

- [Конфигурация](configuration.md) — таблица `settings` и переменные auth
- [API](api.md) — эндпоинты `/api/admin/*`, `/api/invites/*`, `/api/uploads`
- [RAG-пайплайн](rag-pipeline.md) — что происходит после approve
