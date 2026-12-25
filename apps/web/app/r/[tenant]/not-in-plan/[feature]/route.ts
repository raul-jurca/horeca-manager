import { featureSchema, tenantSlugSchema } from "@repo/shared";
import { safeTenantPath, tenantRelativePath } from "@/lib/domain/return-path";
import { notInPlanResponse } from "@/lib/routing/not-in-plan-response";

// Internal target of proxy.ts for a locked plan feature (rewritten to, never linked): the feature
// key is the last path segment, because a handler reached through a rewrite sees the ORIGINAL
// request URL, so a rewritten `?feature=` never arrives. A route handler is the documented way to
// answer with a status from a rewrite (see access-denied). `request.url` IS the page the visitor
// asked for, which is where the demo switch form sends them back to.
async function respond(
  request: Request,
  { params }: RouteContext<"/r/[tenant]/not-in-plan/[feature]">,
) {
  const { tenant, feature: rawFeature } = await params;
  const slug = tenantSlugSchema.safeParse(tenant);
  const feature = featureSchema.safeParse(rawFeature);
  if (!slug.success || !feature.success) return new Response("Not found", { status: 404 });
  return notInPlanResponse({
    slug: slug.data,
    feature: feature.data,
    // Only a GET is something to come back to.
    returnTo:
      request.method === "GET"
        ? safeTenantPath(tenantRelativePath(new URL(request.url), slug.data))
        : null,
  });
}

export { respond as GET, respond as POST, respond as PUT, respond as PATCH, respond as DELETE };
