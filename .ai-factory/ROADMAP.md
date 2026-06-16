# Project Roadmap

> Состояние после полного реврайта на TypeScript + Mastra (июнь 2026). Старый Go/Kafka-стек
> и его аудит-roadmap (май 2026) больше не актуальны — закрыты самим реврайтом.

## Текущее состояние

- **Реврайт завершён.** Один full-stack-сервис `web/` (Next.js 16 + Mastra) + воркер pg-boss.
- **Легаси удалён.** rag/, auth/, front/, extractor/, Kafka, outbox убраны; остался `etalon/`.
- **БД** — `legal_agent_v2` (PostgreSQL 16 + pgvector), чистая Drizzle-схема.
- План реврайта (выполнен): [`plans/refactor-typescript-mastra-rewrite.md`](plans/refactor-typescript-mastra-rewrite.md).

## Завершённые вехи

| Веха | Дата |
|------|------|
| Скаффолд Next.js + Mastra, Drizzle-схема | 2026-06 |
| Настройки в БД (промпты/модели/ключ, шифрование) + better-auth, инвайт-онли | 2026-06 |
| Легальный агент, гибридный поиск (dense+FTS+RRF), стрим-чат | 2026-06 |
| Загрузка docx, классификация, bulk-инжест, модерация | 2026-06 |
| UI: assistant-ui, браузер документов, админ-настройки | 2026-06 |
| Ключевые тесты (vitest), очистка compose от легаси | 2026-06 |

Старые аудит-проблемы Go-стека (CORS, Kafka-надёжность, миграции, refresh-токены и т.п.)
сняты с повестки: соответствующий код удалён вместе со стеком.

## Дальнейшая работа

- [ ] **Полная индексация корпуса.** Прогнать `make ingest` по ~91 618 docx (ручной запуск:
      время и стоимость эмбеддингов; перед полным прогоном — `make ingest-sample`).
- [ ] **Переиндексация при смене embedding_model.** Сейчас смена делает старые векторы
      несовместимыми; кнопка переиндексации — вне текущего скоупа.
- [ ] **Этап скрейпинга.** `etalon/` остаётся ручным; автоматизация загрузки новых документов
      из etalonline.by — по необходимости.

## См. также

- [DESCRIPTION.md](DESCRIPTION.md) — спецификация и стек
- [ARCHITECTURE.md](ARCHITECTURE.md) — архитектура `web/`
- [plans/refactor-typescript-mastra-rewrite.md](plans/refactor-typescript-mastra-rewrite.md) — выполненный план реврайта
