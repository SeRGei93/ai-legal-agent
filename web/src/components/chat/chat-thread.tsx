"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ThreadPrimitive,
  MessagePrimitive,
  ComposerPrimitive,
  ActionBarPrimitive,
  useThread,
  useMessage,
  useThreadListItem,
  AuiIf,
  type ToolCallMessagePartProps,
} from "@assistant-ui/react";
import {
  ThumbsUp,
  ThumbsDown,
  Send,
  Square,
  Bot,
  Copy,
  Check,
  Search,
  ListTree,
  Wrench,
  Loader2,
  ChevronDown,
  ArrowDown,
  Sparkles,
  Settings,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MarkdownContent } from "./markdown-content";
import { useChatModel, chatModelOptions } from "./model-context";

interface ChatThreadProps {
  threadId?: string;
  isAdmin?: boolean;
}

// ---------------------------------------------------------------------------
// Шаги поиска (рендер вызовов инструментов агента)
// ---------------------------------------------------------------------------

interface SearchHit {
  documentName?: string;
  headingPath?: string;
  articleNumber?: string;
  url?: string;
  text?: string;
}

/** Карточка шага инструмента search_legal_documents с раскрытием результатов. */
function SearchStep({
  args,
  result,
  running,
}: {
  args?: { query?: string; domains?: string };
  result?: { count?: number; results?: SearchHit[] };
  running: boolean;
}) {
  const [open, setOpen] = useState(false);
  const hits = result?.results ?? [];
  const count = result?.count ?? hits.length;
  const domains = (args?.domains ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const expandable = !running && count > 0;

  return (
    <div className="my-2 rounded-lg border bg-muted/40 text-sm">
      <button
        type="button"
        onClick={() => expandable && setOpen((o) => !o)}
        disabled={!expandable}
        className="flex w-full items-center gap-2 px-3 py-2 text-left disabled:cursor-default"
      >
        {running ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
        ) : (
          <Search className="size-3.5 shrink-0 text-primary" />
        )}
        <span className="shrink-0 font-medium">
          {running ? "Ищу в законодательстве" : "Поиск по законодательству"}
        </span>
        {args?.query && (
          <span className="truncate text-muted-foreground">«{args.query}»</span>
        )}
        <span className="ml-auto shrink-0 text-xs text-muted-foreground">
          {running ? "" : `найдено: ${count}`}
        </span>
        {expandable && (
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 text-muted-foreground transition-transform",
              open && "rotate-180",
            )}
          />
        )}
      </button>
      {domains.length > 0 && (
        <div className="-mt-1 px-3 pb-1.5 pl-8 text-xs text-muted-foreground">
          области: {domains.join(", ")}
        </div>
      )}
      {open && hits.length > 0 && (
        <ul className="space-y-1 border-t px-3 py-2 pl-8">
          {hits.slice(0, 10).map((h, i) => (
            <li key={i} className="text-xs">
              {h.url ? (
                <Link
                  href={h.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline"
                >
                  {h.documentName}
                  {h.articleNumber ? `, ст. ${h.articleNumber}` : ""}
                </Link>
              ) : (
                <span>{h.documentName}</span>
              )}
              {h.headingPath && (
                <span className="text-muted-foreground"> — {h.headingPath}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Универсальный рендер вызова инструмента (Fallback для MessagePrimitive.Parts). */
function ToolStep(props: ToolCallMessagePartProps) {
  const running = props.status?.type === "running";

  if (props.toolName === "search_legal_documents") {
    return (
      <SearchStep
        args={props.args as { query?: string; domains?: string }}
        result={props.result as { count?: number; results?: SearchHit[] }}
        running={running}
      />
    );
  }

  const icon =
    props.toolName === "document_structure" ? (
      <ListTree className="size-3.5 shrink-0 text-primary" />
    ) : (
      <Wrench className="size-3.5 shrink-0 text-primary" />
    );
  const title =
    props.toolName === "document_structure"
      ? "Структура документа"
      : props.toolName;
  const note =
    props.toolName === "document_structure"
      ? (props.args as { regnum?: string })?.regnum
      : undefined;

  return (
    <div className="my-2 flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
      {running ? (
        <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />
      ) : (
        icon
      )}
      <span className="font-medium">{title}</span>
      {note && <span className="truncate text-muted-foreground">{note}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Оценка ответа
// ---------------------------------------------------------------------------

function RatingButtons({
  messageId,
  threadId,
}: {
  messageId: string;
  threadId: string;
}) {
  const [rating, setRating] = useState<boolean | null>(null);

  async function vote(value: boolean) {
    const newRating = rating === value ? null : value;
    setRating(newRating);
    try {
      await fetch(`/api/chat/messages/${messageId}/rating`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating: newRating, threadId }),
      });
    } catch {
      setRating(rating);
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={() => void vote(true)}
        className={cn(
          "text-muted-foreground",
          rating === true && "text-green-600 bg-green-50 dark:bg-green-950",
        )}
        aria-label="Полезно"
      >
        <ThumbsUp />
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={() => void vote(false)}
        className={cn(
          "text-muted-foreground",
          rating === false && "text-red-600 bg-red-50 dark:bg-red-950",
        )}
        aria-label="Не полезно"
      >
        <ThumbsDown />
      </Button>
    </>
  );
}

// ---------------------------------------------------------------------------
// Сообщения
// ---------------------------------------------------------------------------

function ThinkingDots() {
  return (
    <div className="flex items-center gap-1 py-2 text-muted-foreground">
      <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:0ms]" />
      <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:150ms]" />
      <span className="size-1.5 animate-bounce rounded-full bg-current [animation-delay:300ms]" />
    </div>
  );
}

function AssistantMessage() {
  const message = useMessage();
  const threadId = useThreadListItem().id;

  return (
    <MessagePrimitive.Root className="mx-auto flex w-full max-w-3xl gap-3 py-1">
      <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10">
        <Bot className="size-4 text-primary" />
      </div>
      <div className="min-w-0 flex-1">
        <MessagePrimitive.Parts
          components={{
            Text: ({ text }) => <MarkdownContent content={text} />,
            tools: { Fallback: ToolStep },
          }}
        />

        <MessagePrimitive.If hasContent={false}>
          <ThinkingDots />
        </MessagePrimitive.If>

        <MessagePrimitive.If hasContent>
          <ActionBarPrimitive.Root
            hideWhenRunning
            className="mt-1.5 flex items-center gap-1"
          >
            <ActionBarPrimitive.Copy asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground"
                aria-label="Копировать"
              >
                <MessagePrimitive.If copied>
                  <Check />
                </MessagePrimitive.If>
                <MessagePrimitive.If copied={false}>
                  <Copy />
                </MessagePrimitive.If>
              </Button>
            </ActionBarPrimitive.Copy>
            <RatingButtons messageId={message.id} threadId={threadId} />
          </ActionBarPrimitive.Root>
        </MessagePrimitive.If>
      </div>
    </MessagePrimitive.Root>
  );
}

function UserMessage() {
  return (
    <MessagePrimitive.Root className="mx-auto flex w-full max-w-3xl justify-end py-1">
      <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl bg-muted px-4 py-2.5 text-sm">
        <MessagePrimitive.Parts />
      </div>
    </MessagePrimitive.Root>
  );
}

// ---------------------------------------------------------------------------
// Композер и пустое состояние
// ---------------------------------------------------------------------------

const SUGGESTIONS = [
  "Что такое конституция?",
  "Какой срок испытания при приёме на работу?",
  "Как расторгнуть трудовой договор по соглашению сторон?",
];

function ThreadWelcome() {
  return (
    <ThreadPrimitive.Empty>
      <div className="mx-auto flex min-h-[320px] max-w-md flex-col items-center justify-center gap-5 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10">
          <Bot className="size-7 text-primary" />
        </div>
        <div>
          <h2 className="mb-1 text-lg font-semibold">AI Юридический ассистент</h2>
          <p className="text-sm text-muted-foreground">
            Задайте вопрос по законодательству Республики Беларусь — ассистент
            найдёт нормы и ответит со ссылками на статьи.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2">
          {SUGGESTIONS.map((s) => (
            <ThreadPrimitive.Suggestion key={s} prompt={s} method="replace" autoSend asChild>
              <button
                type="button"
                className="rounded-xl border bg-background px-4 py-2.5 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {s}
              </button>
            </ThreadPrimitive.Suggestion>
          ))}
        </div>
      </div>
    </ThreadPrimitive.Empty>
  );
}

function Composer() {
  return (
    <ComposerPrimitive.Root className="flex flex-col gap-1.5 rounded-2xl border bg-background p-2 shadow-sm focus-within:ring-2 focus-within:ring-ring/50">
      <ComposerPrimitive.Input
        className="max-h-40 min-h-[40px] w-full resize-none bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
        placeholder="Задайте вопрос по законодательству..."
        rows={1}
        autoFocus
      />
      <div className="flex items-center gap-2">
        <ModelPicker />
        <div className="ml-auto">
          <AuiIf condition={(s) => !s.thread.isRunning}>
            <ComposerPrimitive.Send asChild>
              <Button size="icon-sm" className="rounded-full" aria-label="Отправить">
                <Send />
              </Button>
            </ComposerPrimitive.Send>
          </AuiIf>
          <AuiIf condition={(s) => Boolean(s.thread.isRunning)}>
            <ComposerPrimitive.Cancel asChild>
              <Button
                variant="outline"
                size="icon-sm"
                className="rounded-full"
                aria-label="Остановить"
              >
                <Square />
              </Button>
            </ComposerPrimitive.Cancel>
          </AuiIf>
        </div>
      </div>
    </ComposerPrimitive.Root>
  );
}

// ---------------------------------------------------------------------------
// Корневой компонент треда
// ---------------------------------------------------------------------------

/** Выбор модели чата (per-request override) — встроен в композер снизу слева. */
function ModelPicker() {
  const ctx = useChatModel();
  if (!ctx || ctx.models.length === 0) return null;
  const options = chatModelOptions(ctx.models, ctx.model);
  if (options.length === 0) return null;

  return (
    <Select value={ctx.model} onValueChange={ctx.setModel}>
      <SelectTrigger
        size="sm"
        aria-label="Модель"
        className="h-8 max-w-[15rem] gap-1.5 rounded-full border-0 bg-transparent px-2.5 text-xs font-medium text-muted-foreground shadow-none hover:bg-accent hover:text-foreground focus-visible:ring-0"
      >
        <Sparkles className="size-3.5 text-primary" />
        <SelectValue placeholder="Модель" />
      </SelectTrigger>
      <SelectContent align="start">
        {options.map((m) => (
          <SelectItem key={m.id} value={m.id} className="text-xs">
            {m.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ChatThread({
  threadId: _threadId,
  isAdmin = false,
}: ChatThreadProps) {
  const thread = useThread();
  const threadListItem = useThreadListItem();

  return (
    <ThreadPrimitive.Root className="relative flex h-full flex-col bg-background">
      <header className="flex shrink-0 items-center gap-2 border-b bg-background/80 px-6 py-3 backdrop-blur">
        <Bot className="size-5 shrink-0 text-primary" />
        <span className="truncate text-sm font-semibold">
          {threadListItem.title ?? "AI Юридический ассистент"}
        </span>
        {thread.isLoading && (
          <span className="text-xs text-muted-foreground">загрузка...</span>
        )}
        {isAdmin && (
          <Link
            href="/admin"
            className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Settings className="size-4" />
            Админка
          </Link>
        )}
      </header>

      <ThreadPrimitive.Viewport className="flex-1 overflow-y-auto px-4 py-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-4">
          <ThreadWelcome />
          <ThreadPrimitive.Messages
            components={{
              UserMessage,
              AssistantMessage,
              EditComposer: () => null,
            }}
          />
        </div>
      </ThreadPrimitive.Viewport>

      <ThreadPrimitive.ScrollToBottom asChild>
        <Button
          variant="outline"
          size="icon-sm"
          className="absolute bottom-24 left-1/2 z-10 -translate-x-1/2 rounded-full shadow-md"
          aria-label="Вниз"
        >
          <ArrowDown />
        </Button>
      </ThreadPrimitive.ScrollToBottom>

      <div className="shrink-0 px-4 pb-4 pt-2">
        <div className="mx-auto max-w-3xl">
          <Composer />
        </div>
      </div>
    </ThreadPrimitive.Root>
  );
}
