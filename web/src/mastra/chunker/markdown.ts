/**
 * Извлечение чанков из Markdown документа.
 *
 * Режимы:
 * 1. Короткий документ (≤ chunkSize) — один чанк целиком.
 * 2. Документ со статьями (#### Статья N.) — по статьям.
 * 3. Документ с главами (### Глава N.) — по главам.
 * 4. Документ без структуры — по абзацам.
 *
 * Чанк несёт смещения [charStart, charEnd) в нормализованном тексте
 * (= document_texts.full_text) — для подсветки фрагмента при показе.
 */

import { DEFAULT_CHUNK_SIZE, maxContentChars } from "./config";
import { splitLongArticle } from "./text_splitter";
import type { DocChunk } from "./types";

// ---------------------------------------------------------------------------
// Вспомогательные типы
// ---------------------------------------------------------------------------
type MarkdownItem = [pos: number, num: string, name: string];

export interface ChunkerMeta {
  /** Полное название документа (для контекстного заголовка эмбеддинга) */
  documentName: string;
}

/**
 * Извлекает чанки из нормализованного Markdown.
 */
export function extractChunks(
  markdown: string,
  meta: ChunkerMeta,
  chunkSize: number = DEFAULT_CHUNK_SIZE,
): DocChunk[] {
  const { documentName } = meta;
  const text = markdown.trim();
  if (text.length === 0) return [];

  // Короткий документ — целиком в один чанк, без нарезки
  if (text.length <= chunkSize) {
    return [wholeDocChunk(text, documentName, markdown)];
  }

  // По статьям → по главам → по абзацам
  let chunks = extractByArticles(markdown, documentName, chunkSize);
  if (chunks.length > 0) return chunks;

  chunks = extractByChapters(markdown, documentName, chunkSize);
  if (chunks.length > 0) return chunks;

  return extractByParagraphs(markdown, documentName, maxContentChars(chunkSize));
}

/** Один чанк = весь документ (смещения 0..длина исходного markdown). */
function wholeDocChunk(
  content: string,
  documentName: string,
  fullMarkdown: string,
): DocChunk {
  return {
    content,
    embedText: `${documentName}\n\n${content}`,
    title: null,
    headingPath: null,
    articleNumber: null,
    charStart: 0,
    charEnd: fullMarkdown.length,
  };
}

// ---------------------------------------------------------------------------
// Очистка Markdown (после конвертации docx→md через mammoth)
// ---------------------------------------------------------------------------

/** Строки баннера ИПС ЭТАЛОН в начале экспорта (не часть документа). */
const ETALON_BANNER =
  /^(?:Официальная правовая информация\.?|Информационно-поисковая система .*ЭТАЛОН.*|\s*Национальный центр законодательства.*)$/;

/**
 * Очищает и нормализует Markdown документа после конвертации docx→md (mammoth).
 *
 * Ключевой момент структуры docx из ЭТАЛОН: реальные заголовки (раздел/глава/
 * статья) в теле документа выделены **жирным**, тогда как оглавление
 * ("СОДЕРЖАНИЕ") идёт обычным текстом. Поэтому нормализуем ТОЛЬКО жирные
 * варианты — так в `#### Статья N.` превращаются настоящие статьи, а пункты
 * оглавления остаются абзацами и не создают дублирующих чанков.
 */
