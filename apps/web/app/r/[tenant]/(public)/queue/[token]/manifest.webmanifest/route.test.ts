import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ getQueueLive: vi.fn(), tenantHref: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/queue/public-loaders", () => ({ getQueueLive: m.getQueueLive }));
vi.mock("@/lib/routing/tenant-path.server", () => ({ tenantHref: m.tenantHref }));

import { GET } from "./route";

const TOKEN = "0123456789abcdef0123456789abcdef";
const ctx = (tenant: string, token: string) =>
  ({ params: Promise.resolve({ tenant, token }) }) as never;
const entry = (status: string) => ({
  live: { status, restaurant_name: "Bistro" },
  inputs: null,
  estimate: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  m.getQueueLive.mockResolvedValue(entry("waiting"));
  m.tenantHref.mockImplementation(async (slug: string, path: string) => `/r/${slug}${path}`);
});

describe("guest queue manifest route", () => {
  it("starts at the live page, no-store and noindex (spec 007 AC 27)", async () => {
    const res = await GET(new Request("http://x/"), ctx("bistro", TOKEN));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    const body = await res.json();
    expect(body.start_url).toBe(`/r/bistro/queue/${TOKEN}`);
    expect(body.display).toBe("standalone");
  });

  it("serves a called entry too", async () => {
    m.getQueueLive.mockResolvedValue(entry("called"));
    expect((await GET(new Request("http://x/"), ctx("bistro", TOKEN))).status).toBe(200);
  });

  it.each(["ended", "seated", "left", "no_show", "removed", "expired"])(
    "404s an entry that is %s",
    async (status) => {
      m.getQueueLive.mockResolvedValue(entry(status));
      const res = await GET(new Request("http://x/"), ctx("bistro", TOKEN));
      expect(res.status).toBe(404);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    },
  );

  it("404s an unknown token and a malformed one without a lookup", async () => {
    m.getQueueLive.mockResolvedValue(null);
    expect((await GET(new Request("http://x/"), ctx("bistro", TOKEN))).status).toBe(404);
    m.getQueueLive.mockClear();
    expect((await GET(new Request("http://x/"), ctx("bistro", "nope"))).status).toBe(404);
    expect(m.getQueueLive).not.toHaveBeenCalled();
  });
});
