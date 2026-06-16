/**
 * Чанк документа — единица retrieval, показа и цитирования.
 * Соответствует строке таблицы chunks (без id/document_id/chunk_index,
 * которые присваивает пайплайн).
 */
export interface DocChunk {
  /** Чистый текст чанка — для FTS, показа и выдачи агенту */
  content: string;

  /** Контекстный текст для эмбеддинга: "Название | Раздел → Глава\n\ncontent" */
  embedText: string;

  /** Заголовок чанка ("Статья 5. …", "Глава 1. …") — null если нет */
  title: string | null;

  /** Иерархический путь "Раздел I → Глава 1 → Ст.5" — null если нет */
  headingPath: string | null;

  /** Номер статьи/главы для отображения — null если нет */
  articleNumber: string | null;

  /** Смещение начала чанка в полном тексте (для подсветки) — null если неизвестно */
  charStart: number | null;

  /** Смещение конца чанка в полном тексте — null если неизвестно */
  charEnd: number | null;
}
