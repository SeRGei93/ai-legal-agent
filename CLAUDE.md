# Правила проекта AI Legal Agent

## Общие правила
- Используй русский язык для ответов
- Не пиши документацию (.md файлы) пока не просят
- Не пиши отчеты (.md файлы) пока не просят
- Установка зависимостей, сборка — через docker compose
- Все документы хранятся в storage/documents

## Архитектура RAG сервиса (Go)

### Слои (строгий порядок зависимостей)
```
model → repository (через converter) → service → usecase → genkit/flows (API)
```

### Правила создания новой модели

1. Доменная модель в `internal/model/` — `uuid.UUID` для ID
2. Модель репозитория в `internal/repository/model/` — `string` для UUID
3. Конвертер в `internal/repository/converter/` — две функции (Model↔Repository)
4. Интерфейс репозитория в `internal/repository/repository.go`
5. Реализация в `internal/repository/{entity}/`:
   - `repository.go` — структура + конструктор
   - Каждый метод — отдельный файл (`create.go`, `get.go` и т.д.)
6. Интерфейс сервиса в `internal/service/service.go`
7. Реализация в `internal/service/{entity}/`:
   - Аналогично репозиторию — каждый метод в отдельном файле
8. Конвертеры всегда используются при работе с репозиторием
9. Валидация и бизнес-логика — в сервисе, работа с БД — в репозитории

### DI Container
- `internal/di/container.go` — все зависимости
- `providers.go` — репозитории
- `services.go` — сервисы
- `usecases.go` — use cases

## Правила парсинга юридических документов

### Структура документов
- Папки в `storage/documents/`, формат HTML
- `card.html` — карточка документа с метаданными
- Второй HTML — основной текст документа

### Извлечение
- **regnum** — регистрационный номер из карточки
- Текст из `#userContent .maintable`, исключая "Междокументные связи"
- Разбивка на статьи по `p.article` + `p.newncpi`
- Иерархия: Разделы → Главы → Статьи

### Векторизация
- Размерность векторов 2000 (pgvector HNSW лимит, Qwen3 Matryoshka)
- Модель из `.env` EMBEDDING_MODEL
- Эмбеддинги генерируются через OpenRouter API

## Build Commands
- postgres и Caddy — общие, в docker-server (`/Users/serg/GolandProjects/docker-server`); подними его `./up.sh`, заведи БД `./add-db.sh legal_agent_v2 legal_agent`
- `make up` — web + worker (dev)
- `make up-prod` — web + worker с hardening + ресурсными лимитами
- `make migrate` / `make seed` — миграции и сидирование
- `docker compose up -d --build <service>` — пересборка конкретного сервиса
