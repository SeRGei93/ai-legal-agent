"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Trash2, MessageSquare, Library, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LogoutButton } from "@/components/logout-button";
import { cn } from "@/lib/utils";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface Thread {
  id: string;
  title?: string;
  updatedAt?: string;
  createdAt?: string;
}

interface ThreadSidebarProps {
  onNewChat: () => void;
  onSelectThread: (id: string) => void;
  onDeleteThread: (id: string) => void;
  refreshKey?: number;
}

export function ThreadSidebar({
  onNewChat,
  onSelectThread,
  onDeleteThread,
  refreshKey = 0,
}: ThreadSidebarProps) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/chat/threads");
        if (!res.ok) return;
        const data = (await res.json()) as { threads?: Thread[] };
        if (!cancelled) setThreads(data.threads ?? []);
      } catch {
        // игнорируем ошибки загрузки
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  function handleNewChat() {
    setActiveId(null);
    onNewChat();
  }

  function handleSelect(id: string) {
    setActiveId(id);
    onSelectThread(id);
  }

  async function handleDelete(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    setDeletingId(id);
    try {
      await fetch(`/api/chat/threads/${id}`, { method: "DELETE" });
      setThreads((prev) => prev.filter((t) => t.id !== id));
      if (activeId === id) {
        setActiveId(null);
        onDeleteThread(id);
      }
    } finally {
      setDeletingId(null);
    }
  }

  function formatDate(dateStr?: string) {
    if (!dateStr) return "";
    try {
      return new Date(dateStr).toLocaleDateString("ru-RU", {
        day: "numeric",
        month: "short",
      });
    } catch {
      return "";
    }
  }

  return (
    <TooltipProvider>
      <aside className="w-64 flex flex-col border-r bg-muted/30 shrink-0">
        {/* Заголовок */}
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <span className="font-semibold text-sm">Чаты</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={handleNewChat}
                aria-label="Новый чат"
              >
                <Plus />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Новый чат</TooltipContent>
          </Tooltip>
        </div>

        {/* Список тредов */}
        <nav className="flex-1 overflow-y-auto py-2">
          {threads.length === 0 ? (
            <p className="px-4 py-6 text-xs text-muted-foreground text-center">
              Нет чатов. Начните новый!
            </p>
          ) : (
            threads.map((thread) => (
              <div
                key={thread.id}
                className={cn(
                  "group flex items-center gap-2 px-3 py-2 mx-2 rounded-md cursor-pointer hover:bg-accent transition-colors",
                  activeId === thread.id && "bg-accent",
                )}
                onClick={() => handleSelect(thread.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") handleSelect(thread.id);
                }}
              >
                <MessageSquare className="size-4 shrink-0 text-muted-foreground" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm truncate">
                    {thread.title ?? "Новый чат"}
                  </p>
                  {(thread.updatedAt ?? thread.createdAt) && (
                    <p className="text-xs text-muted-foreground">
                      {formatDate(thread.updatedAt ?? thread.createdAt)}
                    </p>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive"
                  onClick={(e) => void handleDelete(e, thread.id)}
                  disabled={deletingId === thread.id}
                  aria-label="Удалить чат"
                >
                  <Trash2 />
                </Button>
              </div>
            ))
          )}
        </nav>

        {/* Подвал: навигация + выход */}
        <div className="border-t p-2 space-y-0.5">
          <Link
            href="/documents"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Library className="size-4 shrink-0" />
            Документы
          </Link>
          <Link
            href="/upload"
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Upload className="size-4 shrink-0" />
            Загрузить документ
          </Link>
          <LogoutButton />
        </div>
      </aside>
    </TooltipProvider>
  );
}
