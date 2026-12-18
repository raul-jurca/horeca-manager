import { tenantSlugSchema } from "@repo/shared";
import { accessDeniedHtml } from "@/lib/routing/access-denied-html";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// Internal target of proxy.ts for 403s (rewritten to, never linked). A route
// handler is the documented way to answer with a status from a rewrite; a page
// would keep the 200 of the already-sent static shell.
async function respond(_request: Request, { params }: RouteContext<"/r/[tenant]/access-denied">) {
  const parsed = tenantSlugSchema.safeParse((await params).tenant);
  if (!parsed.success) return new Response("Not found", { status: 404 });
  const slug = parsed.data;
  const html = accessDeniedHtml({
    home: await tenantHref(slug, "/"),
    login: await tenantHref(slug, "/login"),
  });
  return new Response(html, {
    status: 403,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}

export { respond as GET, respond as POST, respond as PUT, respond as PATCH, respond as DELETE };
