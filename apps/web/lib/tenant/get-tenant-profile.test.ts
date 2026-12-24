import { beforeEach, describe, expect, it, vi } from "vitest";

const { maybeSingle, eq, select, from, notFound, cacheTag } = vi.hoisted(() => {
  const maybeSingle = vi.fn();
  const eq = vi.fn<(...args: unknown[]) => unknown>(() => ({ maybeSingle }));
  const select = vi.fn<(...args: unknown[]) => unknown>(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  const notFound = vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  });
  return { maybeSingle, eq, select, from, notFound, cacheTag: vi.fn() };
});

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("next/cache", () => ({ cacheTag, cacheLife: vi.fn() }));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ from }) }));

import { getTenantProfile } from "./get-tenant-profile";

const ID = "11111111-1111-4111-8111-111111111111";
const row = {
  id: ID,
  slug: "bistro",
  name: "Bistro",
  timezone: "Europe/Bucharest",
  description: "Cozy place",
  address: "Str. Lipscani 1",
  phone: "+40 721 000 000",
  og_image_url: null,
};

beforeEach(() => vi.clearAllMocks());

describe("getTenantProfile", () => {
  it("loads by slug, selects explicit columns and tags the slug", async () => {
    maybeSingle.mockResolvedValue({ data: row, error: null });
    await expect(getTenantProfile({ slug: "bistro" })).resolves.toEqual(row);
    expect(from).toHaveBeenCalledWith("tenants");
    expect(select.mock.calls[0]![0]).toBe(
      "id,slug,name,timezone,description,address,phone,og_image_url",
    );
    expect(eq).toHaveBeenCalledWith("slug", "bistro");
    expect(cacheTag).toHaveBeenCalledWith("tenant:bistro");
  });

  it("loads by id and tags the slug once it is known", async () => {
    maybeSingle.mockResolvedValue({ data: row, error: null });
    await expect(getTenantProfile({ id: ID })).resolves.toEqual(row);
    expect(eq).toHaveBeenCalledWith("id", ID);
    expect(cacheTag).toHaveBeenCalledWith("tenant:bistro");
  });

  it("calls notFound when no tenant matches", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(getTenantProfile({ slug: "nope" })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it.each([{ slug: "www" }, { slug: "Bistro" }, { slug: "" }, { id: "not-a-uuid" }])(
    "calls notFound without querying for invalid reference %j",
    async (ref) => {
      await expect(getTenantProfile(ref)).rejects.toThrow("NEXT_NOT_FOUND");
      expect(from).not.toHaveBeenCalled();
    },
  );

  it("surfaces a Zod failure as an error, not a 404", async () => {
    maybeSingle.mockResolvedValue({ data: { ...row, phone: "abc" }, error: null });
    await expect(getTenantProfile({ slug: "bistro" })).rejects.toThrow();
    expect(notFound).not.toHaveBeenCalled();
  });

  it("surfaces a database error", async () => {
    maybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(getTenantProfile({ slug: "bistro" })).rejects.toThrow("boom");
    expect(notFound).not.toHaveBeenCalled();
  });
});
