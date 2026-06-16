# AGENTS.md

> Project map for AI agents. Keep this file up-to-date as the project evolves.

## Project Overview
AI-powered legal assistant (RAG) for searching and answering questions about Belarusian
legislation. After the 2026 rewrite it is a **single full-stack TypeScript app in `web/`**
(Next.js 16 + Mastra v1) plus a separate indexing **worker**. The legacy Go/Kafka/React
microservices were removed; only the `etalon/` scraper remains alongside `web/`.

## Tech Stack
- **App:** Next.js 16 (App Router, server components) + TypeScript strict
- **AI Framework:** Mastra v1 (agents, tools, memory, PostgresStore)
- **LLM / Embeddings:** OpenRouter via AI SDK v6 (key & models resolved from DB settings)
- **Embedding model:** Qwen3-Embedding-8B, vectors truncated to 2000d (pgvector HNSW, Matryoshka)
- **Chat UI:** assistant-ui + shadcn/ui (Radix + Tailwind CSS 4)
- **Database:** PostgreSQL + pgvector, DB `legal_agent_v2` (shared postgres from docker-server, network `shared-db`)
- **ORM:** Drizzle ORM + drizzle-kit
- **Queue:** pg-boss (separate worker process; replaces Kafka + outbox)
- **Auth:** better-auth (email+password, roles user/admin, invite-only)
- **Doc parsing:** mammoth (docx → markdown), LibreOffice headless (.doc → .docx)
- **Logging:** pino · **Tests:** vitest · **Containers:** Docker Compose

## Project Structure
```
ai-legal-agent/
├── web/                         # Full-stack app (Next.js 16 + Mastra) — active code
│   ├── src/
│   │   ├── app/                 # App Router: pages + API routes
│   │   │   ├── (login|register|chat|documents|upload)/
│   │   │   ├── admin/           # settings · moderation · users
│   │   │   └── api/             # chat · uploads · invites · admin/* · auth/[...all]
│   │   ├── components/          # chat/ · ui/ (shadcn)
│   │   ├── mastra/              # AI core: agent · tools · search · chunker · classify · pipeline · provider
│   │   ├── lib/                 # services: db · auth · settings · uploads · moderation · invites · queue
│   │   ├── cli/                 # ingest-corpus.ts (bulk corpus ingest)
│   │   ├── worker/              # pg-boss indexing worker
│   │   └── middleware.ts        # protects /chat and /admin, blocks public sign-up
│   ├── drizzle/                 # SQL migrations (drizzle-kit)
│   └── Dockerfile               # multi-stage: deps → builder → runner | worker
├── etalon/                      # etalonline.by scraper (compose profile dev, manual)
├── storage/                     # documents corpus + user uploads
├── docker-compose.yaml          # web + worker (postgres/Caddy shared from docker-server)
├── docker-compose.override.yaml # dev host-port mapping for web
├── docker-compose.prod.yaml     # web/worker hardening + resource limits
└── Makefile                     # up · migrate · seed · ingest · db-backup
```

## Key Entry Points
| File | Purpose |
|------|---------|
| `web/src/app/api/chat/route.ts` | Streaming chat endpoint (Mastra agent) |
| `web/src/mastra/index.ts` | Mastra instance (agents, PostgresStore, logger) |
| `web/src/mastra/agent.ts` | Legal agent (dynamic model/instructions, tools, memory) |
| `web/src/mastra/pipeline/index.ts` | `indexDocument`: chunk → embed → store → classify |
| `web/src/worker/index.ts` | pg-boss worker (indexing jobs) |
| `web/src/cli/ingest-corpus.ts` | Bulk corpus ingest CLI |
| `web/src/lib/db/schema.ts` | Drizzle schema (documents, articles, chunks, embeddings, …) |
| `web/src/lib/settings/service.ts` | Settings (models/prompts/key) with encryption + cache |
| `Makefile` | Build & ops commands (`make up`, `make seed`, `make ingest`) |

## Documentation
| Document | Path | Description |
|----------|------|-------------|
| README | README.md | Project landing page |
| Getting Started | docs/getting-started.md | Setup, migrations, seeding, corpus ingest |
| Architecture | docs/architecture.md | `web/` structure, modules, data flow |
| RAG Pipeline | docs/rag-pipeline.md | Chunker, hybrid search, classification, embeddings |
| Configuration | docs/configuration.md | Env vars and DB settings |
| Access & Admin | docs/admin-auth.md | Invite-only auth, roles, settings, moderation |
| API | docs/api.md | HTTP endpoints reference |
| Deployment | docs/deployment.md | Runs inside docker-server (shared Caddy + postgres), worker, backups |

## AI Context Files
| File | Purpose |
|------|---------|
| AGENTS.md | This file — project structure map |
| CLAUDE.md | Project rules (Russian, docker-compose workflow) |
| .ai-factory/DESCRIPTION.md | Project specification and tech stack |
| .ai-factory/ARCHITECTURE.md | Architecture decisions and guidelines |
| .ai-factory/plans/ | Implementation plans (incl. the TS+Mastra rewrite) |
