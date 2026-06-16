/**
 * Классификация документа по доменам (порт rag/cmd/classify/main.go).
 * Шаг пайплайна: определяет 1-3 домена для документа на основе LLM-анализа
 * названия, описания и структуры разделов (для кодексов с >5 разделами).
 */

import { generateText } from "ai";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  documents,
  documentTexts,
  chunks,
  domains,
  documentDomains,
} from "@/lib/db/schema";
import { resolveClassificationModel } from "@/mastra/provider";
import { settingsService } from "@/lib/settings/service";
import { SettingKey } from "@/lib/settings/keys";
import {
  DEFAULT_CLASSIFY_DOCUMENT_PROMPT,
  DEFAULT_CLASSIFY_SECTIONS_PROMPT,
} from "@/mastra/prompts";
import { logger } from "@/lib/logger";

// ---------------------------------------------------------------------------
// Вспомогательные функции
// ---------------------------------------------------------------------------

/**
 * Строит блок доменов для подстановки в промпт.
 * Формат: `- slug: Name — Description\n`
 */
async function buildDomainsBlock(): Promise<string> {
  const rows = await db
    .select({
      slug: domains.slug,
      name: domains.name,
      description: domains.description,
    })
    .from(domains);

  return rows
    .map((d) => `- ${d.slug}: ${d.name}${d.description ? ` — ${d.description}` : ""}`)
    .join("\n");
}

/**
 * Извлекает JSON-объект из ответа LLM, убирая мусор вокруг.
 * Ищет первый `{` и последний `}`, берёт подстроку между ними.
 */
function extractJSON(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) {
    return text.trim();
  }
  return text.slice(start, end + 1);
}

// ---------------------------------------------------------------------------
// Классификация документа
// ---------------------------------------------------------------------------

/**
 * Классифицирует документ по доменам на основе текста КОНКРЕТНОЙ РЕДАКЦИИ
 * (обычно действующей). Возвращает список slug доменов (1-3 штуки).
 */
