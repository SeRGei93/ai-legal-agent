# syntax=docker/dockerfile:1

# --- Зависимости ---
FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci

# --- Сборка ---
FROM node:22-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Заглушка БД на этапе сборки: Next.js импортирует модули роутов (db/storage/queue),
# которые требуют DATABASE_URL на уровне модуля. Реальное подключение происходит
# только в рантейме (значение из docker-compose), при сборке к БД не обращаемся.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN npm run build

# --- Рантайм Next.js (standalone) ---
FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# libreoffice нужен для конвертации старого .doc → .docx (Task 9)
RUN apt-get update \
  && apt-get install -y --no-install-recommends libreoffice-writer-nogui \
  && rm -rf /var/lib/apt/lists/*
RUN groupadd -r nodejs && useradd -r -g nodejs nextjs
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
CMD ["node", "server.js"]

# --- Рантайм воркера индексации (pg-boss, Task 10) ---
FROM node:22-slim AS worker
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update \
  && apt-get install -y --no-install-recommends libreoffice-writer-nogui \
  && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY . .
CMD ["npx", "tsx", "src/worker/index.ts"]
