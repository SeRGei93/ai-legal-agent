/**
 * Извлечение метаданных НПА через LLM (OpenRouter) для карточки модерации.
 *
 * Один промт (meta-prompt.ts) обслуживает три точки:
 *  - upload: createUpload() — best-effort, при сбое LLM → детерминированный фолбэк;
 *  - manual: кнопка в модалке одобрения — строгий вызов (extractMetaViaLLM бросает,
 *    чтобы UI показал «настройте ключ»/ошибку, а не молча подставил regex);
 *  - batch:  CLI extract-meta-corpus.ts.
 *
 * Модель — extraction_model из настроек (выбирается в /admin/settings отдельно
 * от classification_model). Извлекаем ТОЛЬКО из текста документа: бэкфилл — это
 * regex по тексту, не «знания».
 */

import { generateText } from "ai";
import { resolveExtractionModel } from "@/mastra/provider";
import { parseRuDate } from "@/lib/versions/dates";
import { childLogger } from "@/lib/logger";
import { extractDocMeta } from "./parse";
import {
  META_SYSTEM_PROMPT,
  buildMetaUserMessage,
  type ModerationMeta,
} from "./meta-prompt";

const log = childLogger({ module: "uploads/extract-meta" });

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Достаёт JSON-объект из ответа LLM (срезает текст вокруг). */
function extractJSON(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return text.trim();
  return text.slice(start, end + 1);
}

function str(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 ? t.slice(0, max) : null;
}

function isoOrNull(v: unknown): string | null {
  return typeof v === "string" && ISO_DATE_RE.test(v.trim()) ? v.trim() : null;
}

export interface ExtractMetaInput {
  /** Имя папки / файла (контекст имени документа). */
  folder: string;
  /** regnum — берётся отдельно (префикс папки), LLM не извлекает. */
  regnum: string;
  /** Нормализованный markdown документа. */
  markdown: string;
}

/** Детерминированные метаданные из текста (regex по шапке) — фолбэк/бэкфилл. */
function deterministicMeta(input: ExtractMetaInput): ModerationMeta {
  const m = extractDocMeta(input.folder, input.markdown);
  return {
    name: m.title,
    docNumber: m.docNumber,
    adoptionDate: m.adoptionDate,
    status: "current",
    inForceFrom: parseRuDate(m.adoptionDate),
    inForceTo: null,
    amendingAct: null,
    versionLabel: null,
  };
}

/** Нормализация ответа LLM с бэкфиллом из детерминированных полей. */
function normalize(
  raw: Record<string, unknown>,
  det: ModerationMeta,
): ModerationMeta {
  const status = raw.status === "upcoming" ? "upcoming" : "current";
  const adoptionDate = str(raw.adoptionDate, 100) ?? det.adoptionDate;
  return {
    name: str(raw.name, 1000) ?? det.name,
    docNumber: str(raw.docNumber, 200) ?? det.docNumber,
    adoptionDate,
    status,
    inForceFrom: isoOrNull(raw.inForceFrom) ?? parseRuDate(adoptionDate),
    inForceTo: isoOrNull(raw.inForceTo),
    amendingAct: str(raw.amendingAct, 500),
    versionLabel: null,
  };
}

/**
 * Строгое LLM-извлечение: БРОСАЕТ при отсутствии ключа / ошибке API / невалидном
 * JSON. Используется ручной кнопкой в модалке, чтобы проблема была видна.
 */
export async function extractMetaViaLLM(
  input: ExtractMetaInput,
): Promise<ModerationMeta> {
  const det = deterministicMeta(input);
  const model = await resolveExtractionModel();
  const { text } = await generateText({
    model,
    system: META_SYSTEM_PROMPT,
    prompt: buildMetaUserMessage(input),
    temperature: 0.1,
    maxOutputTokens: 600,
  });
  const raw = JSON.parse(extractJSON(text)) as Record<string, unknown>;
  return normalize(raw, det);
}

/**
 * Best-effort извлечение: при любом сбое LLM возвращает детерминированный
 * результат (загрузка не должна падать из-за LLM).
 */
export async function extractModerationMeta(
  input: ExtractMetaInput,
): Promise<ModerationMeta> {
  try {
    return await extractMetaViaLLM(input);
  } catch (err) {
    log.warn(
      { err, folder: input.folder },
      "extractModerationMeta: LLM-извлечение не удалось, детерминированный фолбэк",
    );
    return deterministicMeta(input);
  }
}
