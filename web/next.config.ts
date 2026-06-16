import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // assistant-ui пакеты — ESM; transpilePackages чинит строгую ESM-проверку
  // импорта useEffectEvent из react (React 19.2 экспортирует его в рантайме).
  transpilePackages: [
    "@assistant-ui/react",
    "@assistant-ui/tap",
    "@assistant-ui/store",
    "@assistant-ui/core",
    "@assistant-ui/react-ai-sdk",
  ],
  // Mastra и нативные/серверные пакеты не должны бандлиться Next.js
  serverExternalPackages: [
    "@mastra/core",
    "@mastra/pg",
    "@mastra/rag",
    "@mastra/memory",
    "@mastra/loggers",
    "pg",
    "pg-boss",
    "pino",
    "pino-pretty",
  ],
  experimental: {
    // Загрузка docx может быть крупной — поднимаем лимит для server actions
    serverActions: {
      bodySizeLimit: "25mb",
    },
  },
};

export default nextConfig;
