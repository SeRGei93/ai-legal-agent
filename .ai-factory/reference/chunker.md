# Логика чанкинга Python-экстрактора

Референс для портирования на TypeScript. Источник: `extractor/` в репозитории.

---

## 1. Константы (`config.py`)

| Константа | Значение | Назначение |
|-----------|----------|------------|
| `TOKEN_CHAR_RATIO` | `2.5` | Символов на токен (русский BPE) |
| `MAX_CHUNK_TOKENS` | `8192` | Порог токенов для разбиения статьи на подчанки |
| `SEMANTIC_CHUNK_SIZE` | `2048` | Целевой размер подчанка (токены) — используется как параметр, фактически в text_splitter другое |
| `SEMANTIC_THRESHOLD` | `0.3` | Порог similarity для SemanticChunker (не используется в текущем коде) |
| `MIN_CHUNK_LENGTH` | `2000` | Минимальная длина чанка в символах |
| `MAX_CHUNK_LENGTH` | `50000` | Максимальная длина чанка в символах (пропуск-фильтр) |
| `PARAGRAPH_FALLBACK_LENGTH` | `10000` | Порог группировки абзацев при fallback-разбиении |

В `text_splitter.py` также определены локальные константы:

| Константа | Значение |
|-----------|----------|
| `MAX_TOKENS` | `8000` (используется вместо `MAX_CHUNK_TOKENS`) |
| `TARGET_CHUNK_TOKENS` | `4096` (~60% от лимита, целевой размер подчанка) |

**Подсчёт токенов:**
```
tokens = floor(len(text) / TOKEN_CHAR_RATIO)
tokens = floor(len(text) / 2.5)
```

---

## 2. Два pipeline (выбор по типу файла)

```
parse_document(folder):
  if есть .docx/.doc → DOCX pipeline
  if есть .html (не card.html) → HTML pipeline (legacy)
```

### DOCX pipeline (актуальный, текущий корпус)

```
docx_file → markitdown.convert() → cleanup_markdown() → extract_chunks_from_markdown()
```

### HTML pipeline (legacy)

```
card.html + main.html → BeautifulSoup → CSS-классы (p.article, p.chapter) → ArticleChunk[]
```

**Вывод:** Текущий корпус — docx. На TypeScript нужен путь:
`docx → mammoth (или офлайн инструмент) → cleanup markdown → chunker`

Аналог `markitdown` для TypeScript: `mammoth` (docx→html→md) или `officeparser`. Рекомендуется `mammoth` + конвертер html→md.

---

## 3. Очистка Markdown (`cleanup_markdown`)

Применяется после конвертации docx→md. Порядок шагов:

1. Убрать баннерную таблицу сайта в начале (первые 10 строк, ищет `| ... |`)
2. Убрать `![...](data:image...)` и `![...](media/...)`
3. Убрать строки из неразрывных пробелов ` `
4. Нормализовать разделы: `**РАЗДЕЛ I НАЗВАНИЕ**` → `## Раздел I. НАЗВАНИЕ`
5. Нормализовать главы: `**ГЛАВА 1 НАЗВАНИЕ**` → `### Глава 1. НАЗВАНИЕ`
6. Нормализовать статьи (3 паттерна):
   - `**Статья 1. ** текст` → `#### Статья 1. текст`
   - `**Статья 1. Заголовок**` → `#### Статья 1. Заголовок`
   - `**Статья 1**` → `#### Статья 1.`
7. Нормализовать части: `**ЧАСТЬ I**` → `## Часть I.`
8. Убрать trailing таблицу-подпись (подписанты)
9. Убрать пустой bold `** **` и `****`
10. Убрать декоративные линии из `\_\_\_\_\_`
11. Схлопнуть 3+ пустые строки → 2

---

## 4. Иерархия документа

### Маркеры в Markdown (DOCX pipeline)

| Уровень | Паттерн в Markdown |
|---------|--------------------|
| Раздел / Часть | `## Раздел I. Название` или `## Часть I.` |
| Глава | `### Глава 1. Название` |
| Статья | `#### Статья 1. Название` |

### Регулярные выражения (DOCX pipeline, `chunker/markdown.py`)

```
section_pattern = /^##\s+(?:Раздел|Часть)\s+([IVXІіivx]+|\d+)\.\s*(.*)/m
chapter_pattern = /^###\s+Глава\s+(\d+[\d\/]*(?:\^\d+\^)?)\.\s*(.*)/m
article_pattern = /^####\s+Статья\s+([IVXLCDMivxlcdm]+|[\d\/]+(?:\^\d+\^)?).\s*(.*)/m
```

### Маркеры в HTML (HTML pipeline, `parser/document.py`)

```
CSS: p.article, p.articleintext → Статья N
CSS: p.chapter                  → Глава N
CSS: p.zagrazdel, .contenttext → Раздел N (по previous_sibling обходу)
```

---

## 5. Основной алгоритм чанкинга (`extract_chunks_from_markdown`)

