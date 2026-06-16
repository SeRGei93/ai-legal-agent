"use client";

import { useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import type { ChunkAnchor, VersionSummary } from "@/lib/documents/queries";
import type { VersionStatus } from "@/lib/db/schema";

interface Props {
  fullText: string;
  chunks: ChunkAnchor[];
  documentId: number;
  versions: VersionSummary[];
  selectedVersionId: number | null;
}

/** Бейдж статуса редакции: действует / вступает в силу / утратила силу / отменён. */
export function VersionStatusBadge({
  status,
  inForceFrom,
  inForceTo,
  repealed,
}: {
  status?: VersionStatus;
  inForceFrom?: string | null;
  inForceTo?: string | null;
  repealed?: boolean;
}) {
  if (repealed) {
    return <Badge variant="destructive">Закон отменён</Badge>;
  }
  if (status === "current") {
    return (
      <Badge variant="default">
        Действует{inForceFrom ? ` с ${inForceFrom}` : ""}
      </Badge>
    );
  }
  if (status === "upcoming") {
    return (
      <Badge variant="secondary">
        Вступает в силу{inForceFrom ? ` ${inForceFrom}` : ""}
      </Badge>
    );
  }
  if (status === "past") {
    return (
      <Badge variant="outline">
        Утратила силу{inForceTo ? ` ${inForceTo}` : ""}
      </Badge>
    );
  }
  return null;
}

/** Переключатель редакций: ссылки /documents/{id}?v={versionId} с бейджами. */
function VersionSwitcher({
  documentId,
  versions,
  selectedVersionId,
}: {
  documentId: number;
  versions: VersionSummary[];
  selectedVersionId: number | null;
}) {
  if (versions.length <= 1) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-2">
      <span className="px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Редакция
      </span>
      {versions.map((v) => {
        const active = v.versionId === selectedVersionId;
        const href =
          v.status === "current"
            ? `/documents/${documentId}`
            : `/documents/${documentId}?v=${v.versionId}`;
        return (
          <Link
            key={v.versionId}
            href={href}
            className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors ${
              active
                ? "border-primary bg-primary/10 font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:bg-accent hover:text-foreground"
            }`}
            title={v.versionLabel}
          >
            <span className="max-w-[14rem] truncate">{v.versionLabel}</span>
            <VersionStatusBadge
              status={v.status}
              inForceFrom={v.inForceFrom}
              inForceTo={v.inForceTo}
            />
          </Link>
        );
      })}
    </div>
  );
}

interface Segment {
  text: string;
  indexes: number[]; // chunk_index якорей, начинающихся в этом сегменте
}

/** Разбивает полный текст на сегменты по диапазонам чанков [charStart, charEnd). */
function buildSegments(fullText: string, chunks: ChunkAnchor[]): Segment[] {
  // Уникальные диапазоны (подчанки одной статьи делят один диапазон)
  const byRange = new Map<string, { start: number; end: number; indexes: number[] }>();
  for (const c of chunks) {
    if (c.charStart == null || c.charEnd == null) continue;
    const key = `${c.charStart}:${c.charEnd}`;
    const e = byRange.get(key) ?? { start: c.charStart, end: c.charEnd, indexes: [] };
    e.indexes.push(c.chunkIndex);
    byRange.set(key, e);
  }
  const ranges = [...byRange.values()].sort((a, b) => a.start - b.start);

  const segments: Segment[] = [];
  let cursor = 0;
  for (const r of ranges) {
    const start = Math.max(r.start, cursor);
    if (start > cursor) {
      segments.push({ text: fullText.slice(cursor, start), indexes: [] });
    }
    const end = Math.max(start, r.end);
    segments.push({ text: fullText.slice(start, end), indexes: r.indexes });
    cursor = end;
  }
  if (cursor < fullText.length) {
    segments.push({ text: fullText.slice(cursor), indexes: [] });
  }
  if (segments.length === 0) segments.push({ text: fullText, indexes: [] });
  return segments;
}

/** Рендер строки markdown: заголовки раздела/главы/статьи стилизуем. */
function renderLine(line: string, key: number) {
  const trimmed = line.trim();
  if (trimmed.startsWith("#### ")) {
    return (
      <h4 key={key} className="mt-4 mb-1 font-semibold text-foreground">
        {trimmed.slice(5)}
      </h4>
    );
  }
  if (trimmed.startsWith("### ")) {
    return (
      <h3 key={key} className="mt-6 mb-2 text-lg font-semibold text-foreground">
        {trimmed.slice(4)}
      </h3>
    );
  }
  if (trimmed.startsWith("## ")) {
    return (
      <h2 key={key} className="mt-8 mb-2 text-xl font-bold text-foreground">
        {trimmed.slice(3)}
      </h2>
    );
  }
  if (trimmed.length === 0) return <div key={key} className="h-2" />;
  return (
    <p key={key} className="leading-relaxed text-foreground/90">
      {line.replace(/\*\*/g, "")}
    </p>
  );
}

export function DocumentViewer({
  fullText,
  chunks,
  documentId,
  versions,
  selectedVersionId,
}: Props) {
  const segments = useMemo(() => buildSegments(fullText, chunks), [fullText, chunks]);

  // Оглавление: по одному пункту на статью/главу (первый чанк), без суффикса
  // "(часть i/n)" у разбитых статей.
  const toc = useMemo(() => {
    const seen = new Set<string>();
    const out: { chunkIndex: number; label: string; full: string }[] = [];
    for (const c of chunks) {
      if (!c.title) continue;
      const key = c.articleNumber ?? `idx${c.chunkIndex}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const clean = c.title.replace(/\s*\(часть\s+\d+\/\d+\)\s*$/, "");
      out.push({
        chunkIndex: c.chunkIndex,
        label: c.articleNumber ? `Ст. ${c.articleNumber}` : clean,
        full: clean,
      });
    }
    return out;
  }, [chunks]);

  const containerRef = useRef<HTMLDivElement>(null);

  // Скролл + подсветка по якорю из ссылки (#c{index})
  useEffect(() => {
    function highlight() {
      const hash = window.location.hash;
      if (!hash.startsWith("#c")) return;
      const el = document.getElementById(hash.slice(1));
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.add("bg-yellow-100", "dark:bg-yellow-900/30");
      window.setTimeout(
        () => el.classList.remove("bg-yellow-100", "dark:bg-yellow-900/30"),
        2500,
      );
    }
    highlight();
    window.addEventListener("hashchange", highlight);
    return () => window.removeEventListener("hashchange", highlight);
  }, []);

  return (
    <div>
      <VersionSwitcher
        documentId={documentId}
        versions={versions}
        selectedVersionId={selectedVersionId}
      />
      <div className="flex gap-8">
      {/* Оглавление (sticky) */}
      {toc.length > 0 && (
        <aside className="sticky top-6 hidden h-[calc(100vh-3rem)] w-64 shrink-0 overflow-y-auto lg:block">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Оглавление
          </p>
          <nav className="space-y-0.5 text-sm">
            {toc.map((c) => (
              <a
                key={c.chunkIndex}
                href={`#c${c.chunkIndex}`}
                className="block truncate rounded px-2 py-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                title={c.full}
              >
                {c.label}
              </a>
            ))}
          </nav>
        </aside>
      )}

      {/* Текст документа */}
      <article ref={containerRef} className="min-w-0 flex-1 space-y-1">
        {segments.map((seg, si) => (
          <section
            key={si}
            className="scroll-mt-6 rounded-md transition-colors"
            {...(seg.indexes.length > 0 ? { id: `c${seg.indexes[0]}` } : {})}
          >
            {/* доп. якоря для подчанков того же диапазона */}
            {seg.indexes.slice(1).map((idx) => (
              <span key={idx} id={`c${idx}`} className="block scroll-mt-6" />
            ))}
            {seg.text.split("\n").map((line, li) => renderLine(line, li))}
          </section>
        ))}
      </article>
      </div>
    </div>
  );
}
