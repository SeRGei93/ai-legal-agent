[← Доступ и админка](admin-auth.md) · [Назад к README](../README.md) · [Развёртывание →](deployment.md)

# API

HTTP-эндпоинты Next.js App Router (`web/src/app/api/`). Доступ под сессией better-auth; маршруты `/api/admin/*` требуют роль `admin`. Идентификаторы документов/статей/чанков — целочисленные.

## Аутентификация

| Метод | Путь | Описание |
|-------|------|----------|
| `GET` `POST` | `/api/auth/[...all]` | Catch-all better-auth: sign-in, sign-out, сессия (публичный sign-up заблокирован в `middleware.ts`) |

## Чат

Требуют сессию.

| Метод | Путь | Описание |
|-------|------|----------|
| `POST` | `/api/chat` | Потоковый ответ агента (SSE через `handleChatStream`) |
| `GET` | `/api/chat/threads` | Список тредов пользователя |
| `GET` | `/api/chat/threads/{threadId}/messages` | История сообщений треда (Mastra Memory) |
| `DELETE` | `/api/chat/threads/{threadId}` | Удалить тред |
| `POST` | `/api/chat/threads/{threadId}/title` | Сгенерировать заголовок треда |
| `GET` `POST` | `/api/chat/messages/{messageId}/rating` | Получить / поставить рейтинг ответа (`true` / `false` / `null`) |

## Загрузки

Требуют сессию.

| Метод | Путь | Описание |
|-------|------|----------|
| `POST` | `/api/uploads` | Загрузить doc/docx (→ markdown, статус `pending`) |
| `GET` | `/api/uploads` | Свои загрузки и их статусы |

## Инвайты

| Метод | Путь | Описание |
|-------|------|----------|
| `GET` | `/api/invites/{token}` | Валидация токена инвайта (для `/register`) |
| `POST` | `/api/invites/accept` | Принять инвайт и создать аккаунт |

## Админка

Требуют роль `admin`.

| Метод | Путь | Описание |
|-------|------|----------|
| `GET` `POST` | `/api/admin/invites` | Список / создать инвайт |
| `DELETE` | `/api/admin/invites/{id}` | Отозвать инвайт |
| `GET` | `/api/admin/uploads` | Очередь модерации (по статусу) |
| `POST` | `/api/admin/uploads/{id}/approve` | Одобрить → поставить в очередь индексации |
| `POST` | `/api/admin/uploads/{id}/reject` | Отклонить с причиной |
| `GET` | `/api/admin/users` | Список пользователей |
| `PATCH` `DELETE` | `/api/admin/users/{id}` | Изменить роль / удалить пользователя |
| `GET` `PUT` | `/api/admin/settings` | Настройки (маскированные) / сохранить |
| `POST` | `/api/admin/settings/test-key` | Проверить ключ OpenRouter |

## Цитаты (страницы, не API)

Ссылки в ответах агента ведут на server-component страницы документов:

| Путь | Описание |
|------|----------|
| `/documents/{id}/articles/{articleId}` | Статья (основной формат цитаты) |
| `/documents/{id}/chunks/{chunkId}` | Чанк (фолбэк, если у документа нет статей) |

## См. также

- [Доступ и админка](admin-auth.md) — кто имеет доступ к каким эндпоинтам
- [RAG-пайплайн](rag-pipeline.md) — что делает `/api/chat` под капотом
- [Архитектура](architecture.md) — где лежат роуты