```
function extractChunks(markdown, docName, docShortName, folderName):
  chunks = extractByArticles(markdown, ...)
  if chunks.length > 0: return chunks

  chunks = extractByChapters(markdown, ...)
  if chunks.length > 0: return chunks

  return extractByParagraphs(markdown, ...)
```

### 5.1 По статьям (`_extract_by_articles`)

```
1. Найти все вхождения article_pattern (#### Статья N.)
2. Для каждой статьи:
   a. start = позиция совпадения
   b. end = позиция следующей статьи (или конец документа)
   c. Обрезать end если раньше встречается раздел/глава
   d. content_text = markdown[start:end].strip()
   e. current_section = последний раздел перед start
   f. current_chapter = последняя глава перед start
   g. hierarchical_path = buildPath(section, chapter, "Ст.N")
   h. full_text = buildFullText(docShortName, section, chapter, content_text)
   i. chunk_id = folderName + "_" + articleNumber (/ и . заменяются на _)
   j. article_title = "Статья N. Заголовок"

   k. if estimateTokens(full_text) > MAX_CHUNK_TOKENS (8192):
        sub_chunks = splitLongArticle(chunk, metadata)
        chunks.extend(sub_chunks)
      else:
        chunks.append(chunk)
```

### 5.2 По главам (`_extract_by_chapters`)

Аналогично, но граница — следующая глава, нет поиска статей внутри.
chunk_id = `folderName_chN`

### 5.3 По абзацам — fallback (`_extract_by_paragraphs`)

```
target_size = 10000 символов  (не PARAGRAPH_FALLBACK_LENGTH=10000 из config, совпадает)

1. split(markdown, '\n\n') → paragraphs[]
2. Группируем до target_size:
   if current_len + len(para) > target_size AND current не пуст:
     groups.push(join(current, '\n\n'))
     current = [para]
   else:
     current.append(para)
3. Для каждой группы:
   content_text = group
   full_text = docShortName + '\n\n' + content_text
   chunk_id = folderName + '_' + (i+1)
   hierarchical_path = "Часть N"
```

---

## 6. Разбиение длинных чанков (`split_long_article` в `text_splitter.py`)

Вызывается когда `estimateTokens(full_text) > MAX_CHUNK_TOKENS` (= `MAX_TOKENS = 8000`).

```
function splitLongArticle(chunk, metadata):
  text = chunk.content_text || chunk.full_text
  tokens = floor(len(text) / 2.5)
  if tokens <= 8000: return [chunk]

  target_chars = 4096 * 2.5 = 10240 символов

  # Шаг 1: попытка разбить по пунктам
  parts = splitByPoints(text)  # regex: (?=\n\d+(?:[-/]\d+)?\.(?:\s|\n))

  # Шаг 2: если нет пунктов — по абзацам
  if len(parts) <= 1:
    parts = text.split('\n\n')

  # Шаг 3: принудительная нарезка по символам
  if len(parts) <= 1:
    parts = [text[i:i+10240] for i in range(0, len(text), 10240)]

  # Объединяем мелкие части до target_chars
  merged = mergeParts(parts, target_chars)

  # Вторичная проверка: каждая часть <= 8000*2.5 = 20000 символов
  max_chars = 8000 * 2.5 = 20000
  final_parts = []
  for part in merged:
    if len(part) <= 20000:
      final_parts.append(part)
    else:
      sub_parts = splitByParagraphs(part)
      sub_merged = mergeParts(sub_parts, target_chars)
      for sp in sub_merged:
        if len(sp) <= 20000: final_parts.append(sp)
        else: принудительная нарезка по 10240

  if len(final_parts) <= 1: return [chunk]

  # Формируем подчанки
  context_header = docShortName
  if chunk.hierarchical_path:
    context_header += " → " + chunk.hierarchical_path
  context_header += "\n\n"

  for idx, chunk_text in enumerate(final_parts):
    sub_chunk_id = chunk.chunk_id + "_sub" + (idx+1)
    sub_chunk_title = chunk.article_title + " (часть N/M)"
    full_text = context_header + chunk_text

    ArticleChunk(
      ...все поля родительского чанка...,
      content_text = chunk_text,
      full_text = full_text,
      chunk_id = sub_chunk_id,
      article_title = sub_chunk_title,
      is_sub_chunk = true,
      sub_chunk_index = idx + 1,
    )
```

---

## 7. Формат контекстного заголовка (`full_text`)

### Для чанков со статьями/главами

```
full_text = buildFullText(docShortName, section, chapter, content):

  parts = [docShortName]
  if section: parts.append("Раздел N")
  if chapter: parts.append("Глава N")

  if len(parts) == 1:
    header = docShortName
  else:
    header = parts[0] + " | " + " → ".join(parts[1:])

  return header + "\n\n" + content
```

Примеры:
- Нет раздела/главы: `КоАП | \n\nСтатья 1. Текст...`
- С разделом: `КоАП | Раздел I\n\nСтатья 1. Текст...`
- С разделом и главой: `КоАП | Раздел I → Глава 3\n\nСтатья 1. Текст...`

