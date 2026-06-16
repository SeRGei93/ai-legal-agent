/**
 * Тест чанкера: extractChunks vs эталон из parsed.json
 *
 * Фикстуры (document.md — готовый markdown со структурой #### Статья):
 *   Малая: i00400101 — Конвенция ШОС (27 статей)
 *   Крупная: hk0600139 — Кодекс о судоустройстве (191 статья)
 *
 * article_number="0" в parsed.json — служебный чанк-метаданных Python-парсера,
 * исключаем при сверке.
 *
 * Сверка делается при maxChars=5000 (как в Python-эталоне). Отдельный тест
 * проверяет, что при лимите 3000 длинные статьи дробятся на подчанки.
 */

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { extractChunks } from "@/mastra/chunker/markdown";

const ETALON_MAX = 5000;
const STORAGE = path.resolve(__dirname, "../../storage/documents");

interface ParsedChunk {
  article_number: string;
  content_text: string;
  document_name: string;
}
interface ParsedJson {
  document_name: string;
  article_chunks: ParsedChunk[];
}

function loadFixture(folderName: string) {
  const dir = path.join(STORAGE, folderName);
  const markdown = fs.readFileSync(path.join(dir, "document.md"), "utf8");
  const parsed: ParsedJson = JSON.parse(
    fs.readFileSync(path.join(dir, "parsed.json"), "utf8"),
  );
  return { markdown, parsed };
}

function etalonArticles(parsed: ParsedJson): ParsedChunk[] {
  return parsed.article_chunks.filter((c) => c.article_number !== "0");
}

// ---------------------------------------------------------------------------
// Конвенция ШОС — малая фикстура (27 статей)
// ---------------------------------------------------------------------------
describe("chunker: Конвенция ШОС (малая фикстура)", () => {
  const folderName =
    "i00400101_Конвенция_о_привилегиях_и_иммунитетах_Шанхайской_организации_сотрудничества";

  it("количество чанков совпадает с эталоном (без article_number=0)", () => {
    const { markdown, parsed } = loadFixture(folderName);
    const etalon = etalonArticles(parsed);
    const chunks = extractChunks(
      markdown,
      { documentName: etalon[0].document_name },
      ETALON_MAX,
    );
    expect(chunks.length).toBe(etalon.length);
  });

  it("article_number первых чанков совпадает с эталоном", () => {
    const { markdown, parsed } = loadFixture(folderName);
    const etalon = etalonArticles(parsed);
    const chunks = extractChunks(
      markdown,
      { documentName: etalon[0].document_name },
      ETALON_MAX,
    );
    for (let i = 0; i < Math.min(5, etalon.length); i++) {
      expect(chunks[i].articleNumber).toBe(etalon[i].article_number);
    }
  });

  it("у статейных чанков есть смещения и непустой контент", () => {
    const { markdown, parsed } = loadFixture(folderName);
    const etalon = etalonArticles(parsed);
    const chunks = extractChunks(
      markdown,
      { documentName: etalon[0].document_name },
      ETALON_MAX,
    );
    for (const c of chunks) {
      expect(c.content.trim().length).toBeGreaterThan(0);
      expect(c.charStart).not.toBeNull();
      expect(c.charEnd).not.toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------
// Кодекс о судоустройстве — крупная фикстура (191 статья)
// ---------------------------------------------------------------------------
describe("chunker: Кодекс о судоустройстве (крупная фикстура)", () => {
  const folderName =
    "hk0600139_Кодекс_Республики_Беларусь_о_судоустройстве_и_статусе_судей";

  it("количество уникальных статей совпадает с эталоном", () => {
    const { markdown, parsed } = loadFixture(folderName);
    const etalon = etalonArticles(parsed);
    const chunks = extractChunks(
      markdown,
      { documentName: etalon[0].document_name },
      ETALON_MAX,
    );
    const articleNumbers = new Set(chunks.map((c) => c.articleNumber));
    expect(articleNumbers.size).toBe(etalon.length);
  });

  it("лимит соблюдается: длинные статьи дробятся, embedText ≤ chunk_size", () => {
    const { markdown, parsed } = loadFixture(folderName);
    const etalon = etalonArticles(parsed);
    const chunkSize = 3000;
    const chunks = extractChunks(
      markdown,
      { documentName: etalon[0].document_name },
      chunkSize,
    );
    // Длинные статьи разбиты на подчанки (заголовок содержит "(часть N/M)")
    expect(chunks.some((c) => c.title?.includes("(часть"))).toBe(true);
    for (const c of chunks) {
      expect(c.embedText.length).toBeLessThanOrEqual(chunkSize);
    }
  });

  it("документ распознан по статьям (не fallback по абзацам)", () => {
    const { markdown, parsed } = loadFixture(folderName);
    const etalon = etalonArticles(parsed);
    const chunks = extractChunks(
      markdown,
      { documentName: etalon[0].document_name },
      ETALON_MAX,
    );
    // Самостоятельные статьи (не подчанки)
    const mainChunks = chunks.filter((c) => !c.title?.includes("(часть"));
    expect(mainChunks.length).toBeGreaterThan(100);
    expect(mainChunks[0].articleNumber).toBe("1");
  });
});
