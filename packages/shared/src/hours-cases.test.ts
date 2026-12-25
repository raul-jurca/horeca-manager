import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HOURS_PERIOD_CASES } from "./hours-cases";

const tap = readFileSync(
  new URL("../../../supabase/tests/019_manage_settings_menu.test.sql", import.meta.url),
  "utf8",
);

describe("hours period cases (shared by pgTAP and the TypeScript twin)", () => {
  it("the table embedded in the pgTAP file equals hours-cases.ts", () => {
    const m = /\$cases\$(.*?)\$cases\$/s.exec(tap);
    expect(m, "the pgTAP file embeds the table between $cases$ markers").not.toBeNull();
    const embedded = JSON.parse(m![1]!) as unknown;
    expect(embedded).toEqual(JSON.parse(JSON.stringify(HOURS_PERIOD_CASES)));
  });

  it("every case is well formed", () => {
    const names = new Set<string>();
    for (const c of HOURS_PERIOD_CASES) {
      expect(names.has(c.name), `duplicate case name: ${c.name}`).toBe(false);
      names.add(c.name);
      expect(Number.isNaN(Date.parse(c.at))).toBe(false);
      if (c.end !== null) {
        expect(Date.parse(c.end)).toBeGreaterThanOrEqual(Date.parse(c.at));
      }
      for (const r of c.rows) {
        expect(r.weekday).toBeGreaterThanOrEqual(0);
        expect(r.weekday).toBeLessThanOrEqual(6);
        expect(r.opens_at).toMatch(/^\d\d:\d\d$/);
        expect(r.closes_at).toMatch(/^\d\d:\d\d$/);
        expect(r.opens_at).not.toBe(r.closes_at);
      }
    }
  });

  it("covers the situations of plan 006 U7", () => {
    const all = HOURS_PERIOD_CASES.map((c) => c.name).join("\n");
    for (const word of [
      "overnight",
      "touching",
      "all day",
      "Sunday into Monday",
      "whole week",
      "one minute",
      "spring change",
      "autumn change",
    ]) {
      expect(all, word).toContain(word);
    }
    expect(HOURS_PERIOD_CASES.filter((c) => c.end === null).length).toBeGreaterThanOrEqual(2);
    expect(HOURS_PERIOD_CASES.some((c) => c.end === c.at)).toBe(true);
  });
});
