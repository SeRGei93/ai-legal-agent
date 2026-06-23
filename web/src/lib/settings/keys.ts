import {
  DEFAULT_SYSTEM_PROMPT,
  DEFAULT_CLASSIFY_DOCUMENT_PROMPT,
  DEFAULT_CLASSIFY_SECTIONS_PROMPT,
  DEFAULT_TITLE_PROMPT,
} from "@/mastra/prompts";
import {
  DEFAULT_TOOL_SEARCH_DESCRIPTION,
  DEFAULT_TOOL_STRUCTURE_DESCRIPTION,
  DEFAULT_TOOL_TEXT_DESCRIPTION,
  DEFAULT_TOOL_VERSION_HISTORY_DESCRIPTION,
} from "@/lib/tools/meta";
import { DEFAULT_CHUNK_SIZE } from "@/mastra/chunker/config";

export const SettingKey = {
  OPENROUTER_API_KEY: "openrouter_api_key",
  CHAT_MODEL: "chat_model",
  EMBEDDING_MODEL: "embedding_model",
  CLASSIFICATION_MODEL: "classification_model",
  EXTRACTION_MODEL: "extraction_model",
  CHUNK_SIZE: "chunk_size",
  SYSTEM_PROMPT: "system_prompt",
  CLASSIFY_DOCUMENT_PROMPT: "classify_document_prompt",
  CLASSIFY_SECTIONS_PROMPT: "classify_sections_prompt",
  TITLE_PROMPT: "title_prompt",
  // Описания инструментов агента (редактируются в /admin/tools).
  TOOL_SEARCH_DESCRIPTION: "tool_search_description",
  TOOL_STRUCTURE_DESCRIPTION: "tool_structure_description",
  TOOL_TEXT_DESCRIPTION: "tool_text_description",
  TOOL_VERSION_HISTORY_DESCRIPTION: "tool_version_history_description",
} as const;

export type SettingKeyValue = (typeof SettingKey)[keyof typeof SettingKey];

export const SETTING_META: Record<SettingKeyValue, { encrypted: boolean; default: string }> = {
  openrouter_api_key: { encrypted: true, default: "" },
  chat_model: { encrypted: false, default: "google/gemini-2.5-flash" },
  embedding_model: { encrypted: false, default: "qwen/qwen3-embedding-8b" },
  classification_model: { encrypted: false, default: "openai/gpt-oss-120b" },
  extraction_model: { encrypted: false, default: "google/gemini-2.5-flash" },
  chunk_size: { encrypted: false, default: String(DEFAULT_CHUNK_SIZE) },
  system_prompt: { encrypted: false, default: DEFAULT_SYSTEM_PROMPT },
  classify_document_prompt: { encrypted: false, default: DEFAULT_CLASSIFY_DOCUMENT_PROMPT },
  classify_sections_prompt: { encrypted: false, default: DEFAULT_CLASSIFY_SECTIONS_PROMPT },
  title_prompt: { encrypted: false, default: DEFAULT_TITLE_PROMPT },
  tool_search_description: { encrypted: false, default: DEFAULT_TOOL_SEARCH_DESCRIPTION },
  tool_structure_description: { encrypted: false, default: DEFAULT_TOOL_STRUCTURE_DESCRIPTION },
  tool_text_description: { encrypted: false, default: DEFAULT_TOOL_TEXT_DESCRIPTION },
  tool_version_history_description: {
    encrypted: false,
    default: DEFAULT_TOOL_VERSION_HISTORY_DESCRIPTION,
  },
};

export const SECRET_KEYS: SettingKeyValue[] = ["openrouter_api_key"];
