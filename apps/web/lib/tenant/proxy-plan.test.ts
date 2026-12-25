import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { missingTenantFeature, tenantFeatures } from "./proxy-plan";

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const json = (body: unknown, ok = true, status = 200) => ({ ok, status, json: async () => body });

describe("tenantFeatures", () => {
  it("reads the plan's features with the anon key and no cache", async () => {
    fetchMock.mockResolvedValue(
      json([{ plans: { plan_features: [{ feature: "pos" }, { feature: "reservations" }] } }]),
    );
    expect(await tenantFeatures("t1")).toEqual(["pos", "reservations"]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain("id=eq.t1");
    expect(init).toMatchObject({ cache: "no-store", headers: { apikey: "anon" } });
  });
  it("is empty for an unknown tenant", async () => {
    fetchMock.mockResolvedValue(json([]));
    expect(await tenantFeatures("t1")).toEqual([]);
  });
  it("throws when the lookup fails, so the gate answers 503", async () => {
    fetchMock.mockResolvedValue(json(null, false, 500));
    await expect(tenantFeatures("t1")).rejects.toThrow();
  });
});

describe("missingTenantFeature", () => {
  it("returns the first missing feature or null", async () => {
    fetchMock.mockResolvedValue(json([{ plans: { plan_features: [{ feature: "pos" }] } }]));
    expect(await missingTenantFeature("t1", ["reservations"])).toBe("reservations");
    expect(await missingTenantFeature("t1", ["pos"])).toBeNull();
  });
});
