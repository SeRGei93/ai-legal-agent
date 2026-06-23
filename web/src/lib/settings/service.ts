import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { settings } from "@/lib/db/schema";
import { decryptSecret, encryptSecret, maskSecret } from "./crypto";
import { SETTING_META, SECRET_KEYS, SettingKey, type SettingKeyValue } from "./keys";

const log = logger.child({ module: "settings-service" });

class SettingsService {
  private cache = new Map<string, string>();
  private loadedAt = 0;

  /**
   * TTL кэша. По истечении следующее чтение перечитывает БД. Нужно, потому что
   * в Next.js App Router route handlers и RSC-страницы исполняются в РАЗНЫХ
   * module-инстансах: запись через PUT обновляет кэш только своего инстанса,
   * а кэш инстанса страницы без TTL остался бы навсегда со старым снимком
   * (отсюда «сброс» выбранной модели на дефолт после перезагрузки).
   */
  private static readonly TTL_MS = 5_000;

  /** Загружает все настройки из БД в кэш. */
  async loadAll(): Promise<void> {
    const rows = await db.select().from(settings);
    const next = new Map<string, string>();
    for (const row of rows) {
      if (row.value === null) continue;
      try {
        const value = row.isEncrypted ? decryptSecret(row.value) : row.value;
        next.set(row.key, value);
      } catch (err) {
        log.warn({ key: row.key, err }, "не удалось расшифровать настройку, пропускаем");
      }
    }
    this.cache = next;
    this.loadedAt = Date.now();
    log.debug({ count: this.cache.size }, "настройки загружены из БД");
  }

  private async ensureLoaded(): Promise<void> {
    if (Date.now() - this.loadedAt > SettingsService.TTL_MS) {
      await this.loadAll();
    }
  }

  /** Получает значение по ключу (лениво загружает кэш). */
  async get(key: SettingKeyValue): Promise<string> {
    await this.ensureLoaded();
    log.debug({ key }, "settings.get");

    if (this.cache.has(key)) {
      return this.cache.get(key)!;
    }

    // Фолбэк на дефолт из метаданных (для секретов default пустой —
    // ключ OpenRouter берётся ТОЛЬКО из БД, не из окружения).
    const meta = SETTING_META[key];
    if (meta.default !== "") {
      return meta.default;
    }

    return "";
  }

  /** Получает несколько значений сразу. */
  async getMany(keys: SettingKeyValue[]): Promise<Record<string, string>> {
    const result: Record<string, string> = {};
    for (const key of keys) {
      result[key] = await this.get(key);
    }
    return result;
  }

  /** Получает все ключи. */
  async getAll(): Promise<Record<string, string>> {
    return this.getMany(Object.values(SettingKey) as SettingKeyValue[]);
  }

  /** Сохраняет значение: шифрует если нужно, upsert в БД, обновляет кэш. */
  async set(key: SettingKeyValue, value: string): Promise<void> {
    log.debug({ key }, "settings.set");
    const meta = SETTING_META[key];
    const isEncrypted = meta.encrypted;
    const storedValue = isEncrypted ? encryptSecret(value) : value;

    await db
      .insert(settings)
      .values({ key, value: storedValue, isEncrypted, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: storedValue, isEncrypted, updatedAt: new Date() },
      });

    this.cache.set(key, value);
  }

  /** Сохраняет несколько настроек. */
  async setMany(entries: Partial<Record<SettingKeyValue, string>>): Promise<void> {
    for (const [key, value] of Object.entries(entries) as [SettingKeyValue, string][]) {
      if (value !== undefined) {
        await this.set(key, value);
      }
    }
  }

  /** Возвращает конфигурацию OpenRouter. Ключ — ТОЛЬКО из БД (settings). */
  async getOpenRouterConfig(): Promise<{ apiKey: string; baseURL: string }> {
    const apiKey = await this.get(SettingKey.OPENROUTER_API_KEY);
    const baseURL = process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1";
    return { apiKey, baseURL };
  }

  /** Возвращает все настройки с замаскированными секретами. */
  async getMaskedAll(): Promise<Record<string, string>> {
    const all = await this.getAll();
    for (const key of SECRET_KEYS) {
      if (all[key]) {
        all[key] = maskSecret(all[key]);
      }
    }
    return all;
  }

  /** Сбрасывает кэш (например, после внешнего изменения). */
  invalidate(): void {
    this.loadedAt = 0;
    this.cache.clear();
    log.debug("кэш настроек сброшен");
  }
}

export const settingsService = new SettingsService();