### Для fallback (абзацы)

```
full_text = docShortName + "\n\n" + content_text
```

### Для чанка "0" (метаданные документа)

```
full_text = "# docShortName\n\n## Метаданные документа\n\n- **Полное название**: ...\n- **Дата принятия**: ...\n- **Количество разделов**: N\n- **Количество глав**: N\n- **Количество статей**: N\n\n## Информация из карточки\n\n{main_text}"
content_text = metadata.main_text || metadata_text
```

---

## 8. Структура `parsed.json`

Файл сохраняется в каждой папке документа. Структура:

```json
{
  "document_name": "имя_папки",
  "article_chunks": [
    {
      "article_number": "0",
      "content_text": "...",
      "full_text": "...",
      "hierarchical_path": "Общая информация",
      "section_number": null,
      "chapter_number": null,
      "document_name": "Полное название документа",
      "document_name_short": "Краткое название",
      "regnum": "имя_папки",
      "adoption_date": "",
      "article_link": "",
      "chunk_id": "папка_0",
      "article_title": "Общая информация КоАП",
      "is_sub_chunk": false,
      "sub_chunk_index": null
    },
    {
      "article_number": "1",
      "content_text": "#### Статья 1. Заголовок\n\nТекст...",
      "full_text": "КоАП | Раздел I → Глава 1\n\n#### Статья 1. Заголовок\n\nТекст...",
      "hierarchical_path": "Раздел I → Глава 1 → Ст.1",
      "section_number": "I \"ОБЩИЕ ПОЛОЖЕНИЯ\"",
      "chapter_number": "1 \"Основы\"",
      "document_name": "Кодекс об административных правонарушениях",
      "document_name_short": "КоАП",
      "regnum": "имя_папки",
      "adoption_date": "2021-01-01",
      "article_link": "https://etalonline.by/...",
      "chunk_id": "папка_1",
      "article_title": "Статья 1. Заголовок",
      "is_sub_chunk": false,
      "sub_chunk_index": null
    }
  ]
}
```

Поля `ArticleChunk`:

| Поле | Тип | Назначение |
|------|-----|------------|
| `article_number` | string | Номер статьи/главы (строка, может быть "0", "1/2", "IV") |
| `content_text` | string | Чистый текст (для FTS и LLM) |
| `full_text` | string | Контекстный заголовок + текст (для эмбеддинга) |
| `hierarchical_path` | string | Путь через `→` |
| `section_number` | string\|null | Номер раздела с названием в кавычках |
| `chapter_number` | string\|null | Номер главы с названием в кавычках |
| `document_name` | string | Полное название документа |
| `document_name_short` | string | Краткое название (из metadata.json → поле `title`) |
| `regnum` | string | Имя папки документа (используется как regnum) |
| `adoption_date` | string | Дата принятия (пусто в docx pipeline) |
| `article_link` | string | Ссылка на etalonline.by (пусто в docx pipeline) |
| `chunk_id` | string | Уникальный ID: `folderName_articleNumber` |
| `article_title` | string\|null | Заголовок статьи |
| `is_sub_chunk` | bool | true если это подчанк длинной статьи |
| `sub_chunk_index` | int\|null | Индекс подчанка (1-based) |

---

## 9. Формат `section_number` и `chapter_number`

```
# Если есть название:
section_number = 'I "ОБЩИЕ ПОЛОЖЕНИЯ"'
chapter_number = '3 "Административные правонарушения"'

# Если нет названия:
section_number = "I"
chapter_number = "3"
```

---

## 10. Кеширование / пропуск

```
if parsed.json существует AND --force не передан:
  skip document
```

---

## 11. Чанк "0" (метаданные) — всегда первый

```
if chunks[0].chunk_id == folderName + "_0":
  return chunks as-is  # уже есть

prepend(createMetaChunk(metadata, chunks, folderName))
```

---

## 12. Что нужно реализовать на TypeScript (docx pipeline)

```
1. docx → markdown:
   - mammoth: docx → html → markdown (через turndown)
   - ИЛИ officeparser → text
   - ИЛИ вызвать python markitdown через subprocess

2. cleanup_markdown(md: string): string
   - 10 шагов нормализации (раздел 3 выше)
   - Regex для баннерных таблиц, разделов, глав, статей

3. estimateTokens(text: string): number
   - return Math.floor(text.length / 2.5)

4. extractChunks(md, docName, shortName, folderName): ArticleChunk[]
   - Попробовать по статьям (####)
   - Попробовать по главам (###)
   - Fallback по абзацам

5. splitLongArticle(chunk, metadata): ArticleChunk[]
   - if tokens > 8000: split
   - target_chars = 4096 * 2.5 = 10240

6. buildFullText(docShortName, section, chapter, content): string
   - Формат: "ShortName | Раздел N → Глава M\n\nконтент"

7. metadata.json → document_name_short (поле "title")

8. Сохранить parsed.json (структура из раздела 8)
```
