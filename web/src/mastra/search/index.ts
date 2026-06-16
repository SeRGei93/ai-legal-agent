import { embedText } from "@/mastra/provider";
import { pool } from "@/lib/db";
import { logger } from "@/lib/logger";
import {
  searchDense,
  searchFts,
  sourceKey,
  type RawSearchRow,
} from "./sql";

/** Область поиска по редакциям: действующая / будущая / прошлые. */
export type SearchScope = "current" | "upcoming" | "historical";

/** Маппинг области поиска на значение document_versions.status. */
function scopeToStatus(scope: SearchScope): "current" | "upcoming" | "past" {
  if (scope === "upcoming") return "upcoming";
  if (scope === "historical") return "past";
  return "current";
}

// Константы (порт rag/.../rrf.go, filter.go, di/usecases.go)
const RRF_K = 60;
const DENSE_WEIGHT = 0.7;
const FTS_WEIGHT = 0.3;
const SCORE_THRESHOLD = 0.35;
const MIN_RESULTS = 3;
const LIMIT_SQL = 50; // лимит на уровне SQL
const LIMIT_PER_QUERY = 20; // финальный лимит на запрос
const PREVIEW_CHARS = 5000;

// Гибрид по умолчанию включён (план: dense + FTS + RRF); env может выключить.
const USE_HYBRID = process.env.SEARCH_USE_HYBRID !== "false";

export interface SearchResult {
  documentId: number;
  chunkId: number;
  chunkIndex: number;
  articleNumber: string | null;
  documentName: string;
  headingPath: string | null;
  score: number; // RRF score
  url: string;
  text: string;
  /** У закона есть будущая (ещё не вступившая в силу) редакция */
  hasUpcomingVersion: boolean;
  /** Дата вступления будущей редакции в силу (ISO) или null */
  upcomingFrom: string | null;
}

export interface Fused {
  row: RawSearchRow;
  denseSim?: number; // косинусная близость (только если результат из dense)
  rrf: number;
}

/** Объединяет уникальные результаты, приоритет у первого набора (domain). */
function mergeUnique(primary: RawSearchRow[], secondary: RawSearchRow[]): RawSearchRow[] {
  const seen = new Set(primary.map(sourceKey));
  const extra = secondary.filter((r) => !seen.has(sourceKey(r)));
  return [...primary, ...extra];
}

/** Dense с доменным фильтром и фолбэком на глобальный при < 3 результатах. */
async function domainAwareDense(
  vector: number[],
  domains: string[],
  status: string,
): Promise<RawSearchRow[]> {
  if (domains.length === 0) return searchDense(vector, LIMIT_SQL, status, []);
  const domainResults = await searchDense(vector, LIMIT_SQL, status, domains);
  if (domainResults.length < MIN_RESULTS) {
    const global = await searchDense(vector, LIMIT_SQL, status, []);
    return mergeUnique(domainResults, global);
  }
  return domainResults;
}

/** FTS с той же доменной логикой и фолбэком. */
async function domainAwareFts(
  query: string,
  domains: string[],
  status: string,
): Promise<RawSearchRow[]> {
  if (domains.length === 0) return searchFts(query, LIMIT_SQL, status, []);
  const domainResults = await searchFts(query, LIMIT_SQL, status, domains);
  if (domainResults.length < MIN_RESULTS) {
    const global = await searchFts(query, LIMIT_SQL, status, []);
    return mergeUnique(domainResults, global);
  }
  return domainResults;
}

/**
 * Для набора законов (document_id) определяет, у каких есть будущая редакция,
 * и дату её вступления в силу. Возвращает map documentId → upcomingFrom.
 */
async function fetchUpcomingHints(
  documentIds: number[],
): Promise<Map<number, string | null>> {
  const map = new Map<number, string | null>();
  if (documentIds.length === 0) return map;
  const { rows } = await pool.query(
    `SELECT document_id, MIN(in_force_from) AS upcoming_from
       FROM document_versions
      WHERE status = 'upcoming' AND document_id = ANY($1::bigint[])
      GROUP BY document_id`,
    [documentIds],
  );
  for (const r of rows as { document_id: number; upcoming_from: string | null }[]) {
    map.set(Number(r.document_id), r.upcoming_from ?? null);
  }
  return map;
}

