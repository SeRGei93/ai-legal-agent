/** Тесты строгой валидации редакций (lib/versions/validate.ts). */
import { describe, it, expect } from "vitest";
import {
  rangesOverlap,
  assertCurrentHasDate,
  assertFromBeforeTo,
  assertNoOverlap,
  validateVersionDecision,
} from "@/lib/versions/validate";

describe("rangesOverlap", () => {
  it("пересекающиеся интервалы", () => {
    expect(
      rangesOverlap(
        { from: "2020-01-01", to: "2021-01-01" },
        { from: "2020-06-01", to: "2022-01-01" },
      ),
    ).toBe(true);
  });

  it("касание концами не считается пересечением", () => {
    expect(
      rangesOverlap(
        { from: "2020-01-01", to: "2021-01-01" },
        { from: "2021-01-01", to: "2022-01-01" },
      ),
    ).toBe(false);
  });

  it("раздельные интервалы", () => {
    expect(
      rangesOverlap(
        { from: "2020-01-01", to: "2020-06-01" },
        { from: "2021-01-01", to: "2021-06-01" },
      ),
    ).toBe(false);
  });

  it("открытые границы (null) трактуются как ±бесконечность", () => {
    expect(
      rangesOverlap({ from: "2020-01-01", to: null }, { from: "2025-01-01", to: null }),
    ).toBe(true);
    expect(
      rangesOverlap({ from: null, to: "2020-01-01" }, { from: "2025-01-01", to: null }),
    ).toBe(false);
  });
});

describe("assertCurrentHasDate", () => {
  it("current без даты — ошибка", () => {
    expect(() => assertCurrentHasDate("current", null)).toThrow();
  });
  it("current с датой — ок", () => {
    expect(() => assertCurrentHasDate("current", "2020-01-01")).not.toThrow();
  });
  it("upcoming без даты — ок", () => {
    expect(() => assertCurrentHasDate("upcoming", null)).not.toThrow();
  });
});

describe("assertFromBeforeTo", () => {
  it("from позже to — ошибка", () => {
    expect(() => assertFromBeforeTo("2021-01-01", "2020-01-01")).toThrow();
  });
  it("from раньше to — ок", () => {
    expect(() => assertFromBeforeTo("2020-01-01", "2021-01-01")).not.toThrow();
  });
  it("отсутствие одной из границ — ок", () => {
    expect(() => assertFromBeforeTo("2020-01-01", null)).not.toThrow();
    expect(() => assertFromBeforeTo(null, "2021-01-01")).not.toThrow();
  });
});

describe("assertNoOverlap", () => {
  it("пересечение с существующей редакцией — ошибка", () => {
    expect(() =>
      assertNoOverlap({ from: "2020-01-01", to: null }, [
        { from: "2019-01-01", to: null },
      ]),
    ).toThrow();
  });
  it("стыковка без пересечения — ок", () => {
    expect(() =>
      assertNoOverlap({ from: "2021-01-01", to: null }, [
        { from: "2019-01-01", to: "2021-01-01" },
      ]),
    ).not.toThrow();
  });
});

describe("validateVersionDecision", () => {
  it("новая будущая редакция без пересечений — ок", () => {
    expect(() =>
      validateVersionDecision(
        { status: "upcoming", inForceFrom: "2026-01-01", inForceTo: null },
        [{ from: "2020-01-01", to: "2026-01-01" }],
      ),
    ).not.toThrow();
  });

  it("current без даты вступления — ошибка", () => {
    expect(() =>
      validateVersionDecision(
        { status: "current", inForceFrom: null, inForceTo: null },
        [],
      ),
    ).toThrow();
  });

  it("пересечение интервалов — ошибка", () => {
    expect(() =>
      validateVersionDecision(
        { status: "upcoming", inForceFrom: "2020-06-01", inForceTo: "2021-06-01" },
        [{ from: "2020-01-01", to: "2021-01-01" }],
      ),
    ).toThrow();
  });
});
