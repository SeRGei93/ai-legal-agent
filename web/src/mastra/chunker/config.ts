/** Константы чанкера — порт extractor/config.py + extractor/text_splitter.py */

/** Символов на токен для русского BPE (~2.5 симв/токен) */
export const TOKEN_CHAR_RATIO = 2.5;

/**
 * Рекомендуемый размер чанка по умолчанию (символы); переопределяется
 * настройкой chunk_size в админке.
 *
 * 3000 симв (~1200 токенов) — баланс: ~96% статей кодексов остаются целым
 * чанком (= единица цитирования), при этом вектор достаточно «сфокусирован»
 * для точного ретрива. Контекст qwen3-embedding-8b (32K токенов ≈ 80K симв.)
 * на порядок больше — лимит выбран ради качества поиска, а не из-за модели.
 */
export const DEFAULT_CHUNK_SIZE = 3000;

/** Запас под контекстный заголовок (docNameShort | Раздел → Глава) в full_text. */
export const CONTEXT_HEADER_RESERVE = 256;

/** Максимум символов контента подчанка, чтобы full_text ≤ chunkSize. */
export function maxContentChars(chunkSize: number): number {
  return Math.max(500, chunkSize - CONTEXT_HEADER_RESERVE);
}

/** Целевой размер контента подчанка при разбиении (ниже максимума, чтобы не переполнять). */
export function targetContentChars(chunkSize: number): number {
  return Math.floor(maxContentChars(chunkSize) * 0.85);
}

/** Максимальная длина чанка в символах (страховочный фильтр пропуска в пайплайне) */
export const MAX_CHUNK_LENGTH = 50000;
