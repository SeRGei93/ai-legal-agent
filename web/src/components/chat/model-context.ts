"use client";

import { createContext, useContext, type RefObject } from "react";

/** Опция модели: id для запроса, label для отображения. */
export interface ModelOption {
  id: string;
  label: string;
}

/** Контекст выбора модели чата (общий между композером и рантаймом транспорта). */
export interface ChatModelContextValue {
  /** Список разрешённых моделей для дропдауна. */
  models: ModelOption[];
  /** Текущая выбранная модель (id). */
  model: string;
  setModel: (m: string) => void;
  /** Стабильная ссылка на актуальную модель — читается транспортом при отправке. */
  modelRef: RefObject<string>;
}

export const ChatModelContext = createContext<ChatModelContextValue | null>(null);

export function useChatModel(): ChatModelContextValue | null {
  return useContext(ChatModelContext);
}

/** Опции дропдауна: разрешённые модели + текущая (чтобы не потерять выбранное). */
export function chatModelOptions(
  models: ModelOption[],
  current: string,
): ModelOption[] {
  const result = [...models];
  if (current && !result.some((m) => m.id === current)) {
    result.push({ id: current, label: current });
  }
  return result.sort((a, b) => a.label.localeCompare(b.label));
}
