/**
 * Разбор русских дат из шапки нормативных актов в ISO (YYYY-MM-DD).
 * Пример: "26 июля 1999 г." → "1999-07-26".
 * Используется при ингесте корпуса (in_force_from действующей редакции).
 */

// Стебли месяцев → номер. Порядок важен: специфичные стебли ("март") должны
// идти раньше короткого "ма" (май), иначе "март" совпадёт с "ма".
const MONTH_STEMS: Array<[string, number]> = [
  ["январ", 1],
  ["феврал", 2],
  ["март", 3],
  ["апрел", 4],
  ["ма", 5],
  ["июн", 6],
  ["июл", 7],
  ["август", 8],
  ["сентябр", 9],
  ["октябр", 10],
  ["ноябр", 11],
  ["декабр", 12],
];

/**
 * Парсит русскую дату "ДД месяц ГГГГ" в ISO (YYYY-MM-DD).
 * Возвращает null, если строка пуста или дату распознать не удалось.
 */
export function parseRuDate(input: string | null | undefined): string | null {
  if (!input) return null;

  const m = /(\d{1,2})\s+([а-яё]+)\s+(\d{4})/i.exec(input);
  if (!m) return null;

  const day = parseInt(m[1], 10);
  const monthWord = m[2].toLowerCase();
  const year = parseInt(m[3], 10);

  if (day < 1 || day > 31) return null;

  let month: number | undefined;
  for (const [stem, num] of MONTH_STEMS) {
    if (monthWord.startsWith(stem)) {
      month = num;
      break;
    }
  }
  if (!month) return null;

  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}
