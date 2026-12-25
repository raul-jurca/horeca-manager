import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NOT_FOUND_PATH } from "@/lib/domain/tenant-host";
import { routeRequest } from "./route-request";

const req = (url: string, host: string) => new NextRequest(url, { headers: { host } });
const rewriteTarget = (res: Response) => res.headers.get("x-middleware-rewrite");

afterEach(() => vi.unstubAllEnvs());

describe("routeRequest", () => {
  it("rewrites a tenant subdomain and keeps the query string", () => {
    const res = routeRequest(
      req("http://bistro.localhost:3000/menu?table=4&lang=ro", "bistro.localhost:3000"),
    );
    const target = new URL(rewriteTarget(res)!);
    expect(target.pathname).toBe("/r/bistro/menu");
    expect(target.search).toBe("?table=4&lang=ro");
  });

  it("passes the platform and the path form through", () => {
    expect(rewriteTarget(routeRequest(req("http://localhost:3000/", "localhost:3000")))).toBeNull();
    const res = routeRequest(req("http://localhost:3000/r/bistro/pos", "localhost:3000"));
    expect(rewriteTarget(res)).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("rewrites 404s to a non-routable path, keeping the 404 page renderable", () => {
    const res = routeRequest(req("http://localhost:3000/r/www", "localhost:3000"));
    expect(new URL(rewriteTarget(res)!).pathname).toBe(NOT_FOUND_PATH);
    const nested = routeRequest(
      req("http://bistro.localhost:3000/r/other", "bistro.localhost:3000"),
    );
    expect(new URL(rewriteTarget(nested)!).pathname).toBe(NOT_FOUND_PATH);
  });

  it("never rewrites /api on a tenant subdomain", () => {
    for (const path of ["/api/health", "/api"]) {
      const res = routeRequest(req(`http://bistro.localhost:3000${path}`, "bistro.localhost:3000"));
      expect(rewriteTarget(res)).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
    }
  });

  it("never rewrites /auth/confirm and /auth/reset, on the root host or a tenant subdomain", () => {
    for (const host of ["localhost:3000", "bistro.localhost:3000", "www.localhost:3000"]) {
      for (const path of [
        "/auth/confirm?token_hash=x&type=recovery&next=/auth/reset",
        "/auth/reset",
      ]) {
        const res = routeRequest(req(`http://${host}${path}`, host));
        expect(rewriteTarget(res)).toBeNull();
        expect(res.headers.get("x-middleware-next")).toBe("1");
      }
    }
  });

  it("does not widen the /auth exemption: other paths still follow the tenant rules", () => {
    for (const path of ["/auth/other", "/auth/reset/x", "/auth/../pos", "/authx/reset", "/auth"]) {
      const res = routeRequest(req(`http://bistro.localhost:3000${path}`, "bistro.localhost:3000"));
      expect(rewriteTarget(res), path).not.toBeNull();
    }
  });

  it("does not exempt lookalikes like /apiary", () => {
    const res = routeRequest(req("http://bistro.localhost:3000/apiary", "bistro.localhost:3000"));
    expect(new URL(rewriteTarget(res)!).pathname).toBe("/r/bistro/apiary");
  });

  it("uses ROOT_DOMAIN from the environment", () => {
    vi.stubEnv("ROOT_DOMAIN", "example.com");
    const res = routeRequest(req("https://bistro.example.com/pos", "bistro.example.com"));
    expect(new URL(rewriteTarget(res)!).pathname).toBe("/r/bistro/pos");
  });

  it("disables subdomain resolution in production when ROOT_DOMAIN is unset", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ROOT_DOMAIN", "");
    const sub = routeRequest(req("http://bistro.localhost:3000/menu", "bistro.localhost:3000"));
    expect(rewriteTarget(sub)).toBeNull();
    const path = routeRequest(req("http://anything.test/r/bistro/menu", "anything.test"));
    expect(rewriteTarget(path)).toBeNull();
    expect(path.headers.get("x-middleware-next")).toBe("1");
  });

  it("still falls back to localhost:3000 outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ROOT_DOMAIN", "");
    const res = routeRequest(req("http://bistro.localhost:3000/menu", "bistro.localhost:3000"));
    expect(new URL(rewriteTarget(res)!).pathname).toBe("/r/bistro/menu");
  });
});
