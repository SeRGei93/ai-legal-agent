import { Memory } from "@mastra/memory";
import { storage } from "./storage";

/**
 * Память диалога (Mastra Memory поверх PostgresStore).
 * Заменяет ручные compression/fact_extraction из Go: фреймворк сам ведёт
 * окно последних сообщений по треду. Semantic recall выключен (не нужен).
 */
export const memory = new Memory({
  storage,
  options: {
    lastMessages: 20,
    semanticRecall: false,
    workingMemory: { enabled: false },
  },
});
