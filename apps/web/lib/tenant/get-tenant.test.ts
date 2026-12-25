import { beforeEach, describe, expect, it, vi } from "vitest";

const { maybeSingle, limit, from, notFound, cacheTag, isArchived } = vi.hoisted(() => {
  const maybeSingle = vi.fn();
  const limit = vi.fn();
  const isArchived = vi.fn(() => ({ limit }));
  const from = vi.fn((table: string) =>
    table === "tenants"
      ? { select: () => ({ eq: () => ({ maybeSingle }) }) }
      : { select: () => ({ eq: () => ({ eq: () => ({ is: isArchived }) }) }) },
  );
  const notFound = vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  });
  return { maybeSingle, limit, from, notFound, cacheTag: vi.fn(), isArchived };
});

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("next/cache", () => ({ cacheTag, cacheLife: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ from }) }));

import { getTenantBySlug } from "./get-tenant";

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "bistro",
  name: "Bistro",
  timezone: "Europe/Bucharest",
  is_demo: false,
};
const formatCols = {
  currency: "RON",
  currency_symbol: "lei",
  symbol_position: "suffix",
  symbol_space: true,
  decimal_separator: ",",
  thousands_separator: ".",
};

beforeEach(() => {
  vi.clearAllMocks();
  limit.mockResolvedValue({ data: [{ id: "item" }], error: null });
});

describe("getTenantBySlug", () => {
  it("returns the parsed tenant and selects explicit columns", async () => {
    maybeSingle.mockResolvedValue({ data: { ...row, ...formatCols }, error: null });
    await expect(getTenantBySlug("bistro")).resolves.toEqual({
      ...row,
      format: formatCols,
      has_menu: true,
    });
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
    maybeSingle.mockResolvedValue({
      data: { ...row, ...formatCols, timezone: "Mars/Base" },
      error: null,
    });
    await expect(getTenantBySlug("bistro")).rejects.toThrow();
    expect(notFound).not.toHaveBeenCalled();
  });

  it("surfaces an invalid money format as an error", async () => {
    maybeSingle.mockResolvedValue({
      data: { ...row, ...formatCols, thousands_separator: "," },
      error: null,
    });
    await expect(getTenantBySlug("bistro")).rejects.toThrow();
  });

  it("surfaces a database error", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(getTenantBySlug("bistro")).rejects.toThrow("boom");
    expect(notFound).not.toHaveBeenCalled();
  });

  it("has_menu is false without an available item, true with one", async () => {
    maybeSingle.mockResolvedValue({ data: { ...row, ...formatCols }, error: null });
    limit.mockResolvedValue({ data: [], error: null });
    await expect(getTenantBySlug("bistro")).resolves.toMatchObject({ has_menu: false });
    expect(from).toHaveBeenCalledWith("menu_items");
  });

  it("has_menu ignores archived items (spec 006 AC 11)", async () => {
    maybeSingle.mockResolvedValue({ data: { ...row, ...formatCols }, error: null });
    limit.mockResolvedValue({ data: [], error: null });
    await getTenantBySlug("bistro");
    expect(isArchived).toHaveBeenCalledWith("archived_at", null);
  });

  it("tags the entry with the tenant's menu tag, so a menu edit refreshes has_menu", async () => {
    maybeSingle.mockResolvedValue({ data: { ...row, ...formatCols }, error: null });
    await getTenantBySlug("bistro");
    expect(cacheTag).toHaveBeenCalledWith("tenant:bistro");
    expect(cacheTag).toHaveBeenCalledWith(`tenant:${row.id}:menu`);
  });

  it("surfaces a menu query error instead of guessing has_menu", async () => {
    maybeSingle.mockResolvedValue({ data: { ...row, ...formatCols }, error: null });
    limit.mockResolvedValue({ data: null, error: { message: "menu down" } });
    await expect(getTenantBySlug("bistro")).rejects.toThrow("menu down");
  });
});
