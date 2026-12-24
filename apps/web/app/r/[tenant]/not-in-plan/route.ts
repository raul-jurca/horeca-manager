import { featureSchema, tenantSlugSchema } from "@repo/shared";
import { PLAN_COPY } from "@/lib/copy/plans";
import { planLanding } from "@/lib/domain/plan-landing";
import { getMembership } from "@/lib/tenant/get-membership";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { notInPlanHtml } from "@/lib/routing/not-in-plan-html";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// A screen the signed-in member's plan includes, for the second link. Best effort: any failure
// (signed out, not a member, database down) just leaves the public-page link.
async function alternativeFor(slug: string) {
  try {
    const tenant = await getTenantBySlug(slug);
    const membership = await getMembership(tenant.id);
    const landing = membership ? planLanding(membership.features) : null;
    if (!landing) return null;
    return {
      href: await tenantHref(slug, landing.path),
      label: landing.label === "pos" ? PLAN_COPY.lockedOpenPos : PLAN_COPY.lockedOpenKds,
    };
  } catch {
    return null;
  }
}

// Internal target of proxy.ts for a locked plan feature (rewritten to, never linked). A route
// handler is the documented way to answer with a status from a rewrite (see access-denied).
// It reveals nothing private: the feature key comes from the proxy, and the page names only
// the lowest plan for it (public reference data) plus a link the caller's own plan includes.
async function respond(request: Request, { params }: RouteContext<"/r/[tenant]/not-in-plan">) {
  const slug = tenantSlugSchema.safeParse((await params).tenant);
  const feature = featureSchema.safeParse(new URL(request.url).searchParams.get("feature"));
  if (!slug.success || !feature.success) return new Response("Not found", { status: 404 });
  const html = notInPlanHtml({
    feature: feature.data,
    home: await tenantHref(slug.data, "/"),
    alternative: await alternativeFor(slug.data),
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
