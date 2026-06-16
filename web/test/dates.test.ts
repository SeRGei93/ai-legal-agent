/** Тесты разбора русских дат → ISO (lib/versions/dates.ts). */
import { describe, it, expect } from "vitest";
import { parseRuDate } from "@/lib/versions/dates";

describe("parseRuDate", () => {
  it("разбирает дату с 'г.'", () => {
    expect(parseRuDate("26 июля 1999 г.")).toBe("1999-07-26");
  });

  it("разбирает дату без 'г.'", () => {
    expect(parseRuDate("3 мая 2024")).toBe("2024-05-03");
  });

  it("различает март и май (порядок стеблей)", () => {
    expect(parseRuDate("15 марта 2021")).toBe("2021-03-15");
    expect(parseRuDate("9 мая 2020")).toBe("2020-05-09");
  });

  it("дополняет нулями день и месяц", () => {
    expect(parseRuDate("1 января 2020 г.")).toBe("2020-01-01");
  });

  it("разбирает декабрь", () => {
    expect(parseRuDate("31 декабря 2000 г.")).toBe("2000-12-31");
  });

  it("извлекает дату из длинной строки преамбулы", () => {
    expect(parseRuDate("Принят 7 ноября 2018 г. № 130-З")).toBe("2018-11-07");
  });

  it("возвращает null для пустого/невалидного ввода", () => {
    expect(parseRuDate(null)).toBeNull();
    expect(parseRuDate(undefined)).toBeNull();
    expect(parseRuDate("")).toBeNull();
    expect(parseRuDate("без даты")).toBeNull();
    expect(parseRuDate("32 квартобря 2020")).toBeNull();
  });
});
