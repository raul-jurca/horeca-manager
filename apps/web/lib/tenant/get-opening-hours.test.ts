import { beforeEach, describe, expect, it, vi } from "vitest";

const { result, from, order, eq } = vi.hoisted(() => {
  const result = { current: { data: null as unknown, error: null as unknown } };
  const chain: Record<string, unknown> = {};
  const eq = vi.fn<(...args: unknown[]) => unknown>(() => chain);
  const order = vi.fn<(...args: unknown[]) => unknown>(() => chain);
  chain.select = () => chain;
  chain.eq = eq;
  chain.order = order;
  chain.then = (resolve: (v: unknown) => unknown) => resolve(result.current);
  const from = vi.fn(() => chain);
  return { result, from, order, eq };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheTag: vi.fn(), cacheLife: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ from }) }));

import { getOpeningHours } from "./get-opening-hours";

const T = "11111111-1111-4111-8111-111111111111";
const ts = "2026-01-01T00:00:00+00:00";
const row = (n: number, weekday: number, opens_at: string, closes_at: string) => ({
  id: `55555555-5555-4555-8555-55555555555${n}`,
  tenant_id: T,
  weekday,
  opens_at,
  closes_at,
  created_at: ts,
  updated_at: ts,
});

beforeEach(() => vi.clearAllMocks());

describe("getOpeningHours", () => {
  it("returns parsed periods, filtered by tenant and ordered by weekday then opening time", async () => {
    result.current = {
      data: [row(1, 0, "12:00:00", "15:00:00"), row(2, 4, "12:00:00", "01:00:00")],
      error: null,
    };
    const hours = await getOpeningHours(T);
    expect(hours.map((h) => h.weekday)).toEqual([0, 4]);
    expect(from).toHaveBeenCalledWith("opening_hours");
    expect(eq).toHaveBeenCalledWith("tenant_id", T);
    expect(order.mock.calls.map((c) => c[0])).toEqual(["weekday", "opens_at"]);
  });

  it("returns an empty list when no hours are set", async () => {
    result.current = { data: [], error: null };
    await expect(getOpeningHours(T)).resolves.toEqual([]);
  });

  it("rejects a malformed tenant id without querying", async () => {
    await expect(getOpeningHours("nope")).rejects.toThrow();
    expect(from).not.toHaveBeenCalled();
  });

  it("surfaces Zod parse failures", async () => {
    result.current = { data: [row(1, 9, "12:00", "15:00")], error: null };
    await expect(getOpeningHours(T)).rejects.toThrow();
  });

  it("surfaces database errors", async () => {
    result.current = { data: null, error: { message: "boom" } };
    await expect(getOpeningHours(T)).rejects.toThrow("boom");
  });
});
