# Project: AI Legal Agent

## Overview
AI-powered legal assistant for searching, analyzing, and answering questions about legal documents (Belarusian legislation). Implements RAG (Retrieval-Augmented Generation) pipeline with hybrid search, domain classification, and streaming chat interface.

Full rewrite (2026): single full-stack TypeScript app in `web/` replaced the Go/Kafka microservices stack. The legacy services (`rag/`, `auth/`, `front/`, `extractor/`) were removed after the rewrite. Only `etalon/` (the etalonline.by scraper/parser) remains alongside `web/`; the document corpus and chunker test fixtures live in `storage/documents`.

## Core Features
- Streaming chat with legal agent (Mastra Agent + Memory, assistant-ui frontend), thread list, message ratings, auto-generated titles
- Hybrid search tools: dense vector search (pgvector) + FTS (russian) with RRF fusion, domain filter with global fallback
- Citations as internal links: `/documents/{id}/articles/{aid}` (fallback `/documents/{id}/chunks/{cid}`)
- Document upload (doc/docx → markdown via mammoth/LibreOffice) with admin moderation (pending → approved/rejected → indexing → indexed/failed)
- Indexing pipeline via pg-boss queue + worker process: chunk → embed → store → classify
- Domain classification via LLM (20 domains, section-level reclassification for codes with >5 sections)
- Bulk corpus ingest CLI (`make ingest`): 91,618 docx documents, batches, resume, cost estimation on sample
- Admin settings UI: models, prompts, OpenRouter key (encrypted, maskable, testable) — applied without restart
- Auth: better-auth (email+password, Google OAuth), roles user/admin, route protection middleware

## Tech Stack
- **App:** Next.js 16 (App Router, server components) + TypeScript strict, single `web/` app
- **AI Framework:** Mastra v1 (agents, tools, memory, PostgresStore)
- **LLM/Embeddings:** OpenRouter via AI SDK v6 (`@openrouter/ai-sdk-provider`), dynamic key/model resolution from DB settings
- **Embedding Model:** Qwen3-Embedding-8B, vectors truncated to 2000d (pgvector HNSW limit, Matryoshka)
- **Chat UI:** assistant-ui (`@assistant-ui/react` + `@assistant-ui/react-ai-sdk`), shadcn/ui (Radix + Tailwind CSS 4)
- **Database:** PostgreSQL 16 + pgvector, database `legal_agent_v2` (old `legal_agent`, `auth_db` kept as reference)
- **ORM/Migrations:** Drizzle ORM + drizzle-kit
- **Queue:** pg-boss (replaces Kafka + outbox), separate worker process
- **Auth:** better-auth with Drizzle adapter
- **Document parsing:** mammoth (docx → markdown), LibreOffice headless (.doc → .docx)
- **Logging:** pino (LOG_LEVEL env)
- **Tests:** vitest (`web/test/`)
- **Containerization:** Docker Compose (postgres, web, worker; etalon under dev profile)

## Architecture Notes
- Monorepo; active code is `web/` only. `web/src/mastra/` — AI core (agent, tools, search, chunker, classify, pipeline, provider), `web/src/lib/` — db/auth/settings/uploads/moderation services, `web/src/app/` — routes and API
- No converter layer / DI container / one-method-per-file — plain modules and factories
- Settings (prompts, models, OpenRouter key) live in DB `settings` table with AES-256-GCM encryption for secrets, in-memory cache with invalidation
- Chunker is a TS port of the Python extractor (article → chapter → paragraph fallback, sub-chunk splitting >8192 tokens, skip >50k chars); FTS uses `content_text`, embeddings use `full_text` (with context header)
- Chat memory: Mastra Memory on PostgresStore (lastMessages 20), thread history loaded via `GET /api/chat/threads/{id}/messages`
- Migrations: drizzle-kit in `web/drizzle/`; domain seed in `web/src/lib/db/seed.ts`

## Architecture
See `.ai-factory/ARCHITECTURE.md` for detailed architecture guidelines.

## Non-Functional Requirements
- Logging: structured (pino), verbose in dev
- Security: better-auth sessions, role-based admin access, encrypted secrets in DB
- Deployment: Docker Compose (web + worker); shared postgres + Caddy from docker-server (dev: `make up`; prod: `make up-prod`)
