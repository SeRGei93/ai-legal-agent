# AI Legal Agent — Makefile (стек: Next.js 16 + Mastra, БД legal_agent_v2)

ifneq (,$(wildcard ./.env))
    include .env
    export
endif

.PHONY: help up up-prod down build rebuild logs ps migrate seed seed-admin ingest-sample ingest extract-meta db-backup db-restore etalon

GREEN := \033[0;32m
YELLOW := \033[1;33m
RED := \033[0;31m
NC := \033[0m

WEB_DB := $(or $(WEB_POSTGRES_DB),legal_agent_v2)

help: ## Список команд
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "$(GREEN)%-16s$(NC) %s\n", $$1, $$2}'

up: ## Запустить web + worker (postgres и Caddy — в docker-server, см. docs/deployment.md)
	docker compose up -d --build web worker

up-prod: ## Production: hardening + лимиты (postgres и Caddy — в docker-server)
	docker compose -f docker-compose.yaml -f docker-compose.prod.yaml up -d

down: ## Остановить всё
	docker compose down

build: ## Собрать образы web и worker
	docker compose build web worker

rebuild: ## Пересобрать web без кэша
	docker compose build --no-cache web worker

logs: ## Логи web + worker
	docker compose logs -f web worker

ps: ## Статус сервисов
	docker compose ps

migrate: ## Применить Drizzle-миграции к legal_agent_v2
	@echo "$(GREEN)Применение миграций...$(NC)"
	docker compose run --rm worker npx drizzle-kit migrate

seed: ## Сидировать домены, настройки, справочник моделей и админа (из ADMIN_EMAIL/ADMIN_PASSWORD)
	docker compose run --rm worker npx tsx src/lib/db/seed.ts
	docker compose run --rm worker npx tsx src/lib/settings/seed-defaults.ts
	docker compose run --rm worker npx tsx src/lib/models/seed-models.ts
	docker compose run --rm worker npx tsx src/lib/auth/seed-admin.ts

seed-admin: ## Создать/обновить администратора из .env (ADMIN_EMAIL/ADMIN_PASSWORD)
	docker compose run --rm worker npx tsx src/lib/auth/seed-admin.ts

ingest-sample: ## Сухой прогон bulk-инжеста (сэмпл + оценка стоимости). N=100 PRICE=0.02
	docker compose run --rm worker npx tsx src/cli/ingest-corpus.ts --sample $(or $(N),100) $(if $(PRICE),--price $(PRICE),)

ingest: ## РЕАЛЬНАЯ индексация корпуса (ДОРОГО). CONCURRENCY=4 LIMIT= OFFSET=
	@echo "$(RED)ВНИМАНИЕ: реальная индексация ~91k документов — время и стоимость эмбеддингов!$(NC)"
	docker compose run --rm worker npx tsx src/cli/ingest-corpus.ts --full --concurrency $(or $(CONCURRENCY),4) $(if $(LIMIT),--limit $(LIMIT),) $(if $(OFFSET),--offset $(OFFSET),)

extract-meta: ## Бэкфилл moderation.json по корпусу (LLM). CONCURRENCY=4 LIMIT= OFFSET= FORCE=1
	docker compose run --rm worker npx tsx src/cli/extract-meta-corpus.ts --concurrency $(or $(CONCURRENCY),4) $(if $(LIMIT),--limit $(LIMIT),) $(if $(OFFSET),--offset $(OFFSET),) $(if $(FORCE),--force,)

db-backup: ## Бекап БД legal_agent_v2 (общий postgres из docker-server)
	@mkdir -p backups
	@BACKUP_FILE=backups/db_backup_$$(date +%Y%m%d_%H%M%S).dump; \
	docker exec -i postgres pg_dump -U $(POSTGRES_USER) -d $(WEB_DB) -F c -f /tmp/backup.dump && \
	docker cp postgres:/tmp/backup.dump $$BACKUP_FILE && \
	docker exec -i postgres rm /tmp/backup.dump && \
	echo "$(GREEN)Бекап создан: $$BACKUP_FILE$(NC)"

db-restore: ## Восстановить БД из бекапа (FILE=путь)
	@if [ -z "$(FILE)" ]; then echo "$(RED)Укажите FILE=путь/к/бекапу$(NC)"; exit 1; fi
	@docker cp $(FILE) postgres:/tmp/restore.dump
	@docker exec -i postgres pg_restore -U $(POSTGRES_USER) -d $(WEB_DB) --clean --if-exists -v /tmp/restore.dump || true
	@docker exec -i postgres rm /tmp/restore.dump
	@echo "$(GREEN)База восстановлена из $(FILE)$(NC)"

etalon: ## Запустить скрейпер etalonline.by (профиль dev)
	docker compose --profile dev run --rm etalon