export function cleanupMarkdown(md: string): string {
  // Шаг 0: снять баннер ИПС ЭТАЛОН (первые служебные строки экспорта)
  {
    const lines = md.split("\n");
    let i = 0;
    while (i < Math.min(6, lines.length)) {
      const l = lines[i].trim();
      if (l === "" || ETALON_BANNER.test(l)) i++;
      else break;
    }
    md = lines.slice(i).join("\n");
  }

  // Шаг 1: убрать баннерную таблицу в начале (первые строки с | ... |)
  const lines = md.split("\n");
  let startLine = 0;
  for (let i = 0; i < Math.min(10, lines.length); i++) {
    if (lines[i].trim().startsWith("|") && lines[i].includes("|")) {
      startLine = i + 1;
    }
  }
  md = lines.slice(startLine).join("\n");

  // Шаг 2: убрать изображения
  md = md.replace(/!\[.*?\]\(data:image[^)]*\)/g, "");
  md = md.replace(/!\[.*?\]\(media\/[^)]*\)/g, "");

  // Шаг 3: убрать строки из неразрывных пробелов
  md = md.replace(/^\s*[  ]+\s*$/gm, "");

  // Имена заголовков — negative lookahead, чтобы название одного уровня не
  // "съело" заголовок следующего уровня, если у него нет собственного названия.
  const KW = "(?:РАЗДЕЛ|ЧАСТЬ|ГЛАВА|Глава|Статья)";

  // -------------------------------------------------------------------------
  // Шаг 4: РАЗДЕЛ / ЧАСТЬ → ## Раздел|Часть N. НАЗВАНИЕ
  // -------------------------------------------------------------------------
  const sectionName = (kw: string): string =>
    kw.toUpperCase() === "ЧАСТЬ" ? "Часть" : "Раздел";

  // 4a: двухстрочно — **РАЗДЕЛ I** \n **НАЗВАНИЕ**
  md = md.replace(
    new RegExp(
      `\\*\\*\\s*(РАЗДЕЛ|ЧАСТЬ)\\s+([IVXLCDM\\d]+)\\.?\\s*\\*\\*\\s*\\n+\\*\\*\\s*(?!${KW})([^*\\n]+?)\\s*\\*\\*`,
      "gi",
    ),
    (_, kw, num, name) => `\n## ${sectionName(kw)} ${num}. ${name.trim()}\n`,
  );
  // 4b: одной строкой — **РАЗДЕЛ I. НАЗВАНИЕ** / **РАЗДЕЛ I НАЗВАНИЕ**
  md = md.replace(
    /\*\*\s*(РАЗДЕЛ|ЧАСТЬ)\s+([IVXLCDM\d]+)\.?\s+([^*\n]+?)\s*\*\*/gi,
    (_, kw, num, name) => `\n## ${sectionName(kw)} ${num}. ${name.trim()}\n`,
  );
  // 4c: без названия — **РАЗДЕЛ I**
  md = md.replace(
    /\*\*\s*(РАЗДЕЛ|ЧАСТЬ)\s+([IVXLCDM\d]+)\.?\s*\*\*/gi,
    (_, kw, num) => `\n## ${sectionName(kw)} ${num}.\n`,
  );

  // -------------------------------------------------------------------------
  // Шаг 5: ГЛАВА → ### Глава N. Название
  // -------------------------------------------------------------------------
  // 5a: двухстрочно — **ГЛАВА 1** \n **Название**
  md = md.replace(
    new RegExp(
      `\\*\\*\\s*ГЛАВА\\s+(\\d+[\\d/]*)\\.?\\s*\\*\\*\\s*\\n+\\*\\*\\s*(?!${KW})([^*\\n]+?)\\s*\\*\\*`,
      "gi",
    ),
    (_, num, name) => `\n### Глава ${num}. ${name.trim()}\n`,
  );
  // 5b: одной строкой — **ГЛАВА 1. Название** / **ГЛАВА 1 Название**
  md = md.replace(
    /\*\*\s*ГЛАВА\s+(\d+[\d/]*)\.?\s+([^*\n]+?)\s*\*\*/gi,
    (_, num, name) => `\n### Глава ${num}. ${name.trim()}\n`,
  );
  // 5c: без названия — **ГЛАВА 1**
  md = md.replace(
    /\*\*\s*ГЛАВА\s+(\d+[\d/]*)\.?\s*\*\*/gi,
    (_, num) => `\n### Глава ${num}.\n`,
  );

  // -------------------------------------------------------------------------
  // Шаг 6: Статья → #### Статья N. [Заголовок]
  // -------------------------------------------------------------------------
  // 6a: заголовок внутри жирного — **Статья N. Заголовок**
  md = md.replace(
    /\*\*\s*Статья\s+([IVXLCDM]+|[\d/]+(?:\^\d+\^)?)\.\s+([^*\n]+?)\s*\*\*/gi,
    (_, num, title) => `\n#### Статья ${num}. ${title.trim()}\n`,
  );
  // 6b: **Статья N.** текст… — заголовок отдельно, текст уходит в тело абзацем
  md = md.replace(
    /\*\*\s*Статья\s+([IVXLCDM]+|[\d/]+(?:\^\d+\^)?)\.?\s*\*\*[ \t]*(.*)/gi,
    (_, num, rest) =>
      rest.trim()
        ? `\n#### Статья ${num}.\n\n${rest.trim()}`
        : `\n#### Статья ${num}.\n`,
  );

  // Шаг 7: убрать trailing таблицу-подпись (блок с подписантами в конце)
  md = md.replace(/\|[^|]+\|[^|]+\|\s*$/, "");

  // Шаг 8: убрать пустой bold ** ** и ****
  md = md.replace(/\*\*\s*\*\*/g, "");

  // Шаг 9: убрать декоративные линии из \_\_\_\_\_
  md = md.replace(/^[\\_]+$/gm, "");

  // Шаг 10: схлопнуть 3+ пустые строки → 2
  md = md.replace(/\n{3,}/g, "\n\n");

  return md.trim();
}

