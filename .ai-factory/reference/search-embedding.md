# Референс: гибридный поиск и эмбеддинги (Go RAG → TypeScript порт)

Источник: `rag/` (Go+Genkit). Дата извлечения: 2026-06-12.

---

## 1. Dense Search (pgvector)

**Файл-источник:** `rag/internal/repository/embedding/search_dense.go`

Оператор: косинусное расстояние `<=>` (cosine_distance).  
Score: `1 - distance` (cosine similarity, от 0 до 1).  
Дедупликация в SQL: `PARTITION BY COALESCE(c.article_id, -c.id)` — берётся лучший чанк от каждой статьи (или чанк без статьи).

```sql
WITH ranked_embeddings AS (
    SELECT
        e.id,
        e.chunk_id,
        c.document_id,
        c.article_id,
        a.article_number,
        cosine_distance(e.embedding, $1) AS distance,
        e.fragment_index,
        c.full_text,
        d.name AS document_name,
        c.hierarchical_path,
        ROW_NUMBER() OVER (
            PARTITION BY COALESCE(c.article_id, -c.id)
            ORDER BY cosine_distance(e.embedding, $1) ASC
        ) AS rn
    FROM embeddings e
    JOIN chunks c ON c.id = e.chunk_id
    JOIN documents d ON d.id = c.document_id
    LEFT JOIN articles a ON a.id = c.article_id
    WHERE e.embedding IS NOT NULL
)
SELECT
    re.id, re.chunk_id, re.document_id, re.article_id, re.article_number,
    1 - re.distance AS score,
    re.full_text,
    re.fragment_index,
    re.document_name,
    re.hierarchical_path
FROM ranked_embeddings re
WHERE re.rn = 1
ORDER BY re.distance ASC
LIMIT $2 OFFSET $3
```

**Доменный фильтр** (`SearchDenseByDomains`): добавляется к WHERE:
```sql
JOIN document_domains dd ON dd.document_id = c.document_id
JOIN domains dom ON dom.id = dd.domain_id
WHERE dom.slug = ANY($4::text[])
```

Параметры: `$1` = вектор запроса (float32[]), `$2` = limit (50), `$3` = offset (0), `$4` = массив slug доменов.

---

## 2. FTS Search

**Файл-источник:** `rag/internal/repository/embedding/search_fts.go`

Конфигурация: `'russian'`.  
Функция запроса: `plainto_tsquery('russian', $1)`.  
Ранжирование: `ts_rank_cd`.  
Колонка поиска: `c.content_text` (чистый текст без контекстного заголовка).

```sql
WITH ranked_chunks AS (
    SELECT
        e.id,
        e.chunk_id,
        c.document_id,
        c.article_id,
        a.article_number,
        ts_rank_cd(
            to_tsvector('russian', c.content_text),
            plainto_tsquery('russian', $1)
        ) AS score,
        c.content_text,
        e.fragment_index,
        d.name AS document_name,
        c.hierarchical_path,
        ROW_NUMBER() OVER (
            PARTITION BY COALESCE(c.article_id, -c.id)
            ORDER BY ts_rank_cd(
                to_tsvector('russian', c.content_text),
                plainto_tsquery('russian', $1)
            ) DESC
        ) AS rn
    FROM chunks c
    JOIN embeddings e ON e.chunk_id = c.id
    JOIN documents d ON d.id = c.document_id
    LEFT JOIN articles a ON a.id = c.article_id
    WHERE to_tsvector('russian', c.content_text) @@ plainto_tsquery('russian', $1)
)
SELECT
    id, chunk_id, document_id, article_id, article_number,
    score, content_text, fragment_index, document_name, hierarchical_path
FROM ranked_chunks
WHERE rn = 1
ORDER BY score DESC
LIMIT $2 OFFSET $3
```

Важно: FTS возвращает `content_text`, dense — `full_text`. При слиянии RRF текст берётся из dense-результата.

---

## 3. RRF-слияние

**Файл-источник:** `rag/internal/genkit/common/rrf.go`

### Константы

| Параметр | Значение |
|---|---|
| `k` | `60.0` |
| `denseWeight` | `0.7` |
| `ftsWeight` | `0.3` |

### Формула

```
rrfScore = denseWeight * (1 / (k + denseRank)) + ftsWeight * (1 / (k + ftsRank))
```

Если результат есть только в одном источнике — применяется только соответствующий терм.

### Псевдокод слияния

```typescript
function rrf(denseResults, ftsResults) {
  const scores = new Map<string, { score: number; result: SearchResult }>()

  for (const [rank, r] of denseResults.entries()) {
    const key = sourceKey(r)  // "article:<id>" или "chunk:<id>"
    const s = 0.7 * (1 / (60 + rank + 1))
    scores.set(key, { score: s, result: r })
  }

  for (const [rank, r] of ftsResults.entries()) {
    const key = sourceKey(r)
    const s = 0.3 * (1 / (60 + rank + 1))
    if (scores.has(key)) {
      scores.get(key)!.score += s
    } else {
      scores.set(key, { score: s, result: r })
    }
  }

  return [...scores.values()]
    .sort((a, b) => b.score - a.score)
}
```

---

## 4. Дедупликация

**Ключ:** `sourceKey(r)`:
- `"article:<article_id>"` — если у чанка есть article_id
- `"chunk:<chunk_id>"` — иначе

Используется дважды:
1. Внутри SQL (PARTITION BY) — лучший чанк от статьи
2. После multi-query (DeduplicateSearchResults) — при коллизии берётся результат с максимальным score

---

## 5. Score threshold и минимум результатов

**Файл-источник:** `rag/internal/genkit/common/filter.go`, `rag/internal/di/usecases.go`

