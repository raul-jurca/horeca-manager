import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { RESERVED_SUBDOMAINS } from "@repo/shared";
import { decideRoute, isValidTenantSlug, resolveTenantRoute } from "./tenant-host";

const dev = "localhost:3000";
const prod = "example.com";
const r = (host: string | null | undefined, pathname = "/", rootDomain = dev) =>
  resolveTenantRoute({ host, pathname, rootDomain });
const tenant = (slug: string, source: "subdomain" | "path" = "subdomain") => ({
  kind: "tenant",
  slug,
  source,
});

describe("resolveTenantRoute: subdomains", () => {
  it("resolves *.localhost with a port", () => {
    expect(r("bistro.localhost:3000")).toEqual(tenant("bistro"));
    expect(r("bistro.localhost:3111")).toEqual(tenant("bistro"));
  });
  it("resolves a subdomain of a real root domain, with and without port", () => {
    expect(r("bistro.example.com", "/", prod)).toEqual(tenant("bistro"));
    expect(r("bistro.example.com:443", "/", prod)).toEqual(tenant("bistro"));
  });
  it("is case-insensitive for hosts and the root domain", () => {
    expect(r("BiStro.Example.COM", "/", "Example.com")).toEqual(tenant("bistro"));
  });
  it("ignores a trailing dot", () => {
    expect(r("bistro.example.com.", "/", prod)).toEqual(tenant("bistro"));
  });
  it("accepts digits and inner hyphens", () => {
    expect(r("la-casa-2.localhost:3000")).toEqual(tenant("la-casa-2"));
  });
});

describe("resolveTenantRoute: platform", () => {
  it("treats bare localhost and the apex as platform", () => {
    expect(r("localhost:3000")).toEqual({ kind: "platform" });
    expect(r("localhost")).toEqual({ kind: "platform" });
    expect(r("example.com", "/", prod)).toEqual({ kind: "platform" });
    expect(r("example.com:443", "/", prod)).toEqual({ kind: "platform" });
  });
  it("treats missing or empty host as platform", () => {
    expect(r(undefined)).toEqual({ kind: "platform" });
    expect(r(null)).toEqual({ kind: "platform" });
    expect(r("")).toEqual({ kind: "platform" });
  });
  it("treats nested subdomains as not a tenant", () => {
    expect(r("a.b.example.com", "/", prod)).toEqual({ kind: "platform" });
    expect(r("a.bistro.localhost:3000")).toEqual({ kind: "platform" });
  });
  it("treats hosts outside the root domain as platform", () => {
    expect(r("bistro.other.com", "/", prod)).toEqual({ kind: "platform" });
    expect(r("bistro.localhost", "/", prod)).toEqual({ kind: "platform" });
    expect(r("evilexample.com", "/", prod)).toEqual({ kind: "platform" });
    expect(r("bistroexample.com", "/", prod)).toEqual({ kind: "platform" });
    expect(r("127.0.0.1:3000")).toEqual({ kind: "platform" });
    expect(r("[::1]:3000")).toEqual({ kind: "platform" });
  });
  it("treats invalid labels as not a tenant", () => {
    expect(r("a.localhost:3000")).toEqual({ kind: "platform" });
    expect(r("-bistro.localhost:3000")).toEqual({ kind: "platform" });
    expect(r("bistro-.localhost:3000")).toEqual({ kind: "platform" });
    expect(r("bis_tro.localhost:3000")).toEqual({ kind: "platform" });
    expect(r(`${"a".repeat(64)}.localhost:3000`)).toEqual({ kind: "platform" });
  });
});

describe("resolveTenantRoute: reserved", () => {
  it.each(["www", "dashboard", "api", "admin", "app"])("flags %s as reserved", (name) => {
    expect(r(`${name}.localhost:3000`)).toEqual({ kind: "reserved", subdomain: name });
    expect(r(`${name.toUpperCase()}.example.com`, "/", prod)).toEqual({
      kind: "reserved",
      subdomain: name,
    });
  });
});