export async function classifyDocument(
  documentId: number,
  versionId: number,
): Promise<string[]> {
  const log = logger.child({ documentId, versionId, fn: "classifyDocument" });

  // 1. Загружаем документ
  const [doc] = await db
    .select({
      id: documents.id,
      name: documents.name,
    })
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);

  if (!doc) {
    throw new Error(`Документ ${documentId} не найден`);
  }

  // Превью полного текста редакции (для классификации по содержанию)
  const [textRow] = await db
    .select({ fullText: documentTexts.fullText })
    .from(documentTexts)
    .where(eq(documentTexts.versionId, versionId))
    .limit(1);

  // 2. Строим блок доменов (единожды, используем для обоих промптов)
  const domainsBlock = await buildDomainsBlock();

  // 3. Загружаем полный список slug для валидации
  const allDomainRows = await db
    .select({ slug: domains.slug })
    .from(domains);
  const validSlugSet = new Set(allDomainRows.map((d) => d.slug));

  // 4. Системный промпт (переопределяемый из settings)
  const rawSystemPrompt = await settingsService.get(
    SettingKey.CLASSIFY_DOCUMENT_PROMPT,
  );
  const systemPrompt = (rawSystemPrompt || DEFAULT_CLASSIFY_DOCUMENT_PROMPT).replace(
    "{{DOMAINS}}",
    domainsBlock + "\n",
  );

  // 5. User message
  const descPreview = textRow?.fullText ? textRow.fullText.slice(0, 500) : "";
  const userMessage = `Название: ${doc.name}\nСодержание: ${descPreview}...`;

  log.debug({ name: doc.name }, "classifyDocument: вызов LLM");

  // 6. LLM-вызов
  const model = await resolveClassificationModel();
  const { text: rawText } = await generateText({
    model,
    system: systemPrompt,
    prompt: userMessage,
    temperature: 0.1,
    maxOutputTokens: 200,
  });

  // 7. Парсим {"domains": [...]}
  let validDomains: string[] = [];
  try {
    const json = JSON.parse(extractJSON(rawText)) as { domains?: unknown };
    const arr = Array.isArray(json.domains) ? json.domains : [];
    validDomains = (arr as unknown[])
      .filter((s): s is string => typeof s === "string" && validSlugSet.has(s))
      .slice(0, 3);
  } catch (err) {
    log.warn({ err, rawText }, "classifyDocument: не удалось распарсить ответ LLM");
  }

  log.info({ validDomains }, "classifyDocument: основные домены");

  // 8. Доклассификация для кодексов с >5 разделами/главами
  if (validDomains.length > 0) {
    // Иерархические пути чанков действующей редакции
    const headingRows = await db
      .select({ headingPath: chunks.headingPath })
      .from(chunks)
      .where(eq(chunks.versionId, versionId));

    // Уникальные метки разделов/глав из иерархического пути чанков
    // ("Раздел I → Глава 1 → Ст.5" → "Раздел I → Глава 1")
    const labelSet = new Set<string>();
    for (const it of headingRows) {
      if (!it.headingPath) continue;
      const prefix = it.headingPath.split(" → ").slice(0, -1).join(" → ");
      if (prefix) labelSet.add(prefix);
    }
    const allLabels = [...labelSet];

    if (allLabels.length > 5) {
      log.debug(
        { sections: allLabels.length },
        "classifyDocument: запуск доклассификации разделов",
      );

      const labels = allLabels.slice(0, 30);

      if (labels.length > 0) {
        const primaryDomains = validDomains.join(", ");

        const rawSystem2 = await settingsService.get(
          SettingKey.CLASSIFY_SECTIONS_PROMPT,
        );
        const system2 = (rawSystem2 || DEFAULT_CLASSIFY_SECTIONS_PROMPT)
          .replace("{{DOMAINS}}", domainsBlock + "\n")
          .replace("{{PRIMARY_DOMAINS}}", primaryDomains);

        const user2 = `Документ: ${doc.name}\n\nРазделы:\n${labels.map((l) => `- ${l}`).join("\n")}`;

        const { text: rawText2 } = await generateText({
          model,
          system: system2,
          prompt: user2,
          temperature: 0.1,
          maxOutputTokens: 200,
        });

        try {
          const json2 = JSON.parse(extractJSON(rawText2)) as {
            additional_domains?: unknown;
          };
          const arr2 = Array.isArray(json2.additional_domains)
            ? json2.additional_domains
            : [];
          const additional = (arr2 as unknown[]).filter(
            (s): s is string =>
              typeof s === "string" &&
              validSlugSet.has(s) &&
              !validDomains.includes(s),
          );
          validDomains = [...validDomains, ...additional];
          log.info(
            { additional, total: validDomains },
            "classifyDocument: домены после доклассификации",
          );
        } catch (err) {
          log.warn(
            { err, rawText2 },
            "classifyDocument: не удалось распарсить ответ доклассификации",
          );
        }
      }
    }
  }

  return validDomains;
}

// ---------------------------------------------------------------------------
// Сохранение доменов
// ---------------------------------------------------------------------------

/**
 * Сохраняет домены документа в БД:
 * очищает старые document_domains и вставляет новые.
 */
export async function saveDocumentDomains(
  documentId: number,
  slugs: string[],
): Promise<void> {
  if (slugs.length === 0) return;

  // Маппинг slug → domain.id
  const matchedDomains = await db
    .select({ id: domains.id, slug: domains.slug })
    .from(domains)
    .where(inArray(domains.slug, slugs));

  const domainIds = matchedDomains.map((d) => d.id);

  if (domainIds.length === 0) return;

  // Удаляем старые связи документа
  await db
    .delete(documentDomains)
    .where(eq(documentDomains.documentId, documentId));

  // Вставляем новые
  await db
    .insert(documentDomains)
    .values(domainIds.map((domainId) => ({ documentId, domainId })))
    .onConflictDoNothing();
}

// ---------------------------------------------------------------------------
// Точка входа для пайплайна
// ---------------------------------------------------------------------------

/**
 * Классифицирует документ (по тексту указанной редакции) и сохраняет домены.
 * Экспортируется для вызова из пайплайна индексации.
 */
export async function classifyAndSave(
  documentId: number,
  versionId: number,
): Promise<void> {
  const log = logger.child({ documentId, versionId, fn: "classifyAndSave" });
  log.info("classifyAndSave: start");

  const slugs = await classifyDocument(documentId, versionId);

  if (slugs.length === 0) {
    log.warn("classifyAndSave: домены не определены, пропускаем сохранение");
    return;
  }

  await saveDocumentDomains(documentId, slugs);
  log.info({ slugs }, "classifyAndSave: домены сохранены");
}