// ---------------------------------------------------------------------------
// Извлечение по статьям
// ---------------------------------------------------------------------------

function extractByArticles(
  markdown: string,
  documentName: string,
  chunkSize: number,
): DocChunk[] {
  const articleRegex =
    /^####\s+Статья\s+([IVXLCDMivxlcdm]+|[\d/]+(?:\^\d+\^)?)\.?[ \t]*(.*)/gm;
  const sectionRegex = /^##\s+(?:Раздел|Часть)\s+([IVXІіivx]+|\d+)\.[ \t]*(.*)/gm;
  const chapterRegex = /^###\s+Глава\s+(\d+[\d/]*(?:\^\d+\^)?)\.?[ \t]*(.*)/gm;

  const matches = [...markdown.matchAll(articleRegex)];
  if (matches.length === 0) return [];

  const sections: MarkdownItem[] = [...markdown.matchAll(sectionRegex)].map(
    (m) => [m.index!, m[1], m[2].trim()],
  );
  const chapters: MarkdownItem[] = [...markdown.matchAll(chapterRegex)].map(
    (m) => [m.index!, m[1], m[2].trim()],
  );

  const chunks: DocChunk[] = [];

  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const articleNumber = match[1];
    const articleTitleText = match[2].trim();

    const start = match.index!;
    let end = i + 1 < matches.length ? matches[i + 1].index! : markdown.length;

    // Обрезаем если встречается глава/раздел между start и end
    const boundaries = findBoundariesBetween(
      markdown,
      start,
      end,
      sectionRegex,
      chapterRegex,
    );
    for (const boundary of boundaries) {
      if (boundary < end) end = boundary;
    }

    const content = markdown.slice(start, end).trim();
    const currentSection = findCurrent(sections, start);
    const currentChapter = findCurrent(chapters, start);

    const headingPath = buildPath(
      currentSection,
      currentChapter,
      `Ст.${articleNumber}`,
    );
    const title = articleTitleText
      ? `Статья ${articleNumber}. ${articleTitleText}`
      : `Статья ${articleNumber}`;

    const chunk: DocChunk = {
      content,
      embedText: buildEmbedText(documentName, headingPath, content),
      title,
      headingPath,
      articleNumber,
      charStart: start,
      charEnd: end,
    };

    pushMaybeSplit(chunks, chunk, documentName, chunkSize);
  }

  return chunks;
}

// ---------------------------------------------------------------------------
// Извлечение по главам
// ---------------------------------------------------------------------------

function extractByChapters(
  markdown: string,
  documentName: string,
  chunkSize: number,
): DocChunk[] {
  const chapterRegex = /^###\s+Глава\s+(\d+[\d/]*(?:\^\d+\^)?)\.?[ \t]*(.*)/gm;
  const sectionRegex = /^##\s+(?:Раздел|Часть)\s+([IVXІіivx]+|\d+)\.[ \t]*(.*)/gm;

  const matches = [...markdown.matchAll(chapterRegex)];
  if (matches.length === 0) return [];

  const sections: MarkdownItem[] = [...markdown.matchAll(sectionRegex)].map(
    (m) => [m.index!, m[1], m[2].trim()],
  );

  const chunks: DocChunk[] = [];

  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const chapterNumber = match[1];
    const chapterName = match[2].trim();

    const start = match.index!;
    const end =
      i + 1 < matches.length ? matches[i + 1].index! : markdown.length;

    const content = markdown.slice(start, end).trim();
    const currentSection = findCurrent(sections, start);

    const headingPath = buildPath(currentSection, null, `Глава ${chapterNumber}`);
    const title = chapterName
      ? `Глава ${chapterNumber}. ${chapterName}`
      : `Глава ${chapterNumber}`;

    const chunk: DocChunk = {
      content,
      embedText: buildEmbedText(documentName, headingPath, content),
      title,
      headingPath,
      articleNumber: chapterNumber,
      charStart: start,
      charEnd: end,
    };

    pushMaybeSplit(chunks, chunk, documentName, chunkSize);
  }

  return chunks;
}

