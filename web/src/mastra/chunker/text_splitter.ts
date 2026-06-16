/**
 * Разбивка длинных статей/глав на подчанки в пределах лимита.
 */

import {
  DEFAULT_CHUNK_SIZE,
  maxContentChars,
  targetContentChars,
} from "./config";
import type { DocChunk } from "./types";

/** Разбивает текст по нумерованным пунктам ("1. ", "1-1. ", "1/1. "). */
function splitByPoints(text: string): string[] {
  const parts = text.split(/(?=\n\d+(?:[-/]\d+)?\.(?:\s|\n))/);
  return parts.filter((p) => p.trim().length > 0);
}

/** Разбивает текст по двойным переносам строк. */
function splitByParagraphs(text: string): string[] {
  return text.split("\n\n").filter((p) => p.trim().length > 0);
}

/** Объединяет мелкие части до целевого размера. */
function mergeSmallParts(parts: string[], targetChars: number): string[] {
  if (parts.length === 0) return [];
  const merged: string[] = [];
  let current = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    if (current.length + part.length + 2 <= targetChars) {
      current += "\n\n" + part;
    } else {
      merged.push(current);
      current = part;
    }
  }
  if (current) merged.push(current);
  return merged;
}

/** Контекстный заголовок для эмбеддинга подчанка. */
function embedHeader(documentName: string, headingPath: string | null): string {
  return headingPath ? `${documentName} | ${headingPath}` : documentName;
}

/**
 * Разбивает длинный чанк (статья/глава) на подчанки ≤ chunkSize.
 * Подчанки наследуют heading_path и смещения родителя (подсветка по всей статье).
 */
export function splitLongArticle(
  chunk: DocChunk,
  documentName: string,
  chunkSize: number = DEFAULT_CHUNK_SIZE,
): DocChunk[] {
  const MAX_CHARS = maxContentChars(chunkSize);
  const TARGET_CHARS = targetContentChars(chunkSize);
  const text = chunk.content;

  if (text.length <= MAX_CHARS) return [chunk];

  // Сначала пробуем по пунктам, затем по абзацам, в крайнем случае — по символам
  let parts = splitByPoints(text);
  if (parts.length <= 1) parts = splitByParagraphs(text);
  if (parts.length <= 1) {
    parts = [];
    for (let i = 0; i < text.length; i += TARGET_CHARS) {
      parts.push(text.slice(i, i + TARGET_CHARS));
    }
  }

  const merged = mergeSmallParts(parts, TARGET_CHARS);

  const finalParts: string[] = [];
  for (const part of merged) {
    if (part.length <= MAX_CHARS) {
      finalParts.push(part);
    } else {
      const subMerged = mergeSmallParts(splitByParagraphs(part), TARGET_CHARS);
      for (const sp of subMerged) {
        if (sp.length <= MAX_CHARS) {
          finalParts.push(sp);
        } else {
          for (let j = 0; j < sp.length; j += TARGET_CHARS) {
            finalParts.push(sp.slice(j, j + TARGET_CHARS));
          }
        }
      }
    }
  }

  if (finalParts.length <= 1) return [chunk];

  const header = embedHeader(documentName, chunk.headingPath);

  return finalParts.map((partText, idx) => ({
    ...chunk,
    content: partText,
    embedText: `${header}\n\n${partText}`,
    title: chunk.title
      ? `${chunk.title} (часть ${idx + 1}/${finalParts.length})`
      : null,
  }));
}
