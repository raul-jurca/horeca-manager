import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearMenuItemLookupCache, menuItemExists } from "./proxy-menu-item";

const T = "11111111-1111-4111-8111-111111111111";
const I = "22222222-2222-4222-8222-222222222222";

const fetchMock = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  clearMenuItemLookupCache();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const reply = (rows: unknown[], ok = true) =>
  fetchMock.mockResolvedValue({ ok, status: ok ? 200 : 500, json: async () => rows });

describe("menuItemExists", () => {
  it("queries one tenant's items with the anon key only", async () => {
    reply([{ id: I }]);
    expect(await menuItemExists(T, I)).toBe(true);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain(`tenant_id=eq.${T}`);
    expect(init.headers.apikey).toBe("anon");
  });

  it("is false for an id that is not in the tenant's menu", async () => {
    reply([{ id: I }]);
    expect(await menuItemExists(T, "33333333-3333-4333-8333-333333333333")).toBe(false);
  });

  it("answers any number of ids from one query within 30s, then refetches", async () => {
    reply([{ id: I }]);
    await menuItemExists(T, I);
    await menuItemExists(T, "33333333-3333-4333-8333-333333333333");
    await menuItemExists(T, "44444444-4444-4444-8444-444444444444");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_001);
    await menuItemExists(T, I);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps tenants apart and bounds the cache", async () => {
    reply([{ id: I }]);
    await menuItemExists(T, I);
    reply([]);
    expect(await menuItemExists("55555555-5555-4555-8555-555555555555", I)).toBe(false);
    expect(await menuItemExists(T, I)).toBe(true);
    for (let n = 0; n < 205; n++) await menuItemExists(`t${n}`, I);
    await menuItemExists(T, I);
    expect(fetchMock).toHaveBeenCalledTimes(2 + 205 + 1);
  });

  it("throws (and does not cache) when the lookup fails", async () => {
    reply([], false);
    await expect(menuItemExists(T, I)).rejects.toThrow();
    reply([{ id: I }]);
    expect(await menuItemExists(T, I)).toBe(true);
  });

  it("throws when the Supabase env is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    await expect(menuItemExists(T, I)).rejects.toThrow();
  });
});
