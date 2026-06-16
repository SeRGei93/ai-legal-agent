"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import Link from "next/link";
import { cn } from "@/lib/utils";

interface MarkdownContentProps {
  content: string;
  className?: string;
}

/** Рендеринг markdown с кликабельными ссылками на документы */
export function MarkdownContent({ content, className }: MarkdownContentProps) {
  return (
    <div className={cn("prose prose-sm dark:prose-invert max-w-none", className)}>
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        // Ссылки — используем Next.js Link для внутренних, <a> для внешних
        a({ href, children, ...props }) {
          if (href && (href.startsWith("/") || href.startsWith("#"))) {
            return (
              <Link
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline underline-offset-2 hover:text-primary/80"
                {...props}
              >
                {children}
              </Link>
            );
          }
          return (
            <a
              href={href}
              className="text-primary underline underline-offset-2 hover:text-primary/80"
              target="_blank"
              rel="noopener noreferrer"
              {...props}
            >
              {children}
            </a>
          );
        },
        // Параграфы
        p({ children }) {
          return <p className="mb-2 last:mb-0">{children}</p>;
        },
        // Заголовки
        h1({ children }) {
          return (
            <h1 className="text-base font-bold mb-2 mt-3 first:mt-0">
              {children}
            </h1>
          );
        },
        h2({ children }) {
          return (
            <h2 className="text-sm font-bold mb-2 mt-3 first:mt-0">
              {children}
            </h2>
          );
        },
        h3({ children }) {
          return (
            <h3 className="text-sm font-semibold mb-1 mt-2 first:mt-0">
              {children}
            </h3>
          );
        },
        // Списки
        ul({ children }) {
          return <ul className="list-disc pl-5 mb-2 space-y-1">{children}</ul>;
        },
        ol({ children }) {
          return (
            <ol className="list-decimal pl-5 mb-2 space-y-1">{children}</ol>
          );
        },
        li({ children }) {
          return <li className="text-sm">{children}</li>;
        },
        // Код
        code({ children, className: cls, ...props }) {
          const isBlock = cls?.includes("language-");
          if (isBlock) {
            return (
              <pre className="bg-muted rounded-md p-3 overflow-x-auto text-xs mb-2">
                <code {...props}>{children}</code>
              </pre>
            );
          }
          return (
            <code
              className="bg-muted rounded px-1 py-0.5 text-xs font-mono"
              {...props}
            >
              {children}
            </code>
          );
        },
        // Цитаты
        blockquote({ children }) {
          return (
            <blockquote className="border-l-4 border-primary/30 pl-3 text-muted-foreground italic mb-2">
              {children}
            </blockquote>
          );
        },
        // Таблицы
        table({ children }) {
          return (
            <div className="overflow-x-auto mb-2">
              <table className="text-xs border-collapse w-full">{children}</table>
            </div>
          );
        },
        th({ children }) {
          return (
            <th className="border border-border px-2 py-1 bg-muted font-semibold text-left">
              {children}
            </th>
          );
        },
        td({ children }) {
          return (
            <td className="border border-border px-2 py-1">{children}</td>
          );
        },
      }}
    >
      {content}
    </ReactMarkdown>
    </div>
  );
}