describe("resolveTenantRoute: path form", () => {
  it("resolves /r/<slug> with and without subpaths", () => {
    expect(r("localhost:3000", "/r/bistro")).toEqual(tenant("bistro", "path"));
    expect(r("localhost:3000", "/r/bistro/")).toEqual(tenant("bistro", "path"));
    expect(r("localhost:3000", "/r/bistro/pos/tables")).toEqual(tenant("bistro", "path"));
  });
  it("works when host is missing", () => {
    expect(r(undefined, "/r/bistro")).toEqual(tenant("bistro", "path"));
  });
  it("flags a reserved slug in the path", () => {
    expect(r("localhost:3000", "/r/www")).toEqual({ kind: "reserved", subdomain: "www" });
    expect(r("localhost:3000", "/r/api/x")).toEqual({ kind: "reserved", subdomain: "api" });
  });
  it("rejects invalid or uppercase slugs in the path", () => {
    expect(r("localhost:3000", "/r/a")).toEqual({ kind: "platform" });
    expect(r("localhost:3000", "/r/Bistro")).toEqual({ kind: "platform" });
    expect(r("localhost:3000", "/r/-bad")).toEqual({ kind: "platform" });
    expect(r("localhost:3000", "/r/bad_slug")).toEqual({ kind: "platform" });
    expect(r("localhost:3000", "/r/")).toEqual({ kind: "platform" });
    expect(r("localhost:3000", "/r")).toEqual({ kind: "platform" });
  });
  it("does not match lookalike prefixes", () => {
    expect(r("localhost:3000", "/rx/bistro")).toEqual({ kind: "platform" });
    expect(r("localhost:3000", "/pos/r/bistro")).toEqual({ kind: "platform" });
  });
  it("lets the subdomain win over the path", () => {
    expect(r("bistro.localhost:3000", "/r/other")).toEqual(tenant("bistro"));
  });
});

describe("isValidTenantSlug", () => {
  it("enforces 2-63 chars of [a-z0-9-]", () => {
    expect(isValidTenantSlug("ab")).toBe(true);
    expect(isValidTenantSlug("a".repeat(63))).toBe(true);
    expect(isValidTenantSlug("a".repeat(64))).toBe(false);
    expect(isValidTenantSlug("a")).toBe(false);
    expect(isValidTenantSlug("")).toBe(false);
    expect(isValidTenantSlug("Ab")).toBe(false);
    expect(isValidTenantSlug("a.b")).toBe(false);
    expect(isValidTenantSlug("a b")).toBe(false);
  });
  it("uses tenantSlugSchema: no IDNA prefix, no reserved names", () => {
    expect(isValidTenantSlug("xn--abc")).toBe(false);
    expect(isValidTenantSlug("ab--cd")).toBe(false);
    expect(isValidTenantSlug("a-b--c")).toBe(true);
    expect(isValidTenantSlug("www")).toBe(false);
  });
  it("does not resolve xn--abc or ab--cd as tenants", () => {
    expect(r("xn--abc.localhost:3000", "/")).toEqual({ kind: "platform" });
    expect(r("localhost:3000", "/r/xn--abc")).toEqual({ kind: "platform" });
    expect(r("localhost:3000", "/r/ab--cd/pos")).toEqual({ kind: "platform" });
    expect(decideRoute({ host: "localhost:3000", pathname: "/r/ab--cd", rootDomain: dev })).toEqual(
      { action: "notFound" },
    );
  });
});

