/**
 * Тест parseDocxToMarkdown: реальный document.docx из storage/documents.
 * Фикстура: i00400101 — Конвенция ШОС (document.docx присутствует)
 */

import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

// Мокируем логгер (parse.ts использует childLogger)
vi.mock("@/lib/logger", () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
  childLogger: () => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

import { parseDocxToMarkdown } from "@/lib/uploads/parse";

const DOCX_PATH = path.resolve(
  __dirname,
  "../../storage/documents/i00400101_Конвенция_о_привилегиях_и_иммунитетах_Шанхайской_организации_сотрудничества/document.docx",
);

describe("parseDocxToMarkdown", () => {
  it("файл фикстуры существует", () => {
    expect(fs.existsSync(DOCX_PATH)).toBe(true);
  });

  it("возвращает непустой markdown", async () => {
    const buf = fs.readFileSync(DOCX_PATH);
    const md = await parseDocxToMarkdown(buf);
    expect(md).toBeTruthy();
    expect(md.length).toBeGreaterThan(100);
  });

  it("результат содержит текст конвенции", async () => {
    const buf = fs.readFileSync(DOCX_PATH);
    const md = await parseDocxToMarkdown(buf);
    // Документ о ШОС должен содержать слово 'ШОС' или 'Шанхайской'
    expect(md).toMatch(/ШОС|Шанхайской/i);
  });

  it("результат не содержит HTML тегов", async () => {
    const buf = fs.readFileSync(DOCX_PATH);
    const md = await parseDocxToMarkdown(buf);
    // Не должно быть незакрытых HTML тегов в результате
    expect(md).not.toMatch(/<(p|div|span|strong|em)\s*>/i);
  });
});
