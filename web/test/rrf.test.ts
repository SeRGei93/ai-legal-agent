import { describe, it, expect, vi } from "vitest";

// Мокируем DB-зависимые модули до любых импортов из @/mastra/search
vi.mock("@/lib/db", () => ({
  pool: { query: vi.fn() },
  db: {},
}));
vi.mock("@/lib/settings/service", () => ({
  settingsService: {
    get: vi.fn(),
    getOpenRouterConfig: vi.fn(),
  },
}));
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

import { fuse, filterByThreshold, type Fused } from "@/mastra/search/index";
import { sourceKey, type RawSearchRow } from "@/mastra/search/sql";

// Константы из search/index.ts (порт rag/.../rrf.go)
const RRF_K = 60;
const DENSE_WEIGHT = 0.7;
const FTS_WEIGHT = 0.3;
const SCORE_THRESHOLD = 0.35;

/** Синтетическая строка результата поиска */
function makeRow(overrides: Partial<RawSearchRow> = {}): RawSearchRow {
  return {
    chunk_id: 1,
    document_id: 1,
    chunk_index: 0,
    article_number: null,
    score: 0.9,
    text: "текст",
    document_name: "Тестовый документ",
    heading_path: null,
    ...overrides,
  };
}

describe("sourceKey", () => {
  it("возвращает art:<doc>:<number> если article_number задан", () => {
    const row = makeRow({ document_id: 1, article_number: "42", chunk_id: 99 });
    expect(sourceKey(row)).toBe("art:1:42");
  });

  it("возвращает chunk:<id> если article_number = null", () => {
    const row = makeRow({ article_number: null, chunk_id: 7 });
    expect(sourceKey(row)).toBe("chunk:7");
  });
});

describe("fuse — RRF формула", () => {
  it("RRF score для rank=0 в dense = DENSE_WEIGHT / (K + 1)", () => {
    const row = makeRow({ chunk_id: 1, score: 0.95 });
    const fused = fuse([row], []);
    expect(fused).toHaveLength(1);
    const expected = DENSE_WEIGHT * (1 / (RRF_K + 0 + 1));
    expect(fused[0].rrf).toBeCloseTo(expected, 10);
  });

  it("RRF score для rank=0 в fts = FTS_WEIGHT / (K + 1)", () => {
    const row = makeRow({ chunk_id: 2, score: 0.5 });
    const fused = fuse([], [row]);
    expect(fused).toHaveLength(1);
    const expected = FTS_WEIGHT * (1 / (RRF_K + 0 + 1));
    expect(fused[0].rrf).toBeCloseTo(expected, 10);
  });

  it("при совпадении ключа dense+fts rrf суммируются", () => {
    const row = makeRow({ chunk_id: 3, score: 0.8 });
    const fused = fuse([row], [row]);
    expect(fused).toHaveLength(1);
    const denseScore = DENSE_WEIGHT * (1 / (RRF_K + 0 + 1));
    const ftsScore = FTS_WEIGHT * (1 / (RRF_K + 0 + 1));
    expect(fused[0].rrf).toBeCloseTo(denseScore + ftsScore, 10);
  });

  it("denseSim берётся из score dense-результата", () => {
    const row = makeRow({ chunk_id: 4, score: 0.77 });
    const fused = fuse([row], []);
    expect(fused[0].denseSim).toBe(0.77);
  });

  it("fts-only результат не имеет denseSim", () => {
    const row = makeRow({ chunk_id: 5, score: 0.3 });
    const fused = fuse([], [row]);
    expect(fused[0].denseSim).toBeUndefined();
  });

  it("результаты отсортированы по убыванию rrf", () => {
    // row1 занимает rank=0 в dense → наибольший score
    const row1 = makeRow({ chunk_id: 10, score: 0.95 });
    const row2 = makeRow({ chunk_id: 11, score: 0.7 });
    const row3 = makeRow({ chunk_id: 12, score: 0.5 });
    const fused = fuse([row1, row2, row3], []);
    expect(fused[0].row.chunk_id).toBe(10);
    expect(fused[1].row.chunk_id).toBe(11);
    expect(fused[2].row.chunk_id).toBe(12);
    expect(fused[0].rrf).toBeGreaterThan(fused[1].rrf);
    expect(fused[1].rrf).toBeGreaterThan(fused[2].rrf);
  });

  it("разные chunk_id = разные ключи (оба попадают в результат)", () => {
    const rowA = makeRow({ chunk_id: 20, article_number: null });
    const rowB = makeRow({ chunk_id: 21, article_number: null });
    const fused = fuse([rowA], [rowB]);
    expect(fused).toHaveLength(2);
  });
});

