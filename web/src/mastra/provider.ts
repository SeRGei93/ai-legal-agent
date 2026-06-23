import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";
import { settingsService } from "@/lib/settings/service";
import { SettingKey } from "@/lib/settings/keys";
import { logger } from "@/lib/logger";

/**
 * Динамический OpenRouter-провайдер.
 *
 * Ключ и модели резолвятся из таблицы settings НА КАЖДЫЙ запрос — смена в
 * админке применяется без рестарта (settingsService кэширует и инвалидируется
 * при записи). Поэтому провайдер не кэшируется на уровне модуля.
 */
async function getProvider() {
  const { apiKey, baseURL } = await settingsService.getOpenRouterConfig();
  if (!apiKey) {
    throw new Error(
      "OpenRouter API key is not configured (settings.openrouter_api_key / OPENROUTER_API_KEY)",
    );
  }
  return createOpenRouter({ apiKey, baseURL });
}

/**
 * LanguageModel для чата. Если передан override (выбор модели в чате,
 * уже проверенный по списку разрешённых) — используется он, иначе chat_model
 * из настроек.
 */
export async function resolveChatModel(
  override?: string,
): Promise<LanguageModel> {
  const provider = await getProvider();
  const model =
    override && override.trim().length > 0
      ? override
      : await settingsService.get(SettingKey.CHAT_MODEL);
  logger.debug({ model, overridden: Boolean(override) }, "resolveChatModel");
  return provider.chat(model);
}

/** LanguageModel для классификации (classification_model из настроек). */
export async function resolveClassificationModel(): Promise<LanguageModel> {
  const provider = await getProvider();
  const model = await settingsService.get(SettingKey.CLASSIFICATION_MODEL);
  logger.debug({ model }, "resolveClassificationModel");
  return provider.chat(model);
}

/** LanguageModel для извлечения метаданных НПА (extraction_model из настроек). */
export async function resolveExtractionModel(): Promise<LanguageModel> {
  const provider = await getProvider();
  const model = await settingsService.get(SettingKey.EXTRACTION_MODEL);
  logger.debug({ model }, "resolveExtractionModel");
  return provider.chat(model);
}

// ---------------------------------------------------------------------------
// Эмбеддинги (порт rag/internal/service/embedding/client.go)
// ---------------------------------------------------------------------------

const EMBEDDING_BATCH_SIZE = 50;

/**
 * Размерность векторов — жёстко привязана к колонке
 * `embeddings.embedding vector(2000)` (Qwen3 Matryoshka). Менять нельзя без
 * миграции схемы и полной переиндексации, поэтому это константа, а не настройка.
 */
export const EMBEDDING_DIMENSIONS = 2000;

/** Инструкции Qwen3 Matryoshka (instruct-формат), переопределяемы через env. */
export const QUERY_INSTRUCTION =
  process.env.EMBEDDING_QUERY_INSTRUCTION ??
  "Instruct: Найди релевантные статьи законодательства по юридическому запросу\nQuery: ";
export const DOCUMENT_INSTRUCTION =
  process.env.EMBEDDING_DOCUMENT_INSTRUCTION ??
  "Instruct: Represent this legal document article for retrieval\nDocument: ";

export type EmbeddingInputType = "query" | "document";

function withInstruction(text: string, type: EmbeddingInputType): string {
  return (type === "query" ? QUERY_INSTRUCTION : DOCUMENT_INSTRUCTION) + text;
}

interface OpenRouterEmbeddingResponse {
  data: Array<{ embedding: number[]; index: number }>;
}

/**
 * Генерирует dense-эмбеддинги через OpenRouter /embeddings.
 * Размерность truncated до настройки embedding_dimensions (2000, Matryoshka).
 * Батчит по 50 текстов на HTTP-запрос, сохраняет порядок входа.
 */
export async function embedTexts(
  texts: string[],
  type: EmbeddingInputType,
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const { apiKey, baseURL } = await settingsService.getOpenRouterConfig();
  if (!apiKey) {
    throw new Error("OpenRouter API key is not configured");
  }
  const model = await settingsService.get(SettingKey.EMBEDDING_MODEL);
  const dimensions = EMBEDDING_DIMENSIONS;

  const out: number[][] = new Array(texts.length);

  for (let start = 0; start < texts.length; start += EMBEDDING_BATCH_SIZE) {
    const batch = texts.slice(start, start + EMBEDDING_BATCH_SIZE);
    const input = batch.map((t) => withInstruction(t, type));

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 300_000);
    let res: Response;
    try {
      res = await fetch(`${baseURL}/embeddings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          input,
          dimensions,
          encoding_format: "float",
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(
        `OpenRouter embeddings failed: ${res.status} ${res.statusText} ${body.slice(0, 500)}`,
      );
    }

    const json = (await res.json()) as OpenRouterEmbeddingResponse;
    for (const item of json.data) {
      // truncate до dimensions на случай если API вернул нативную размерность
      const vec =
        item.embedding.length > dimensions
          ? item.embedding.slice(0, dimensions)
          : item.embedding;
      out[start + item.index] = vec;
    }
    logger.debug(
      { batch: batch.length, offset: start, model, dimensions },
      "embedTexts batch",
    );
  }

  return out;
}

/** Удобный хелпер для одного текста. */
export async function embedText(
  text: string,
  type: EmbeddingInputType,
): Promise<number[]> {
  const [v] = await embedTexts([text], type);
  return v;
}