describe("decideRoute", () => {
  const d = (host: string | null, pathname: string, rootDomain = dev) =>
    decideRoute({ host, pathname, rootDomain });

  it("rewrites subdomain requests under /r/<slug>", () => {
    expect(d("bistro.localhost:3000", "/pos")).toEqual({
      action: "rewrite",
      pathname: "/r/bistro/pos",
    });
    expect(d("bistro.localhost:3000", "/")).toEqual({ action: "rewrite", pathname: "/r/bistro" });
    expect(d("bistro.example.com", "/menu/x", prod)).toEqual({
      action: "rewrite",
      pathname: "/r/bistro/menu/x",
    });
  });
  it("does not double-prefix: /r/ on a subdomain is a 404", () => {
    expect(d("bistro.localhost:3000", "/r/bistro")).toEqual({ action: "notFound" });
    expect(d("bistro.localhost:3000", "/r/other/pos")).toEqual({ action: "notFound" });
    expect(d("bistro.localhost:3000", "/r")).toEqual({ action: "notFound" });
  });
  it("only blocks the /r segment, not lookalikes", () => {
    expect(d("bistro.localhost:3000", "/reservations")).toEqual({
      action: "rewrite",
      pathname: "/r/bistro/reservations",
    });
  });
  it("404s reserved or invalid slugs in the path form", () => {
    expect(d("localhost:3000", "/r/www")).toEqual({ action: "notFound" });
    expect(d("localhost:3000", "/r/Bistro")).toEqual({ action: "notFound" });
    expect(d("localhost:3000", "/r/a_b/x")).toEqual({ action: "notFound" });
    expect(d("api.localhost:3000", "/r/www")).toEqual({ action: "notFound" });
    expect(d("api.localhost", "/r/www", dev)).toEqual({ action: "notFound" });
  });
  it("resolves the path form independent of a non-tenant host", () => {
    expect(d("www.example.com", "/r/bistro", prod)).toEqual({ action: "next" });
    expect(d("www.localhost:3000", "/r/bistro")).toEqual({ action: "next" });
    expect(d("a.b.example.com", "/r/bistro", prod)).toEqual({ action: "next" });
    expect(d("bis_tro.example.com", "/r/bistro", prod)).toEqual({ action: "next" });
    expect(d("foreign.com", "/r/bistro", prod)).toEqual({ action: "next" });
    expect(d("a.b.example.com", "/r/www", prod)).toEqual({ action: "notFound" });
    expect(d("www.example.com", "/r/Bad_Slug", prod)).toEqual({ action: "notFound" });
  });
  it("404s a doubled-slash /r prefix on a tenant subdomain", () => {
    expect(d("bistro.localhost:3000", "//r/other")).toEqual({ action: "notFound" });
    expect(d("bistro.localhost:3000", "///r")).toEqual({ action: "notFound" });
  });
  it("does not let encoded /r bypass the guard on a subdomain", () => {
    expect(d("bistro.localhost:3000", "/%72/x")).toEqual({ action: "notFound" });
    expect(d("bistro.localhost:3000", "/r%2Fx")).toEqual({ action: "notFound" });
    expect(d("bistro.localhost:3000", "/%ZZ")).toEqual({
      action: "rewrite",
      pathname: "/r/bistro/%ZZ",
    });
  });
  it("applies the same canonicalisation on non-tenant hosts", () => {
    expect(d("localhost:3000", "//r/www")).toEqual({ action: "notFound" });
    expect(d("localhost:3000", "/%72/www")).toEqual({ action: "notFound" });
    expect(d("www.localhost:3000", "/r%2Fapi")).toEqual({ action: "notFound" });
  });
  it("resolves dot segments before the /r guard", () => {
    expect(d("bistro.localhost:3000", "/x/%2e%2e/r/other")).toEqual({ action: "notFound" });
    expect(d("bistro.localhost:3000", "/x/../r/other")).toEqual({ action: "notFound" });
  });
  it("404s static-looking paths under /r on a subdomain, passes other static files", () => {
    expect(d("bistro.localhost:3000", "/r/other/icon.png")).toEqual({ action: "notFound" });
    expect(d("bistro.localhost:3000", "/logo.png")).toEqual({ action: "next" });
    // the service worker's offline page is one static file on every host (spec 007 AC 29)
    expect(d("bistro.localhost:3000", "/offline.html")).toEqual({ action: "next" });
    // the manifests are routes: a restaurant's own, and a queue place's
    expect(d("bistro.localhost:3000", "/manifest.webmanifest")).toEqual({
      action: "rewrite",
      pathname: "/r/bistro/manifest.webmanifest",
    });
    expect(d("bistro.localhost:3000", "/queue/abc/manifest.webmanifest")).toEqual({
      action: "rewrite",
      pathname: "/r/bistro/queue/abc/manifest.webmanifest",
    });
  });
  it("does not decode path-form slugs: encoded slug is invalid -> 404", () => {
    expect(d("localhost:3000", "/r/%62istro")).toEqual({ action: "notFound" });
  });
  it("passes through apex, reserved, nested, unknown hosts and path form", () => {
    expect(d("localhost:3000", "/")).toEqual({ action: "next" });
    expect(d("www.localhost:3000", "/")).toEqual({ action: "next" });
    expect(d("a.b.example.com", "/x", prod)).toEqual({ action: "next" });
    expect(d(null, "/x")).toEqual({ action: "next" });
    expect(d("localhost:3000", "/r/bistro/pos")).toEqual({ action: "next" });
  });
});

describe("reserved hosts and the SQL reserved-slug list (spec 009 amendment 2, M2)", () => {
  // The SQL list is the one place admin_create_tenant reads. Read it from the migration, not from a
  // shared constant, so the two lists cannot drift together unnoticed.
  const migration = readFileSync(
    fileURLToPath(
      new URL(
        "../../../../supabase/migrations/20261230000000_admin_onboarding.sql",
        import.meta.url,
      ),
    ),
    "utf8",
  );
  const body = /create function private\.is_reserved_slug[\s\S]*?\$\$;/.exec(migration)?.[0] ?? "";
  const sqlList = [...(/p_slug in \(([^)]*)\)/.exec(body)?.[1] ?? "").matchAll(/'([^']+)'/g)].map(
    (x) => x[1],
  );

  it("finds the list in the migration", () => {
    expect(sqlList.length).toBeGreaterThan(0);
  });

  it("every host the proxy treats as reserved is refused as a slug (subset, not equality)", () => {
    for (const host of RESERVED_SUBDOMAINS) expect(sqlList).toContain(host);
  });

  it("demo and the e2e- prefix are refused as slugs but still resolve as hosts", () => {
    expect(sqlList).toContain("demo");
    expect(body).toContain("'e2e-%'");
    expect(RESERVED_SUBDOMAINS as readonly string[]).not.toContain("demo");
    expect(r("demo.localhost:3000")).toMatchObject({ kind: "tenant", slug: "demo" });
    expect(r("e2e-format.localhost:3000")).toMatchObject({ kind: "tenant", slug: "e2e-format" });
  });
});