describe("filterByThreshold", () => {
  it("при ≤3 результатах не фильтрует (все проходят)", () => {
    const items: Fused[] = [
      { row: makeRow({ chunk_id: 1 }), denseSim: 0.1, rrf: 0.01 },
      { row: makeRow({ chunk_id: 2 }), denseSim: 0.2, rrf: 0.009 },
    ];
    expect(filterByThreshold(items)).toHaveLength(2);
  });

  it("фильтрует по порогу 0.35 при >3 результатах", () => {
    const items: Fused[] = [
      { row: makeRow({ chunk_id: 1 }), denseSim: 0.9, rrf: 0.01 },
      { row: makeRow({ chunk_id: 2 }), denseSim: 0.6, rrf: 0.009 },
      { row: makeRow({ chunk_id: 3 }), denseSim: 0.4, rrf: 0.008 },
      { row: makeRow({ chunk_id: 4 }), denseSim: 0.2, rrf: 0.007 }, // ниже порога
    ];
    const filtered = filterByThreshold(items);
    // denseSim=0.2 < 0.35 → отфильтрован
    expect(filtered).toHaveLength(3);
    expect(filtered.every((f) => (f.denseSim ?? 1) >= SCORE_THRESHOLD)).toBe(true);
  });

  it("fts-only (denseSim=undefined) всегда проходят фильтр", () => {
    const items: Fused[] = [
      { row: makeRow({ chunk_id: 1 }), denseSim: 0.9, rrf: 0.01 },
      { row: makeRow({ chunk_id: 2 }), denseSim: 0.7, rrf: 0.009 },
      { row: makeRow({ chunk_id: 3 }), denseSim: 0.5, rrf: 0.008 },
      { row: makeRow({ chunk_id: 4 }), denseSim: 0.1, rrf: 0.007 }, // ниже порога
      { row: makeRow({ chunk_id: 5 }), denseSim: undefined, rrf: 0.005 }, // fts-only
    ];
    const filtered = filterByThreshold(items);
    const ids = filtered.map((f) => f.row.chunk_id);
    expect(ids).toContain(5); // fts-only прошёл
    expect(ids).not.toContain(4); // ниже порога отфильтрован
  });

  it("фолбэк на топ-3 если все после фильтра оказываются ниже MIN_RESULTS", () => {
    // Все результаты ниже порога → должны вернуться первые 3
    const items: Fused[] = [
      { row: makeRow({ chunk_id: 1 }), denseSim: 0.1, rrf: 0.01 },
      { row: makeRow({ chunk_id: 2 }), denseSim: 0.09, rrf: 0.009 },
      { row: makeRow({ chunk_id: 3 }), denseSim: 0.08, rrf: 0.008 },
      { row: makeRow({ chunk_id: 4 }), denseSim: 0.07, rrf: 0.007 },
    ];
    const filtered = filterByThreshold(items);
    // Все < 0.35, filtered.length=0 < 3, возвращаем items.slice(0, 3)
    expect(filtered).toHaveLength(3);
    expect(filtered.map((f) => f.row.chunk_id)).toEqual([1, 2, 3]);
  });
});