/** RRF-слияние dense и FTS по рангам. */
export function fuse(dense: RawSearchRow[], fts: RawSearchRow[]): Fused[] {
  const map = new Map<string, Fused>();

  dense.forEach((row, rank) => {
    const key = sourceKey(row);
    const term = DENSE_WEIGHT * (1 / (RRF_K + rank + 1));
    const existing = map.get(key);
    if (existing) existing.rrf += term;
    else map.set(key, { row, denseSim: row.score, rrf: term });
  });

  fts.forEach((row, rank) => {
    const key = sourceKey(row);
    const term = FTS_WEIGHT * (1 / (RRF_K + rank + 1));
    const existing = map.get(key);
    if (existing) existing.rrf += term;
    else map.set(key, { row, rrf: term });
  });

  return [...map.values()].sort((a, b) => b.rrf - a.rrf);
}

/**
 * Порог релевантности по косинусной близости (0.35) с минимумом 3.
 * FTS-only результаты (без denseSim) проходят порог (они совпали по тексту).
 */
export function filterByThreshold(items: Fused[]): Fused[] {
  if (items.length <= MIN_RESULTS) return items;
  const filtered = items.filter(
    (it) => it.denseSim === undefined || it.denseSim >= SCORE_THRESHOLD,
  );
  if (filtered.length < MIN_RESULTS) return items.slice(0, MIN_RESULTS);
  return filtered;
}

function buildUrl(row: RawSearchRow): string {
  // Ссылка на наш просмотрщик: документ целиком + якорь+подсветка нужного чанка
  return `/documents/${row.document_id}#c${row.chunk_index}`;
}

/**
 * Главная функция поиска (порт usecase/search/parallel_search.go):
 * embed → dense (+FTS) → RRF → порог → топ-20 + ссылки цитат.
 *
 * scope (деф. 'current') ограничивает поиск редакциями: действующая / будущая /
 * прошлые. У будущих/прошлых редакций нет эмбеддингов → для них работает только
 * FTS-ветка. Каждый результат обогащается подсказкой о наличии будущей редакции.
 */
export async function performSearch(
  query: string,
  domains: string[] = [],
  scope: SearchScope = "current",
): Promise<SearchResult[]> {
  const status = scopeToStatus(scope);
  // Прошлые/будущие редакции не имеют вектора — dense отключаем, только FTS.
  const useDense = scope === "current";

  const vector = useDense ? await embedText(query, "query") : [];

  const dense = useDense ? await domainAwareDense(vector, domains, status) : [];
  const fts =
    USE_HYBRID || !useDense ? await domainAwareFts(query, domains, status) : [];

  const fused = fuse(dense, fts);
  const filtered = filterByThreshold(fused);
  const top = filtered.slice(0, LIMIT_PER_QUERY);

  // Подсказки о будущих редакциях для законов из выдачи
  const upcoming = await fetchUpcomingHints([
    ...new Set(top.map(({ row }) => row.document_id)),
  ]);

  logger.debug(
    {
      query: query.slice(0, 80),
      domains,
      scope,
      dense: dense.length,
      fts: fts.length,
      fused: fused.length,
      returned: top.length,
      withUpcoming: upcoming.size,
      hybrid: USE_HYBRID,
    },
    "performSearch",
  );

  return top.map(({ row, rrf }) => {
    // document_id из pg для bigint приходит строкой — приводим к number,
    // т.к. ключи upcoming-карты числовые (иначе has/get всегда промахиваются).
    const docId = Number(row.document_id);
    return {
      documentId: row.document_id,
      chunkId: row.chunk_id,
      chunkIndex: row.chunk_index,
      articleNumber: row.article_number,
      documentName: row.document_name,
      headingPath: row.heading_path,
      score: rrf,
      url: buildUrl(row),
      text: row.text.slice(0, PREVIEW_CHARS),
      hasUpcomingVersion: upcoming.has(docId),
      upcomingFrom: upcoming.get(docId) ?? null,
    };
  });
}