| Параметр | Значение |
|---|---|
| `ScoreThreshold` | `0.35` |
| `minResults` | `3` |

Логика:
```typescript
function filterByThreshold(results, threshold = 0.35, minResults = 3) {
  if (results.length <= minResults) return results  // не фильтруем
  const filtered = results.filter(r => r.score >= threshold)
  if (filtered.length < minResults) return results.slice(0, minResults)
  return filtered
}
```

---

## 6. Доменный фильтр и фолбэк

**Файл-источник:** `rag/internal/usecase/search/parallel_search.go`

| Параметр | Значение |
|---|---|
| `EnableDomainFilter` | `true` |
| Порог фолбэка | `< 3` результатов |

```typescript
async function performSearch(query, limit, domains) {
  if (domains.length > 0 && EnableDomainFilter) {
    const domainResults = await searchDenseByDomains(query, limit, domains)
    if (domainResults.length < 3) {
      // фолбэк на глобальный поиск
      const globalResults = await searchDense(query, limit)
      return mergeResults(domainResults, globalResults)  // domain-результаты в приоритете, без дубликатов
    }
    return domainResults
  }
  // без доменов — чистый dense
  return searchDense(query, limit)
}
```

Примечание: при `useHybrid=false` (текущее поведение tool) FTS не вызывается вообще. Hybrid режим существует в коде, но tool его не активирует.

---

## 7. Лимиты

| Параметр | Значение |
|---|---|
| `limitPerQuery` (tool) | `20` |
| `limitSQL` (репозиторий) | `50` |
| Батч эмбеддингов | `≤ 50` текстов за HTTP-запрос |
| Preview текста (tool output) | `5000` символов (рун) |
| `maxCandidates` (reranker, выключен) | `40` |

---

## 8. Эмбеддинги

**Файл-источник:** `rag/internal/service/embedding/client.go`

| Параметр | Значение |
|---|---|
| Модель (env `EMBEDDING_MODEL`) | `qwen/qwen3-embedding-8b` |
| Размерность (env `EMBEDDING_DIMENSIONS`) | `2000` (truncated Matryoshka; нативная — 4096) |
| API URL | `https://openrouter.ai/api/v1/embeddings` |
| HTTP таймаут | `300` сек |
| Размер батча | `50` |

### Точные тексты инструкций

**Query** (env `EMBEDDING_QUERY_INSTRUCTION`):
```
Instruct: Найди релевантные статьи законодательства по юридическому запросу
Query: <текст запроса>
```

**Document** (env `EMBEDDING_DOCUMENT_INSTRUCTION`):
```
Instruct: Represent this legal document article for retrieval
Document: <текст документа>
```

### Формат запроса к OpenRouter

```json
POST https://openrouter.ai/api/v1/embeddings
Authorization: Bearer <OPENROUTER_API_KEY>

{
  "model": "qwen/qwen3-embedding-8b",
  "input": ["<instruction>\n<text>", "..."],
  "dimensions": 2000,
  "encoding_format": "float"
}
```

Ответ: `data[i].embedding` — float32[].

### Какой текст векторизуется

- **Documents (indexing):** `c.full_text` — текст с контекстным заголовком формата `DocName | Раздел X → Глава Y`
- **Query (search):** голый текст запроса (инструкция добавляется в коде)
- **FTS:** использует `c.content_text` — без заголовка

---

## 9. Genkit Tools

### `search_legal_documents`

**Файл:** `rag/internal/genkit/tools/search_legal_documents.go`

**Параметры (input schema):**
```typescript
{
  queries: string,     // один запрос на вызов (не массив)
  domains?: string     // домены через запятую: "family,criminal"
}
```

**Формат ссылок в ответе:**
- Статья: `/documents/{document_id}/articles/{article_id}`
- Чанк (fallback, нет article_id): `/documents/{document_id}/chunks/{chunk_id}`

**Singleflight:** дедупликация параллельных вызовов по ключу `query + "::" + domains`.

**Лимит:** `limitPerQuery = 20`.

**useHybrid = false** — FTS не вызывается при стандартном flow.

### `get_document_structure`

**Параметры:**
```typescript
{
  document_regnum: string  // регистрационный номер документа
}
```

Возвращает оглавление документа (массив SectionInfo).

---

## 10. Reranking

**Статус: ВЫКЛЮЧЕН** (`EnableReranking = false` в `di/usecases.go`).

Инфраструктура есть (Cross-Encoder через отдельный HTTP-сервис `/rerank`), но не используется. При портировании на TypeScript — не реализовывать.

---

## Параметры LLM (для справки)

| Параметр | Значение |
|---|---|
| `temperature` | `0.0` |
| `maxTokens` | `12000` |
| `maxTurns` (ReAct) | `5` |
| Retry | `3` попытки, backoff `2` сек |

---

## Итоговый поток поиска

```
1. Tool получает: query (string) + domains? (string, через запятую)
2. Генерация эмбеддинга запроса:
   - Инструкция: "Instruct: Найди релевантные статьи законодательства...\nQuery: <query>"
   - POST openrouter.ai/api/v1/embeddings → float32[2000]
3. SQL-поиск:
   - Если domains → SearchDenseByDomains (с WHERE dom.slug = ANY(...))
   - Если domain-результатов < 3 → фолбэк: SearchDense глобально, merge (domain-приоритет)
   - Если нет domains → SearchDense глобально
   - LIMIT 50 в SQL, возврат топ-50
4. Дедупликация по sourceKey (PARTITION BY уже в SQL)
5. Score filter: порог 0.35, минимум 3 результата
6. Truncate до 20 результатов
7. Формирование output: URL + preview текста (5000 символов)
```
