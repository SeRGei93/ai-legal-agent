/**
 * Чистые функции валидации редакций (без БД) — пригодны для юнит-тестов.
 * Строгие правила назначения редакции при модерации.
 */

import type { VersionStatus } from "@/lib/db/schema";

/** Полуинтервал действия редакции [from, to); null = безграничен. */
export interface DateRange {
  from: string | null;
  to: string | null;
}

const MIN_DATE = "0000-01-01";
const MAX_DATE = "9999-12-31";

/**
 * Пересекаются ли два интервала действия. Границы — ISO YYYY-MM-DD
 * (сравнимы лексикографически). Касание концами (a.to == b.from) пересечением
 * НЕ считается — это корректная стыковка соседних редакций.
 */
export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  const aFrom = a.from ?? MIN_DATE;
  const aTo = a.to ?? MAX_DATE;
  const bFrom = b.from ?? MIN_DATE;
  const bTo = b.to ?? MAX_DATE;
  return aFrom < bTo && bFrom < aTo;
}

/** Действующей редакции (current) обязательна дата вступления в силу. */
export function assertCurrentHasDate(
  status: VersionStatus,
  inForceFrom: string | null | undefined,
): void {
  if (status === "current" && !inForceFrom) {
    throw new Error(
      "Действующей редакции необходима дата вступления в силу (inForceFrom).",
    );
  }
}

/** from не может быть позже to. */
export function assertFromBeforeTo(
  inForceFrom: string | null | undefined,
  inForceTo: string | null | undefined,
): void {
  if (inForceFrom && inForceTo && inForceFrom > inForceTo) {
    throw new Error(
      "Дата вступления в силу не может быть позже даты утраты силы.",
    );
  }
}

/**
 * Интервал новой редакции не должен пересекаться с уже существующими.
 * existing — интервалы прочих редакций того же закона (без замещаемой current).
 */
export function assertNoOverlap(
  target: DateRange,
  existing: DateRange[],
): void {
  for (const r of existing) {
    if (rangesOverlap(target, r)) {
      throw new Error(
        `Интервал действия редакции пересекается с существующей редакцией (${r.from ?? "—"} … ${r.to ?? "—"}).`,
      );
    }
  }
}

export interface VersionDecisionInput {
  status: VersionStatus;
  inForceFrom: string | null;
  inForceTo: string | null;
}

/**
 * Полная строгая валидация назначаемой редакции относительно существующих.
 * existing — интервалы прочих редакций закона (исключая замещаемую current,
 * если новая тоже current — она будет демоутнута пайплайном).
 */
export function validateVersionDecision(
  input: VersionDecisionInput,
  existing: DateRange[],
): void {
  assertCurrentHasDate(input.status, input.inForceFrom);
  assertFromBeforeTo(input.inForceFrom, input.inForceTo);
  assertNoOverlap({ from: input.inForceFrom, to: input.inForceTo }, existing);
}
