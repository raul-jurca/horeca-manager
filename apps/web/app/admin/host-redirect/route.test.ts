import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

const PORT = "3119";
const call = (path: string, host: string, fn: typeof GET = GET) =>
  fn(new Request(`http://localhost:${PORT}${path}`, { headers: { host } }));

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("ROOT_DOMAIN", `localhost:${PORT}`);
});

describe("admin.<root> redirect handler", () => {
  it.each([
    ["/", "/admin"],
    ["/admin", "/admin"],
    ["/login?a=1", "/admin/login?a=1"],
    ["/a/../../b", "/admin/b"],
    ["//evil.com", "/admin/evil.com"],
    ["/%2f%2fevil.com", "/admin/evil.com"],
  ])("308 %s -> root %s, on the visitor's own host and port", async (path, to) => {
    const res = await call(path, `admin.localhost:${PORT}`);
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe(`http://localhost:${PORT}${to}`);
    expect((await call(path, `admin.localhost:${PORT}`, POST)).status).toBe(308);
  });

  it("keeps https from the proxy header", async () => {
    vi.stubEnv("ROOT_DOMAIN", "example.com");
    const res = await GET(
      new Request("http://localhost:3000/", {
        headers: { host: "admin.example.com", "x-forwarded-proto": "https" },
      }),
    );
    expect(res.headers.get("location")).toBe("https://example.com/admin");
  });

  it("is a 404 on any other host (direct request)", async () => {
    for (const host of [`localhost:${PORT}`, `bistro.localhost:${PORT}`, "admin.evil.com"]) {
      expect((await call("/", host)).status).toBe(404);
    }
  });
});
