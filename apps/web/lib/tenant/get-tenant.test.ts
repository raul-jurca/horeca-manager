import { beforeEach, describe, expect, it, vi } from "vitest";

const { maybeSingle, from, notFound } = vi.hoisted(() => {
  const maybeSingle = vi.fn();
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  const notFound = vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  });
  return { maybeSingle, from, notFound };
});

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("next/cache", () => ({ cacheTag: vi.fn(), cacheLife: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ from }) }));

import { getTenantBySlug } from "./get-tenant";

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  name: "Bistro",
  timezone: "Europe/Bucharest",
  is_demo: false,
};

beforeEach(() => vi.clearAllMocks());

describe("getTenantBySlug", () => {
  it("returns the parsed tenant and selects explicit columns", async () => {
    maybeSingle.mockResolvedValue({ data: row, error: null });
    await expect(getTenantBySlug("bistro")).resolves.toEqual(row);
    expect(from).toHaveBeenCalledWith("tenants");
  });

  it("calls notFound when no tenant matches", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(getTenantBySlug("nope")).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalled();
  });

  it.each(["xn--abc", "ab--cd", "www", "Bistro", "a", "a/b", ""])(
    "calls notFound without querying for invalid slug %j",
    async (slug) => {
      await expect(getTenantBySlug(slug)).rejects.toThrow("NEXT_NOT_FOUND");
      expect(from).not.toHaveBeenCalled();
    },
  );

  it("surfaces a Zod failure as an error, not a 404", async () => {
    maybeSingle.mockResolvedValue({ data: { ...row, timezone: "Mars/Base" }, error: null });
    await expect(getTenantBySlug("bistro")).rejects.toThrow();
    expect(notFound).not.toHaveBeenCalled();
  });

  it("surfaces a database error", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(getTenantBySlug("bistro")).rejects.toThrow("boom");
    expect(notFound).not.toHaveBeenCalled();
  });
});
