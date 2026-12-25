import { adminRedirectPath, isAdminSubdomainHost } from "@/lib/domain/admin-area";
import { rootDomain } from "@/lib/routing/route-request";
import { requestOrigin } from "@/lib/routing/gate-tenant";

// Internal target of proxy.ts for `admin.<root>`: 308 to `<root>/admin[/path]`. It is a route handler
// and not a proxy redirect because Next rewrites a proxy `Location` into a relative one when its host
// equals the server's listen host, which would send the browser back to `admin.<root>`. A rewritten
// route handler sees the ORIGINAL url and Host header. Reached on any other host it is a 404.
function respond(request: Request) {
  if (!isAdminSubdomainHost(request.headers.get("host"), rootDomain())) {
    return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  }
  const origin = new URL(requestOrigin(request));
  // `admin.localhost:3160` -> `localhost:3160`
  origin.host = origin.host.replace(/^admin\./i, "");
  const incoming = new URL(request.url);
  const target = new URL(adminRedirectPath(incoming.pathname), origin);
  target.search = incoming.search;
  return new Response(null, {
    status: 308,
    headers: { location: target.toString(), "cache-control": "no-store" },
  });
}

export { respond as GET, respond as POST, respond as PUT, respond as PATCH, respond as DELETE };
