import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ maybeSingle: vi.fn(), eq: vi.fn(), select: vi.fn(), from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/public", () => ({ createPublicClient: () => ({ from: m.from }) }));

import { isTenantDeactivated } from "./get-tenant-status";

beforeEach(() => {
  vi.clearAllMocks();
  m.from.mockReturnValue({ select: m.select });
  m.select.mockReturnValue({ eq: m.eq });
  m.eq.mockReturnValue({ maybeSingle: m.maybeSingle });
});

describe("isTenantDeactivated", () => {
  it("is true when deactivated_at is set, and reads only that column by slug", async () => {
    m.maybeSingle.mockResolvedValue({
      data: { deactivated_at: "2027-01-05T10:00:00+00:00" },
      error: null,
    });
    await expect(isTenantDeactivated("bistro")).resolves.toBe(true);
    expect(m.from).toHaveBeenCalledWith("tenants");
    expect(m.select).toHaveBeenCalledWith("deactivated_at");
    expect(m.eq).toHaveBeenCalledWith("slug", "bistro");
  });

  it("is false for an active tenant and for an unknown one", async () => {
    m.maybeSingle.mockResolvedValue({ data: { deactivated_at: null }, error: null });
    await expect(isTenantDeactivated("bistro")).resolves.toBe(false);
    m.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(isTenantDeactivated("nope")).resolves.toBe(false);
  });

  it("is false for an invalid slug without a query", async () => {
    await expect(isTenantDeactivated("Bad_Slug")).resolves.toBe(false);
    expect(m.from).not.toHaveBeenCalled();
  });

  it("throws on a database error, never taking it for active", async () => {
    m.maybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(isTenantDeactivated("bistro")).rejects.toThrow("boom");
  });
});
