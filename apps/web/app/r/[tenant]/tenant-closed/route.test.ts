import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ getTenantBySlug: vi.fn(), isTenantDeactivated: vi.fn() }));
vi.mock("@/lib/tenant/get-tenant-status", () => ({ isTenantDeactivated: m.isTenantDeactivated }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/tenant/get-tenant", () => ({ getTenantBySlug: m.getTenantBySlug }));

import { GET } from "./route";

const ctx = (tenant: string) => ({ params: Promise.resolve({ tenant }) }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  m.isTenantDeactivated.mockResolvedValue(true);
  m.getTenantBySlug.mockResolvedValue({ slug: "bistro", name: "Bistro <b>&" });
});

describe("tenant-closed route handler", () => {
  it("answers 503 with Retry-After, no-store and noindex (spec 009 amendment 3, AC 10)", async () => {
    const res = await GET(new Request("http://x/"), ctx("bistro"));
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("86400");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    const html = await res.text();
    expect(html).toContain("is temporarily closed. Online menu, booking and queue are paused.");
    expect(html).not.toContain("<b>");
  });

  it("404s an invalid slug without a lookup", async () => {
    const res = await GET(new Request("http://x/"), ctx("Bad_Slug"));
    expect(res.status).toBe(404);
    expect(m.getTenantBySlug).not.toHaveBeenCalled();
  });

  it("404s an active restaurant, so a shared link cannot call it closed", async () => {
    m.isTenantDeactivated.mockResolvedValue(false);
    const res = await GET(new Request("http://x/"), ctx("bistro"));
    expect(res.status).toBe(404);
  });
});
