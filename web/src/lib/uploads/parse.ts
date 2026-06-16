import { execFile } from "node:child_process";
import path from "node:path";
import os from "node:os";
import { promisify } from "node:util";
import mammoth from "mammoth";
import { childLogger } from "@/lib/logger";
import { cleanupMarkdown } from "@/mastra/chunker/markdown";

const execFileAsync = promisify(execFile);
const log = childLogger({ module: "uploads/parse" });

/**
 * Конвертирует буфер docx в markdown через mammoth (convertToHtml → как markdown).
 * Mammoth не имеет типизированного convertToMarkdown, используем convertToHtml.
 */
export async function parseDocxToMarkdown(buffer: Buffer): Promise<string> {
  const result = await mammoth.convertToHtml({ buffer });

  if (result.messages.length > 0) {
    for (const msg of result.messages) {
      if (msg.type === "warning") {
        log.warn({ message: msg.message }, "mammoth warning");
      } else {
        log.error({ message: msg.message }, "mammoth error");
      }
    }
  }

  // Простое преобразование HTML → markdown (без внешней зависимости)
  const markdown = htmlToMarkdown(result.value);

  // Нормализация юридической структуры (раздел/глава/статья → заголовки),
  // чтобы чанкер разбивал документ по статьям, а не по символам.
  return cleanupMarkdown(markdown);
}

/** Минимальный HTML → Markdown конвертер для документов mammoth */
function htmlToMarkdown(html: string): string {
  return html
    // Заголовки
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, "# $1\n\n")
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "## $1\n\n")
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, "### $1\n\n")
    .replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, "#### $1\n\n")
    .replace(/<h5[^>]*>([\s\S]*?)<\/h5>/gi, "##### $1\n\n")
    .replace(/<h6[^>]*>([\s\S]*?)<\/h6>/gi, "###### $1\n\n")
    // Жирный
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, "**$1**")
    .replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, "**$1**")
    // Курсив
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, "_$1_")
    .replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, "_$1_")
    // Ссылки
    .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, "[$2]($1)")
    // Параграфы
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, "$1\n\n")
    // Списки
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "- $1\n")
    .replace(/<\/?[ou]l[^>]*>/gi, "\n")
    // Перенос строки
    .replace(/<br\s*\/?>/gi, "\n")
    // Удалить все оставшиеся теги
    .replace(/<[^>]+>/g, "")
    // Декодировать HTML entities
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    // Убрать множественные пустые строки
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Конвертирует .doc файл в .docx через LibreOffice headless.
 * Возвращает путь к результирующему .docx файлу.
 */
export async function convertDocToDocx(inputPath: string): Promise<string> {
  const outDir = os.tmpdir();
  const basename = path.basename(inputPath, path.extname(inputPath));
  const outputPath = path.join(outDir, `${basename}.docx`);

  try {
    await execFileAsync("soffice", [
      "--headless",
      "--convert-to",
      "docx",
      "--outdir",
      outDir,
      inputPath,
    ]);
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === "ENOENT") {
      throw new Error(
        "LibreOffice не установлен, сохраните файл в формате .docx",
      );
    }
    log.error({ err, inputPath }, "soffice conversion failed");
    throw new Error(`Ошибка конвертации .doc файла: ${error.message}`);
  }

  return outputPath;
}

/** Структурные заголовки документа — это не название документа. */
const STRUCTURAL_HEADING = /^(?:Раздел|Часть|Глава|Статья)(?:\s|$)/i;

/** Дата принятия из шапки: "26 июля 1999 г." */
const DATE_RE =
  /\b(\d{1,2}\s+(?:январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентябр|октябр|ноябр|декабр)[а-я]*\s+\d{4}\s*г\.)/i;
/** Официальный номер из шапки: "№ 296-З", "№ 165" */
const NUMBER_RE = /№\s*([0-9][0-9A-Za-zА-Яа-яЁё/-]*)/;

export interface DocMeta {
  /** Название документа (из шапки docx) */
  title: string;
  /** Дата принятия ("26 июля 1999 г.") или null */
  adoptionDate: string | null;
  /** Официальный номер ("296-З") или null */
  docNumber: string | null;
}

/**
 * Извлекает метаданные из шапки нормализованного markdown (после cleanupMarkdown,
 * баннер ИПС ЭТАЛОН уже снят). Название — первая содержательная строка; дату и
 * номер ищем в первых строках преамбулы (до первого структурного заголовка).
 */
export function extractDocMeta(filename: string, markdown: string): DocMeta {
  const lines = markdown
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // Содержательные строки преамбулы (без markdown-разметки)
  const content = lines
    .slice(0, 15)
    .map((l) => l.replace(/^#{1,6}\s+/, "").replace(/\*\*/g, "").trim())
    .filter((l) => l && !STRUCTURAL_HEADING.test(l) && !l.startsWith("("));

  // Тип акта (ПОСТАНОВЛЕНИЕ/ЗАКОН/УКАЗ…) — это не название; название таких актов
  // идёт строкой-предметом «О …». Для кодексов/конвенций название — первая строка.
  const ACT_TYPE =
    /^(ПОСТАНОВЛЕНИЕ|ЗАКОН|УКАЗ|ДЕКРЕТ|РЕШЕНИЕ|ПРИКАЗ|РАСПОРЯЖЕНИЕ|ДИРЕКТИВА|ОБРАЩЕНИЕ)(?:\s|$)/;
  const SUBJECT = /^[«"“]?Об?\s/;

  let title = "";
  const first = content[0];
  if (first && ACT_TYPE.test(first)) {
    title = content.find((l) => SUBJECT.test(l)) ?? first;
  } else {
    title = first ?? "";
  }
  if (!title) title = path.basename(filename, path.extname(filename));

  // Дата и номер — из официальной строки принятия в преамбуле
  // ("26 июля 1999 г. № 296-З"). Номер берём из той же строки, что и дату,
  // чтобы не схватить номер изменяющего акта из раздела «Изменения и дополнения».
  let adoptionDate: string | null = null;
  let docNumber: string | null = null;
  let parenDepth = 0; // пропускаем многострочные скобки (референдумные пояснения)
  for (const line of lines.slice(0, 15)) {
    if (line.startsWith("#")) break;
    if (/^Изменения и дополнения/i.test(line)) break;
    const insideParen = parenDepth > 0;
    parenDepth += (line.match(/\(/g)?.length ?? 0) - (line.match(/\)/g)?.length ?? 0);
    if (insideParen || line.startsWith("(")) continue;
    const dm = DATE_RE.exec(line);
    if (dm) {
      adoptionDate = dm[1].replace(/\s+/g, " ").trim();
      const nm = NUMBER_RE.exec(line);
      if (nm) docNumber = nm[1].trim();
      break;
    }
  }

  return { title, adoptionDate, docNumber };
}
