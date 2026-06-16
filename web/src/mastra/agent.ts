import { Agent } from "@mastra/core/agent";
import { db } from "@/lib/db";
import { domains as domainsTable } from "@/lib/db/schema";
import { settingsService } from "@/lib/settings/service";
import { SettingKey } from "@/lib/settings/keys";
import { resolveChatModel } from "./provider";
import { buildLegalTools } from "./tools";
import { memory } from "./memory";
import { DEFAULT_SYSTEM_PROMPT, formatMinskDateTime } from "./prompts";

/** Строка доменов для подстановки в промпт (slug — name: description), из БД. */
async function buildDomainList(): Promise<string> {
  const rows = await db
    .select({
      slug: domainsTable.slug,
      name: domainsTable.name,
      description: domainsTable.description,
    })
    .from(domainsTable);
  return rows
    .map((r) => `${r.slug} — ${r.name}${r.description ? `: ${r.description}` : ""}`)
    .join("\n");
}

/** Динамические инструкции: system_prompt из настроек (или дефолт) + дата + домены. */
async function buildInstructions(): Promise<string> {
  const custom = await settingsService.get(SettingKey.SYSTEM_PROMPT);
  const template =
    custom && custom.trim().length > 0 ? custom : DEFAULT_SYSTEM_PROMPT;
  const domainsList = await buildDomainList();
  return template
    .replaceAll("{{DATETIME}}", formatMinskDateTime())
    .replaceAll("{{DOMAINS}}", domainsList);
}

/**
 * Параметры генерации (порт: temperature 0.0, maxTokens 12000, maxSteps/maxTurns 5).
 * Применяются при вызове legalAgent.stream()/generate() в Chat API (Task 8).
 */
export const AGENT_TEMPERATURE = 0;
export const AGENT_MAX_OUTPUT_TOKENS = 12000;
export const AGENT_MAX_STEPS = 5;

/**
 * Легальный агент.
 * Модель и инструкции резолвятся динамически из настроек на каждый запрос
 * (смена модели/промпта/ключа в админке без рестарта).
 */
export const legalAgent = new Agent({
  id: "legal-agent",
  name: "legal-agent",
  instructions: async () => buildInstructions(),
  // Динамическая модель: per-request override из requestContext (выбор модели
  // в чате, провалидированный по списку разрешённых) либо chat_model из настроек.
  // Каст нужен из-за упаковки типов Mastra (dual v5/v6): рантайм совместим —
  // @openrouter/ai-sdk-provider и @mastra/core оба на AI SDK v6.
  /* eslint-disable @typescript-eslint/no-explicit-any */
  model: (async ({
    requestContext,
  }: {
    requestContext?: { get(key: string): unknown };
  }) =>
    resolveChatModel(
      requestContext?.get("chatModel") as string | undefined,
    )) as any,
  /* eslint-enable @typescript-eslint/no-explicit-any */
  // Динамические инструменты: описания резолвятся из настроек на каждый запрос
  // (правка в /admin/tools применяется без рестарта).
  tools: async () => buildLegalTools(),
  memory,
});
