import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { performSearch, type SearchScope } from "@/mastra/search";
import {
  getDocumentStructure,
  getDocumentText,
  getVersionHistory,
} from "@/mastra/search/structure";
import { logger } from "@/lib/logger";
import { settingsService } from "@/lib/settings/service";
import { SettingKey, type SettingKeyValue } from "@/lib/settings/keys";
import {
  DEFAULT_TOOL_SEARCH_DESCRIPTION,
  DEFAULT_TOOL_STRUCTURE_DESCRIPTION,
  DEFAULT_TOOL_TEXT_DESCRIPTION,
  DEFAULT_TOOL_VERSION_HISTORY_DESCRIPTION,
} from "@/lib/tools/meta";

/** Описание инструмента из настроек (БД) с фолбэком на дефолт. */
async function toolDescription(
  key: SettingKeyValue,
  fallback: string,
): Promise<string> {
  const value = (await settingsService.get(key)).trim();
  return value || fallback;
}

/**
 * Собирает инструменты легального агента. Описания резолвятся из настроек
 * (редактируются в /admin/tools без рестарта), поэтому функция асинхронная и
 * подключается к агенту через динамический `tools: async () => buildLegalTools()`.
 */
export async function buildLegalTools() {
  const [searchDesc, structureDesc, textDesc, versionHistoryDesc] =
    await Promise.all([
      toolDescription(SettingKey.TOOL_SEARCH_DESCRIPTION, DEFAULT_TOOL_SEARCH_DESCRIPTION),
      toolDescription(SettingKey.TOOL_STRUCTURE_DESCRIPTION, DEFAULT_TOOL_STRUCTURE_DESCRIPTION),
      toolDescription(SettingKey.TOOL_TEXT_DESCRIPTION, DEFAULT_TOOL_TEXT_DESCRIPTION),
      toolDescription(
        SettingKey.TOOL_VERSION_HISTORY_DESCRIPTION,
        DEFAULT_TOOL_VERSION_HISTORY_DESCRIPTION,
      ),
    ]);

  /**
   * Поиск релевантных статей законодательства (гибридный dense+FTS+RRF).
   * Один запрос за вызов; domains — слаги областей права через запятую.
   */
  const searchLegalDocumentsTool = createTool({
    id: "search_legal_documents",
    description: searchDesc,
    inputSchema: z.object({
      query: z
        .string()
        .describe("Юридический поисковый запрос на русском (один запрос за вызов)"),
      domains: z
        .string()
        .optional()
        .describe(
          "Опционально: слаги областей права через запятую, напр. 'family,civil'. Пусто — поиск по всем областям.",
        ),
      scope: z
        .enum(["current", "upcoming", "historical"])
        .optional()
        .describe(
          "Область по редакциям: 'current' (деф., действующие нормы), 'upcoming' (будущие), 'historical' (утратившие силу). Меняй только по явному запросу про будущее/историю.",
        ),
    }),
    execute: async ({ query, domains, scope }) => {
      const domainList = (domains ?? "")
        .split(",")
        .map((s: string) => s.trim())
        .filter(Boolean);
      const searchScope: SearchScope = scope ?? "current";
      logger.debug(
        { query, domainList, scope: searchScope },
        "tool:search_legal_documents",
      );
      const results = await performSearch(query, domainList, searchScope);
      return {
        count: results.length,
        results: results.map((r) => ({
          documentId: r.documentId,
          documentName: r.documentName,
          headingPath: r.headingPath,
          articleNumber: r.articleNumber,
          url: r.url,
          text: r.text,
          hasUpcomingVersion: r.hasUpcomingVersion,
          upcomingFrom: r.upcomingFrom,
        })),
      };
    },
  });

  /**
   * Оглавление документа (разделы/главы/статьи) по регистрационному номеру.
   */
  const documentStructureTool = createTool({
    id: "document_structure",
    description: structureDesc,
    inputSchema: z.object({
      documentId: z.coerce
        .number()
        .int()
        .describe(
          "Числовой id документа (поле documentId из результатов поиска, напр. 4)",
        ),
      versionId: z.coerce
        .number()
        .int()
        .optional()
        .describe(
          "Опционально: id конкретной редакции (из get_version_history). Пусто — действующая редакция.",
        ),
    }),
    execute: async ({ documentId, versionId }) => {
      // documentId приведён к number через z.coerce; Mastra типизирует вход как unknown.
      const id = Number(documentId);
      const vId = versionId != null ? Number(versionId) : undefined;
      logger.debug({ documentId: id, versionId: vId }, "tool:document_structure");
      return getDocumentStructure(id, vId);
    },
  });

  /**
   * Полный текст нормативного документа по регистрационному номеру.
   */
  const documentTextTool = createTool({
    id: "get_document_text",
    description: textDesc,
    inputSchema: z.object({
      documentId: z.coerce
        .number()
        .int()
        .describe(
          "Числовой id документа (поле documentId из результатов поиска, напр. 4)",
        ),
      versionId: z.coerce
        .number()
        .int()
        .optional()
        .describe(
          "Опционально: id конкретной редакции (из get_version_history). Пусто — действующая редакция.",
        ),
    }),
    execute: async ({ documentId, versionId }) => {
      // documentId приведён к number через z.coerce; Mastra типизирует вход как unknown.
      const id = Number(documentId);
      const vId = versionId != null ? Number(versionId) : undefined;
      logger.debug({ documentId: id, versionId: vId }, "tool:get_document_text");
      return getDocumentText(id, vId);
    },
  });

  /**
   * История редакций закона (действующая/будущие/прошлые) по числовому id.
   */
  const versionHistoryTool = createTool({
    id: "get_version_history",
    description: versionHistoryDesc,
    inputSchema: z.object({
      documentId: z.coerce
        .number()
        .int()
        .describe(
          "Числовой id документа (поле documentId из результатов поиска, напр. 4)",
        ),
    }),
    execute: async ({ documentId }) => {
      const id = Number(documentId);
      logger.debug({ documentId: id }, "tool:get_version_history");
      return getVersionHistory(id);
    },
  });

  return {
    search_legal_documents: searchLegalDocumentsTool,
    document_structure: documentStructureTool,
    get_document_text: documentTextTool,
    get_version_history: versionHistoryTool,
  };
}
