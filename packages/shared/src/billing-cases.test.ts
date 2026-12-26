import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BILLING_DUE_SOON_DAYS,
  BILLING_FILTERS,
  BILLING_PERIODS,
  BILLING_STATES,
  DEACTIVATION_REASON_MAX,
  TENANT_STATUS_FILTERS,
  USAGE_HISTORY_MAX_MONTHS,
  USAGE_WINDOW_DAYS,
} from "./constants";

type NextCase = { name: string; from: string; period: string; anchor: number; expected: string };
type StateCase = {
  name: string;
  today: string;
  complimentary: boolean;
  next_billing_on: string | null;
  state: string;
  days: number | null;
};
const cases = JSON.parse(
  readFileSync(new URL("./billing-cases.json", import.meta.url), "utf8"),
) as { nextBillingDate: NextCase[]; billingState: StateCase[] };

const read = (name: string) =>
  readFileSync(new URL(`../../../supabase/${name}`, import.meta.url), "utf8");
const tap = read("tests/026_billing.test.sql");
const billingSql = read("migrations/20270113000000_billing.sql");
const deactivationSql = read("migrations/20270113000100_tenant_deactivation.sql");
const usageSql = read("migrations/20270113000200_usage.sql");

describe("billing cases (shared by pgTAP and the TypeScript twin, spec 009 amendment 3 AC 3 and 4)", () => {
  it("the table embedded in the pgTAP file equals billing-cases.json", () => {
    const m = /\$cases\$(.*?)\$cases\$/s.exec(tap);
    expect(m, "026_billing.test.sql embeds the table between $cases$ markers").not.toBeNull();
    expect(JSON.parse(m![1]!) as unknown).toEqual(cases);
  });

  it("every month-end case is well formed and its own expectation is internally consistent", () => {
    const names = new Set<string>();
    for (const c of cases.nextBillingDate) {
      expect(names.has(c.name), `duplicate: ${c.name}`).toBe(false);
      names.add(c.name);
      for (const d of [c.from, c.expected]) expect(d).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(BILLING_PERIODS as readonly string[]).toContain(c.period);
      expect(c.anchor).toBeGreaterThanOrEqual(1);
      expect(c.anchor).toBeLessThanOrEqual(31);
      // the result is on the anchor day, clamped to the month's last day, and one period later
      const [fy, fm] = c.from.split("-").map(Number) as [number, number];
      const [ey, em, ed] = c.expected.split("-").map(Number) as [number, number, number];
      const monthsLater = c.period === "monthly" ? 1 : 12;
      expect(ey * 12 + (em - 1)).toBe(fy * 12 + (fm - 1) + monthsLater);
      const lastDay = new Date(Date.UTC(ey, em, 0)).getUTCDate();
      expect(ed).toBe(Math.min(c.anchor, lastDay));
    }
  });

  it("covers the month-end rule of the spec", () => {
    const has = (from: string, period: string, anchor: number, expected: string) =>
      cases.nextBillingDate.some(
        (c) =>
          c.from === from && c.period === period && c.anchor === anchor && c.expected === expected,
      );
    expect(has("2027-01-31", "monthly", 31, "2027-02-28")).toBe(true);
    expect(has("2028-01-31", "monthly", 31, "2028-02-29")).toBe(true);
    expect(has("2027-02-28", "monthly", 31, "2027-03-31")).toBe(true);
    expect(has("2027-03-31", "monthly", 31, "2027-04-30")).toBe(true);
    expect(has("2028-02-29", "yearly", 29, "2029-02-28")).toBe(true);
    expect(has("2031-02-28", "yearly", 29, "2032-02-29")).toBe(true);
  });

  it("the state cases match the rule: complimentary, not set, overdue, due soon (0 to 7 days), ok", () => {
    const day = (iso: string) => {
      const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
      return Date.UTC(y, m - 1, d);
    };
    for (const c of cases.billingState) {
      if (c.complimentary) {
        expect([c.state, c.days]).toEqual(["complimentary", null]);
      } else if (c.next_billing_on === null) {
        expect([c.state, c.days]).toEqual(["not_set", null]);
      } else {
        const diff = Math.round((day(c.next_billing_on) - day(c.today)) / 86_400_000);
        const state = diff < 0 ? "overdue" : diff <= BILLING_DUE_SOON_DAYS ? "due_soon" : "ok";
        expect([c.state, c.days]).toEqual([state, Math.abs(diff)]);
      }
      expect(BILLING_STATES as readonly string[]).toContain(c.state);
    }
  });

  it("covers 0, 1, 7 and 8 days ahead and overdue by 1 day", () => {
    const find = (state: string, days: number) =>
      cases.billingState.some((c) => c.state === state && c.days === days);
    expect(find("due_soon", 0)).toBe(true);
    expect(find("due_soon", 1)).toBe(true);
    expect(find("due_soon", 7)).toBe(true);
    expect(find("ok", 8)).toBe(true);
    expect(find("overdue", 1)).toBe(true);
    expect(cases.billingState.some((c) => c.state === "complimentary")).toBe(true);
    expect(cases.billingState.some((c) => c.state === "not_set")).toBe(true);
  });
});

describe("amendment 3 constants (parity with the migrations)", () => {
  it("billing states, periods, filters and the due-soon window", () => {
    for (const s of BILLING_STATES) expect(billingSql).toContain(`'${s}'`);
    for (const p of BILLING_PERIODS) expect(billingSql).toContain(`'${p}'`);
    expect(billingSql).toContain(`p_next_billing_on - p_today <= ${BILLING_DUE_SOON_DAYS}`);
    for (const f of BILLING_FILTERS) expect(deactivationSql).toContain(`'${f}'`);
    expect(BILLING_FILTERS).toEqual(["all", "due_soon", "overdue", "complimentary", "not_set"]);
  });

  it("status filters, the reason limit, the usage windows and the history range", () => {
    for (const f of TENANT_STATUS_FILTERS) expect(deactivationSql).toContain(`'${f}'`);
    expect(deactivationSql).toContain(`length(v_reason) > ${DEACTIVATION_REASON_MAX}`);
    expect(usageSql).toContain(`p_days not in (${USAGE_WINDOW_DAYS.join(", ")})`);
    expect(usageSql).toContain(`p_months not between 1 and ${USAGE_HISTORY_MAX_MONTHS}`);
  });
});
