import { handleChatStream } from "@mastra/ai-sdk";
import { RequestContext } from "@mastra/core/request-context";
import { createUIMessageStreamResponse } from "ai";
import { headers } from "next/headers";
import { randomUUID } from "node:crypto";
import { mastra } from "@/mastra";
import { auth } from "@/lib/auth";
import {
  AGENT_TEMPERATURE,
  AGENT_MAX_OUTPUT_TOKENS,
  AGENT_MAX_STEPS,
} from "@/mastra/agent";
import { listEnabledModelIds } from "@/lib/models/queries";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * Стриминговый чат с легальным агентом (формат AI SDK v6 для assistant-ui).
 * Память привязана к треду (chatId из тела) и ресурсу (userId).
 */
export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const body = await req.json();
  const threadId: string = body.id ?? body.chatId ?? randomUUID();
  const resourceId: string = session.user.id;

  // Per-request выбор модели из чата (ключ selectedModel, НЕ model — иначе
  // Mastra воспримет его как строковый override и уйдёт в models.dev router
  // вместо нашего OpenRouter-провайдера). Принимаем только из списка
  // разрешённых, иначе игнорируем и используем chat_model из настроек.
  let requestContext: RequestContext | undefined;
  const requestedModel: string | undefined =
    typeof body.selectedModel === "string" && body.selectedModel.trim().length > 0
      ? body.selectedModel.trim()
      : undefined;
  if (requestedModel) {
    const allowed = await listEnabledModelIds();
    if (allowed.includes(requestedModel)) {
      requestContext = new RequestContext();
      requestContext.set("chatModel", requestedModel);
    } else {
      logger.warn({ requestedModel }, "запрошена неразрешённая модель — игнорируем");
    }
  }

  logger.debug(
    { threadId, resourceId, messages: body?.messages?.length, requestedModel },
    "chat POST",
  );

  const stream = await handleChatStream({
    mastra,
    agentId: "legalAgent",
    version: "v6",
    params: body,
    defaultOptions: {
      memory: { resource: resourceId, thread: threadId },
      maxSteps: AGENT_MAX_STEPS,
      modelSettings: {
        temperature: AGENT_TEMPERATURE,
        maxOutputTokens: AGENT_MAX_OUTPUT_TOKENS,
      },
      ...(requestContext ? { requestContext } : {}),
    },
    sendSources: true,
    onError: (error) => {
      logger.error({ err: error }, "chat stream error");
      return "Произошла ошибка при обработке запроса. Попробуйте ещё раз.";
    },
  });

  return createUIMessageStreamResponse({ stream });
}