// ---------------------------------------------------------------------------
// Извлечение по абзацам (документ без структуры)
// ---------------------------------------------------------------------------

function extractByParagraphs(
  markdown: string,
  documentName: string,
  targetSize: number,
): DocChunk[] {
  // абзацы со смещениями в исходном markdown
  const paras: { text: string; start: number; end: number }[] = [];
  let cursor = 0;
  for (const raw of markdown.split("\n\n")) {
    const trimmed = raw.trim();
    if (trimmed) {
      const offset = raw.indexOf(trimmed);
      paras.push({
        text: trimmed,
        start: cursor + offset,
        end: cursor + offset + trimmed.length,
      });
    }
    cursor += raw.length + 2; // +2 — разделитель "\n\n"
  }
  if (paras.length === 0) return [];

  // Группируем абзацы до targetSize
  const groups: { text: string; start: number; end: number }[] = [];
  let cur: typeof paras = [];
  let curLen = 0;
  const flush = () => {
    if (cur.length > 0) {
      groups.push({
        text: cur.map((p) => p.text).join("\n\n"),
        start: cur[0].start,
        end: cur[cur.length - 1].end,
      });
      cur = [];
      curLen = 0;
    }
  };
  for (const para of paras) {
    if (para.text.length > targetSize) {
      flush();
      groups.push(para);
      continue;
    }
    if (curLen + para.text.length > targetSize && cur.length > 0) flush();
    cur.push(para);
    curLen += para.text.length;
  }
  flush();

  return groups.map((g) => ({
    content: g.text,
    embedText: `${documentName}\n\n${g.text}`,
    title: null,
    headingPath: null,
    articleNumber: null,
    charStart: g.start,
    charEnd: g.end,
  }));
}

/** Добавляет чанк, при превышении лимита — разбивает на подчанки. */
function pushMaybeSplit(
  out: DocChunk[],
  chunk: DocChunk,
  documentName: string,
  chunkSize: number,
): void {
  if (chunk.content.length > maxContentChars(chunkSize)) {
    out.push(...splitLongArticle(chunk, documentName, chunkSize));
  } else {
    out.push(chunk);
  }
}

// ---------------------------------------------------------------------------
// Утилиты
// ---------------------------------------------------------------------------

/** Находит последний раздел/главу перед позицией. */
function findCurrent(
  items: MarkdownItem[],
  position: number,
): MarkdownItem | null {
  let result: MarkdownItem | null = null;
  for (const item of items) {
    if (item[0] < position) result = item;
    else break;
  }
  return result;
}

/** Находит границы (разделы/главы) между start и end. */
function findBoundariesBetween(
  text: string,
  start: number,
  end: number,
  ...patterns: RegExp[]
): number[] {
  const boundaries: number[] = [];
  for (const pattern of patterns) {
    const re = new RegExp(pattern.source, "gm");
    for (const m of text.matchAll(re)) {
      const pos = m.index!;
      if (pos > start && pos < end) boundaries.push(pos);
    }
  }
  return boundaries.sort((a, b) => a - b);
}

/** Строит иерархический путь "Раздел I → Глава 1 → Ст.5". */
function buildPath(
  section: MarkdownItem | null,
  chapter: MarkdownItem | null,
  suffix: string,
): string {
  const parts: string[] = [];
  if (section) parts.push(`Раздел ${section[1]}`);
  if (chapter) parts.push(`Глава ${chapter[1]}`);
  parts.push(suffix);
  return parts.join(" → ");
}

/** Контекстный текст для эмбеддинга: "Название | путь\n\nконтент". */
function buildEmbedText(
  documentName: string,
  headingPath: string | null,
  content: string,
): string {
  const header = headingPath ? `${documentName} | ${headingPath}` : documentName;
  return `${header}\n\n${content}`;
}
