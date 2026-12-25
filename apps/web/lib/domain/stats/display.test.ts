import { describe, expect, it } from "vitest";
import type { TenantMoneyFormat } from "@repo/shared";
import {
  barPercent,
  dayLabel,
  formatAmountWhole,
  formatClock,
  hourSpan,
  rangeLabel,
  weekTick,
} from "./display";

const RO = {
  currency: "RON",
  currency_symbol: "lei",
  symbol_position: "suffix",
  symbol_space: true,
  decimal_separator: ",",
  thousands_separator: ".",
} as TenantMoneyFormat;

describe("stats display helpers", () => {
  it("labels days without shifting them across timezones", () => {
    expect(dayLabel("2026-12-18")).toBe("Fri 18 Dec");
    expect(weekTick("2026-12-18")).toBe("Fri 18");
    expect(rangeLabel("2026-12-12", "2026-12-18")).toBe("12 Dec – 18 Dec");
  });
  it("formats the clock in the tenant timezone", () => {
    expect(formatClock("2026-12-18T17:42:00Z", "Europe/Bucharest")).toBe("19:42");
    expect(formatClock("nope", "Europe/Bucharest")).toBe("");
  });
  it("spans an hour, also across midnight", () => {
    expect(hourSpan(13)).toBe("13:00–14:00");
    expect(hourSpan(23)).toBe("23:00–00:00");
  });
  it("scales bars, keeping a small value visible", () => {
    expect(barPercent(50, 100)).toBe(50);
    expect(barPercent(1, 1000)).toBe(2);
    expect(barPercent(0, 1000)).toBe(0);
    expect(barPercent(5, 0)).toBe(0);
  });
  it("writes whole amounts without symbol or decimals", () => {
    expect(formatAmountWhole(189000, RO, "RON")).toBe("1.890");
    expect(formatAmountWhole(0, RO, "RON")).toBe("0");
    expect(formatAmountWhole(62049, RO, "RON")).toBe("620");
  });
});
