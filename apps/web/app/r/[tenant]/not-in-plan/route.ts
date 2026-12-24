import { featureSchema, tenantSlugSchema } from "@repo/shared";
import { notInPlanHtml } from "@/lib/routing/not-in-plan-html";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// Internal target of proxy.ts for a locked plan feature (rewritten to, never linked). A route
// handler is the documented way to answer with a status from a rewrite (see access-denied).
// It reveals nothing private: the feature key comes from the proxy, and the page only names
// the lowest plan for it, which is public (plans are reference data).
async function respond(request: Request, { params }: RouteContext<"/r/[tenant]/not-in-plan">) {
  const slug = tenantSlugSchema.safeParse((await params).tenant);
  const feature = featureSchema.safeParse(new URL(request.url).searchParams.get("feature"));
  if (!slug.success || !feature.success) return new Response("Not found", { status: 404 });
  const html = notInPlanHtml({ feature: feature.data, home: await tenantHref(slug.data, "/") });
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
