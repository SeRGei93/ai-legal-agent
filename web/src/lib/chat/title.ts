import { generateText } from "ai";
import { resolveChatModel } from "@/mastra/provider";
import { settingsService } from "@/lib/settings/service";
import { SettingKey } from "@/lib/settings/keys";
import { DEFAULT_TITLE_PROMPT } from "@/mastra/prompts";
import { logger } from "@/lib/logger";

/** Генерация заголовка чата (порт generate_title.go): ≤30 символов, temp 0.7. */
export async function generateChatTitle(dialog: string): Promise<string> {
  try {
    const model = await resolveChatModel();
    const tmpl =
      (await settingsService.get(SettingKey.TITLE_PROMPT)) || DEFAULT_TITLE_PROMPT;
    const prompt = tmpl.replaceAll("{{DIALOG}}", dialog);
    const { text } = await generateText({
      model,
      prompt,
      temperature: 0.7,
      maxOutputTokens: 100,
      // Отключаем reasoning: для reasoning-моделей (deepseek-v4, gpt-oss и др.)
      // весь бюджет токенов уходил на размышления, а content приходил пустым —
      // заголовок всегда падал в дефолт «Новый чат». Для обычных моделей флаг
      // безвреден (OpenRouter его игнорирует).
      providerOptions: { openrouter: { reasoning: { enabled: false } } },
    });
    let title = text.trim().replace(/^["'«»\s]+|["'«»\s]+$/g, "");
    const runes = [...title];
    if (runes.length > 30) title = runes.slice(0, 30).join("") + "...";
    return title || "Новый чат";
  } catch (err) {
    logger.error({ err }, "generateChatTitle failed");
    return "Новый чат";
  }
}
