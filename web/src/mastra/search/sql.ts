import { pool } from "@/lib/db";

/**
 * Сырой результат поиска (одна строка SQL).
 * `score` — косинусная близость (1 - distance) для dense, ts_rank_cd для FTS.
 */
export interface RawSearchRow {
  chunk_id: number;
  document_id: number;
  chunk_index: number;
  article_number: string | null;
  score: number;
  text: string;
  document_name: string;
  heading_path: string | null;
}

function formatVector(v: number[]): string {
  return "[" + v.join(",") + "]";
}

/**
 * Dense-поиск по pgvector (косинус). Вектор хранится в chunks.embedding.
 * Фильтр по статусу редакции (status, деф. 'current') через JOIN
 * document_versions — поиск идёт только по нужным редакциям. Дедуп в SQL:
 * лучший подчанк на статью в пределах документа
 * (PARTITION BY document_id, COALESCE(article_number, id)).
 * domains пуст → глобальный поиск; иначе фильтр по document_domains.slug.
 */
export async function searchDense(
  vector: number[],
  limit: number,
  status: string = "current",
  domains: string[] = [],
  offset = 0,
): Promise<RawSearchRow[]> {
  const hasDomains = domains.length > 0;
  const domainJoin = hasDomains
    ? "JOIN document_domains dd ON dd.document_id = c.document_id JOIN domains dom ON dom.id = dd.domain_id"
    : "";
  const domainWhere = hasDomains ? "AND dom.slug = ANY($5::text[])" : "";

  const sql = `
    WITH ranked AS (
      SELECT
        c.id AS chunk_id, c.document_id, c.chunk_index, c.article_number,
        (c.embedding <=> $1::vector) AS distance,
        c.content AS text, d.name AS document_name, c.heading_path,
        ROW_NUMBER() OVER (
          PARTITION BY c.document_id, COALESCE(c.article_number, c.id::text)
          ORDER BY (c.embedding <=> $1::vector) ASC
        ) AS rn
      FROM chunks c
      JOIN documents d ON d.id = c.document_id
      JOIN document_versions dv ON dv.id = c.version_id
      ${domainJoin}
      WHERE c.embedding IS NOT NULL AND dv.status = $4 ${domainWhere}
    )
    SELECT chunk_id, document_id, chunk_index, article_number,
           1 - distance AS score, text, document_name, heading_path
    FROM ranked
    WHERE rn = 1
    ORDER BY distance ASC
    LIMIT $2 OFFSET $3
  `;
  const params: unknown[] = [formatVector(vector), limit, offset, status];
  if (hasDomains) params.push(domains);
  const { rows } = await pool.query(sql, params);
  return rows as RawSearchRow[];
}

/**
 * FTS-поиск (PostgreSQL russian, plainto_tsquery, ts_rank_cd по content).
 * Фильтр по статусу редакции (status, деф. 'current') через JOIN
 * document_versions — критично, т.к. FTS, в отличие от dense, иначе нашёл бы
 * чанки прошлых/будущих редакций (у них нет вектора, но есть текст).
 */
export async function searchFts(
  query: string,
  limit: number,
  status: string = "current",
  domains: string[] = [],
  offset = 0,
): Promise<RawSearchRow[]> {
  const hasDomains = domains.length > 0;
  const domainJoin = hasDomains
    ? "JOIN document_domains dd ON dd.document_id = c.document_id JOIN domains dom ON dom.id = dd.domain_id"
    : "";
  const domainWhere = hasDomains ? "AND dom.slug = ANY($5::text[])" : "";

  const sql = `
    WITH ranked AS (
      SELECT
        c.id AS chunk_id, c.document_id, c.chunk_index, c.article_number,
        ts_rank_cd(to_tsvector('russian', c.content), plainto_tsquery('russian', $1)) AS score,
        c.content AS text, d.name AS document_name, c.heading_path,
        ROW_NUMBER() OVER (
          PARTITION BY c.document_id, COALESCE(c.article_number, c.id::text)
          ORDER BY ts_rank_cd(to_tsvector('russian', c.content), plainto_tsquery('russian', $1)) DESC
        ) AS rn
      FROM chunks c
      JOIN documents d ON d.id = c.document_id
      JOIN document_versions dv ON dv.id = c.version_id
      ${domainJoin}
      WHERE to_tsvector('russian', c.content) @@ plainto_tsquery('russian', $1)
        AND dv.status = $4 ${domainWhere}
    )
    SELECT chunk_id, document_id, chunk_index, article_number,
           score, text, document_name, heading_path
    FROM ranked
    WHERE rn = 1
    ORDER BY score DESC
    LIMIT $2 OFFSET $3
  `;
  const params: unknown[] = [query, limit, offset, status];
  if (hasDomains) params.push(domains);
  const { rows } = await pool.query(sql, params);
  return rows as RawSearchRow[];
}

/** Ключ дедупликации/слияния: статья в документе (если есть) иначе чанк. */
export function sourceKey(r: RawSearchRow): string {
  return r.article_number != null
    ? `art:${r.document_id}:${r.article_number}`
    : `chunk:${r.chunk_id}`;
}
