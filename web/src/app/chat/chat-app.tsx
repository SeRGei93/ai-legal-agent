"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AssistantRuntimeProvider,
  useAuiState,
  useRemoteThreadListRuntime,
  type ThreadHistoryAdapter,
} from "@assistant-ui/react";
import { useAISDKRuntime, AssistantChatTransport } from "@assistant-ui/react-ai-sdk";
import { useChat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { createAssistantStream } from "assistant-stream";
import { ThreadSidebar } from "@/components/chat/thread-sidebar";
import { ChatThread } from "@/components/chat/chat-thread";
import {
  ChatModelContext,
  useChatModel,
  type ModelOption,
} from "@/components/chat/model-context";

/** Хук рантайма для одного треда — вызывается внутри RemoteThreadListRuntime */
function useLegalChatRuntime() {
  // Для тредов с сервера remoteId — серверный id; для нового чата remoteId
  // появляется после initialize и совпадает с локальным id (строка не меняется)
  const threadId = useAuiState(
    (s) => s.threadListItem.remoteId ?? s.threadListItem.id,
  );

  // Актуальная выбранная модель читается из ref при каждой отправке.
  const modelRef = useChatModel()?.modelRef;

  // Транспорт создаётся один раз и читает modelRef.current в момент отправки
  // (не в рендере). React Compiler здесь намеренно пропускает оптимизацию.
  /* eslint-disable react-hooks/refs, react-hooks/preserve-manual-memoization */
  const transport = useMemo(
    () =>
      new AssistantChatTransport({
        api: "/api/chat",
        prepareSendMessagesRequest({ id, messages, body }) {
          // ВАЖНО: ключ НЕ "model" — handleChatStream разворачивает тело как
          // AgentExecutionOptions, и поле model там трактуется как строковый
          // override модели (→ models.dev router). Шлём под своим ключом.
          const model = modelRef?.current;
          return {
            body: {
              ...(body ?? {}),
              id,
              messages,
              ...(model ? { selectedModel: model } : {}),
            },
          };
        },
      }),
    [modelRef],
  );
  /* eslint-enable react-hooks/refs, react-hooks/preserve-manual-memoization */

  const chat = useChat({ id: threadId, transport });

  // Подгрузка истории существующего треда; сохраняет сообщения сервер
  // (Mastra Memory), поэтому append — no-op. load вызывается только при
  // наличии remoteId, для нового чата пропускается.
  const history = useMemo<ThreadHistoryAdapter>(
    () => ({
      async load() {
        return { messages: [] };
      },
      async append() {},
      withFormat(formatAdapter) {
        return {
          async load() {
            const res = await fetch(`/api/chat/threads/${threadId}/messages`);
            if (!res.ok) return { messages: [] };
            const data = (await res.json()) as { messages?: UIMessage[] };
            const messages = data.messages ?? [];
            return {
              headId: messages.at(-1)?.id ?? null,
              messages: messages.map((m, i) =>
                formatAdapter.decode({
                  id: m.id,
                  parent_id: i === 0 ? null : (messages[i - 1]?.id ?? null),
                  format: formatAdapter.format,
                  content: m as never,
                }),
              ),
            };
          },
          async append() {},
        };
      },
    }),
    [threadId],
  );

  return useAISDKRuntime(chat, { adapters: { history } });
}

function ChatAppInner({ isAdmin }: { isAdmin: boolean }) {
  // Идентификатор выбранного треда (undefined = новый чат)
  const [threadId, setThreadId] = useState<string | undefined>(undefined);
  // Счётчик для принудительного обновления сайдбара
  const [refreshKey, setRefreshKey] = useState(0);

  const handleRefresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const runtime = useRemoteThreadListRuntime({
    runtimeHook: useLegalChatRuntime,
    threadId,
    adapter: {
      async list() {
        try {
          const res = await fetch("/api/chat/threads");
          if (!res.ok) return { threads: [] };
          const data = (await res.json()) as {
            threads?: Array<{
              id?: string;
              title?: string;
              createdAt?: string;
              updatedAt?: string;
            }>;
          };
          const threads = (data.threads ?? []).map((t) => ({
            status: "regular" as const,
            remoteId: t.id ?? "",
            externalId: t.id,
            title: t.title,
            lastMessageAt: t.updatedAt
              ? new Date(t.updatedAt)
              : t.createdAt
                ? new Date(t.createdAt)
                : undefined,
          }));
          return { threads };
        } catch {
          return { threads: [] };
        }
      },

      async delete(remoteId) {
        await fetch(`/api/chat/threads/${remoteId}`, { method: "DELETE" });
        handleRefresh();
      },

      async rename(_remoteId, _newTitle) {
        // Переименование через /title endpoint не реализовано
      },

      async archive(_remoteId) {
        // Архивирование не поддерживается
      },

      async unarchive(_remoteId) {
        // Разархивирование не поддерживается
      },

      async initialize(localId) {
        // localId — UUID, сгенерированный assistant-ui для нового треда
        return { remoteId: localId, externalId: localId };
      },

      async generateTitle(remoteId, messages) {
        // Генерируем заголовок и стримим его как AssistantStream
        return createAssistantStream(async (controller) => {
          try {
            const res = await fetch(
              `/api/chat/threads/${remoteId}/title`,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ messages }),
              },
            );
            const title = res.ok
              ? ((await res.json()) as { title?: string }).title ?? "Новый чат"
              : "Новый чат";
            controller.appendText(title);
          } catch {
            controller.appendText("Новый чат");
          }
        });
      },

      async fetch(remoteId) {
        try {
          const res = await fetch("/api/chat/threads");
          if (!res.ok) {
            return { status: "regular" as const, remoteId, externalId: remoteId };
          }
          const data = (await res.json()) as {
            threads?: Array<{
              id?: string;
              title?: string;
              updatedAt?: string;
              createdAt?: string;
            }>;
          };
          const thread = (data.threads ?? []).find((t) => t.id === remoteId);
          return {
            status: "regular" as const,
            remoteId,
            externalId: remoteId,
            title: thread?.title,
            lastMessageAt: thread?.updatedAt
              ? new Date(thread.updatedAt)
              : undefined,
          };
        } catch {
          return { status: "regular" as const, remoteId, externalId: remoteId };
        }
      },
    },
  });

  // Сайдбар грузит список тредов собственным fetch и не связан с thread-list
  // рантаймом assistant-ui. Подписываемся на изменения списка рантайма (новый
  // тред после первого сообщения + обновление заголовка после генерации) и
  // обновляем сайдбар, чтобы чат появлялся и переименовывался без перезагрузки.
  const lastSigRef = useRef("");
  useEffect(() => {
    const sync = () => {
      const state = runtime.threads.getState();
      const sig = state.threadIds
        .map((id) => `${id}:${state.threadItems[id]?.title ?? ""}`)
        .join("|");
      if (sig !== lastSigRef.current) {
        lastSigRef.current = sig;
        handleRefresh();
      }
    };
    sync();
    return runtime.threads.subscribe(sync);
  }, [runtime, handleRefresh]);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="flex h-screen bg-background">
        <ThreadSidebar
          onNewChat={() => setThreadId(undefined)}
          onSelectThread={(id) => setThreadId(id)}
          onDeleteThread={() => {
            setThreadId(undefined);
            handleRefresh();
          }}
          refreshKey={refreshKey}
        />
        <main className="flex-1 flex flex-col overflow-hidden">
          <ChatThread threadId={threadId} isAdmin={isAdmin} />
        </main>
      </div>
    </AssistantRuntimeProvider>
  );
}

interface ChatAppProps {
  /** Разрешённые модели (enabled из справочника). */
  models: ModelOption[];
  /** Модель по умолчанию (chat_model из настроек). */
  defaultModel: string;
  /** Показывать ссылку на админку в шапке. */
  isAdmin: boolean;
}

export function ChatApp({ models, defaultModel, isAdmin }: ChatAppProps) {
  // Состояние выбранной модели + стабильная ссылка для транспорта.
  const [model, setModel] = useState(defaultModel);
  const modelRef = useRef(model);
  useEffect(() => {
    modelRef.current = model;
  }, [model]);

  const ctx = useMemo(
    () => ({ models, model, setModel, modelRef }),
    [models, model],
  );

  return (
    <ChatModelContext.Provider value={ctx}>
      <ChatAppInner isAdmin={isAdmin} />
    </ChatModelContext.Provider>
  );
}
