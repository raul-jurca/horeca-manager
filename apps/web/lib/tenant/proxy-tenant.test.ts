import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearTenantLookupCache, lookupTenant, lookupTenantId } from "./proxy-tenant";

const fetchMock = vi.fn();

beforeEach(() => {
  clearTenantLookupCache();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const rows = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });

describe("lookupTenantId", () => {
  it("queries PostgREST with the anon key and returns the id", async () => {
    fetchMock.mockResolvedValue(rows([{ id: "t-1", deactivated_at: null }]));
    await expect(lookupTenantId("bistro")).resolves.toBe("t-1");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      "http://db.test/rest/v1/tenants?select=id,deactivated_at&slug=eq.bistro&limit=1",
    );
    expect(init.headers.apikey).toBe("anon");
    expect(init.cache).toBe("no-store");
  });

  it("returns null for an unknown slug", async () => {
    fetchMock.mockResolvedValue(rows([]));
    await expect(lookupTenantId("nope")).resolves.toBeNull();
  });

  it("caches hits and misses for a short time, then asks again", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(rows([{ id: "t-1", deactivated_at: null }]));
    await lookupTenantId("bistro");
    await lookupTenantId("bistro");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(31_000);
    await lookupTenantId("bistro");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockResolvedValue(rows([]));
    await lookupTenantId("nope");
    await lookupTenantId("nope");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(6_000);
    await lookupTenantId("nope");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("throws (and does not cache) when the lookup fails", async () => {
    fetchMock.mockResolvedValueOnce(rows(null, false));
    await expect(lookupTenantId("bistro")).rejects.toThrow("Tenant lookup failed");
    fetchMock.mockResolvedValueOnce(rows([{ id: "t-1", deactivated_at: null }]));
    await expect(lookupTenantId("bistro")).resolves.toBe("t-1");
  });

  it("throws without Supabase env", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    await expect(lookupTenantId("bistro")).rejects.toThrow("not set");
  });
});

describe("lookupTenant", () => {
  it("says whether the tenant is deactivated", async () => {
    fetchMock.mockResolvedValue(rows([{ id: "t-2", deactivated_at: "2027-01-05T10:00:00+00:00" }]));
    await expect(lookupTenant("closed")).resolves.toEqual({ id: "t-2", deactivated: true });
    fetchMock.mockResolvedValue(rows([{ id: "t-1", deactivated_at: null }]));
    await expect(lookupTenant("bistro")).resolves.toEqual({ id: "t-1", deactivated: false });
  });

  it("returns null for an unknown slug and keeps lookupTenantId's answer the id alone", async () => {
    fetchMock.mockResolvedValue(rows([]));
    await expect(lookupTenant("nope")).resolves.toBeNull();
    fetchMock.mockResolvedValue(rows([{ id: "t-2", deactivated_at: "2027-01-05T10:00:00+00:00" }]));
    await expect(lookupTenantId("closed")).resolves.toBe("t-2");
  });

  it("caches the deactivated flag for the same short time as the id", async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(rows([{ id: "t-1", deactivated_at: null }]));
    await lookupTenant("bistro");
    fetchMock.mockResolvedValue(rows([{ id: "t-1", deactivated_at: "2027-01-05T10:00:00+00:00" }]));
    await expect(lookupTenant("bistro")).resolves.toEqual({ id: "t-1", deactivated: false });
    vi.advanceTimersByTime(31_000);
    await expect(lookupTenant("bistro")).resolves.toEqual({ id: "t-1", deactivated: true });
  });

  it("fresh skips the cached answer and stores the new one", async () => {
    fetchMock.mockResolvedValue(rows([{ id: "t-1", deactivated_at: null }]));
    await lookupTenant("bistro");
    fetchMock.mockResolvedValue(rows([{ id: "t-1", deactivated_at: "2027-01-05T10:00:00+00:00" }]));
    await expect(lookupTenant("bistro", { fresh: true })).resolves.toEqual({
      id: "t-1",
      deactivated: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // the plain lookup now sees the fresh answer, without another request
    await expect(lookupTenant("bistro")).resolves.toEqual({ id: "t-1", deactivated: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
