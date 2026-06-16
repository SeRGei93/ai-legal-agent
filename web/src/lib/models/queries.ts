import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { models, type Model } from "@/lib/db/schema";

/** Все модели справочника (включая выключенные) — для админки. */
export async function listModels(): Promise<Model[]> {
  return db.select().from(models).orderBy(asc(models.modelId));
}

/** Идентификаторы только включённых моделей — для валидации и настроек. */
export async function listEnabledModelIds(): Promise<string[]> {
  const rows = await db
    .select({ modelId: models.modelId })
    .from(models)
    .where(eq(models.enabled, true))
    .orderBy(asc(models.modelId));
  return rows.map((r) => r.modelId);
}

/** Включённые модели с названиями — для переключателя в чате. */
export async function listEnabledModels(): Promise<
  Array<{ modelId: string; label: string | null }>
> {
  return db
    .select({ modelId: models.modelId, label: models.label })
    .from(models)
    .where(eq(models.enabled, true))
    .orderBy(asc(models.modelId));
}

/** Добавляет модель (или включает/обновляет ярлык существующей по model_id). */
export async function createModel(
  modelId: string,
  label?: string,
): Promise<Model> {
  const [row] = await db
    .insert(models)
    .values({ modelId, label: label || null, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: models.modelId,
      set: { label: label || null, enabled: true, updatedAt: new Date() },
    })
    .returning();
  return row;
}

/** Включает/выключает модель. */
export async function setModelEnabled(
  id: number,
  enabled: boolean,
): Promise<void> {
  await db
    .update(models)
    .set({ enabled, updatedAt: new Date() })
    .where(eq(models.id, id));
}

/** Удаляет модель из справочника. */
export async function deleteModel(id: number): Promise<void> {
  await db.delete(models).where(eq(models.id, id));
}
