import { TOKEN_CHAR_RATIO } from "./config";

/**
 * Оценивает количество токенов по длине текста.
 * Используется тот же алгоритм что в Python: floor(len(text) / 2.5)
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / TOKEN_CHAR_RATIO);
}
