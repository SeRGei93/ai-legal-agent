# Plan

> Активного плана реализации сейчас нет. Последний крупный план — полный реврайт на
> TypeScript + Mastra — **выполнен** (июнь 2026).

## Текущий статус

- ✅ **Реврайт на TypeScript + Mastra завершён.** Полный план и задачи:
  [`plans/refactor-typescript-mastra-rewrite.md`](plans/refactor-typescript-mastra-rewrite.md).
- Архив старого Go-стека (интежер-ID, kafka, outbox) больше не релевантен — стек удалён.

## Идеи для следующих планов

Кандидаты (см. [ROADMAP.md](ROADMAP.md)):

- Полная индексация корпуса `make ingest` (~91 618 docx) с контролем стоимости.
- Переиндексация по кнопке при смене `embedding_model`.
- Автоматизация скрейпинга etalonline.by.

Новый план реализации создавайте в `.ai-factory/plans/` (`/aif-plan`).

## См. также

- [ROADMAP.md](ROADMAP.md) — вехи и дальнейшая работа
- [ARCHITECTURE.md](ARCHITECTURE.md) — архитектура текущего стека
