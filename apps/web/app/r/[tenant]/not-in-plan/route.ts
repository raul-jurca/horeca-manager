import { demoPlanFormSchema, featureSchema, tenantSlugSchema } from "@repo/shared";
import { PLAN_COPY } from "@/lib/copy/plans";
import { isDemoTenant } from "@/lib/auth/demo";
import { applyDemoPlan } from "@/lib/demo/apply-demo-plan";
import { isSameOrigin, safeTenantPath } from "@/lib/domain/return-path";
import { notInPlanResponse } from "@/lib/routing/not-in-plan-response";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { getMembership } from "@/lib/tenant/get-membership";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { "cache-control": "no-store" } });

/** Direct form of the locked page, `?feature=<key>` (handy for tests; the proxy uses `[feature]`). Same public 403 page. */
export async function GET(request: Request, { params }: RouteContext<"/r/[tenant]/not-in-plan">) {
  const slug = tenantSlugSchema.safeParse((await params).tenant);
  const feature = featureSchema.safeParse(new URL(request.url).searchParams.get("feature"));
  if (!slug.success || !feature.success) return text("Not found", 404);
  return notInPlanResponse({ slug: slug.data, feature: feature.data, returnTo: null });
}

/**
 * "Switch the demo plan" from the locked page: a plain HTML form POST, no JS. Any signed-in member
 * of the demo tenant may switch (spec 013 AC 15); then 303 back to where they were.
 *
 * Unlike a Server Action, a route handler has no built-in CSRF protection, so the Origin header
 * must name this host (SameSite on the auth cookie stays as it is). The tenant comes from the
 * route, never the form; membership and `is_demo` are checked here, and the database checks
 * them again inside `set_demo_plan`.
 */
export async function POST(request: Request, { params }: RouteContext<"/r/[tenant]/not-in-plan">) {
  // Host is the host the client used (Vercel and `next dev` both pass it through).
  if (!isSameOrigin(request.headers.get("origin"), request.headers.get("host"))) {
    return text("Forbidden", 403);
  }
  const slug = tenantSlugSchema.safeParse((await params).tenant);
  if (!slug.success) return text("Not found", 404);

  let fields: Record<string, unknown>;
  try {
    const form = await request.formData();
    fields = {
      plan_code: form.get("plan_code"),
      feature: form.get("feature"),
      return_to: form.get("return_to") ?? undefined,
    };
  } catch {
    return text("Invalid input", 400);
  }
  const input = demoPlanFormSchema.safeParse(fields);
  if (!input.success) return text("Invalid input", 400);

  const tenant = await getTenantBySlug(slug.data); // notFound() (404) when unknown
  let membership;
  try {
    membership = await getMembership(tenant.id);
  } catch {
    return text("Service temporarily unavailable", 503);
  }
  if (!membership || !isDemoTenant(tenant)) return text("Forbidden", 403);

  // Validated once for the redirect and again for the re-render, never echoed unchecked.
  const returnTo = safeTenantPath(input.data.return_to);
  let result: Awaited<ReturnType<typeof applyDemoPlan>>;
  try {
    result = await applyDemoPlan({
      tenant,
      planCode: input.data.plan_code,
      invalidation: "route-handler",
    });
  } catch (e) {
    console.error("switch demo plan failed", e instanceof Error ? e.message : e);
    return notInPlanResponse({
      slug: slug.data,
      feature: input.data.feature,
      returnTo,
      message: PLAN_COPY.switchFailed,
      status: 500,
    });
  }
  if (!result.ok) {
    const code = result.error.code;
    return notInPlanResponse({
      slug: slug.data,
      feature: input.data.feature,
      returnTo,
      message: result.error.message,
      status: code === "demo_plan_rate_limited" ? 429 : code === "forbidden" ? 403 : 500,
    });
  }

  // 303 turns the POST into a GET. Relative Location: same origin by construction (the path is
  // tenant-relative and `tenantHref` adds the host form's prefix); unsafe return paths go to the
  // public page.
  return new Response(null, {
    status: 303,
    headers: {
      location: await tenantHref(slug.data, returnTo ?? "/"),
      "cache-control": "no-store",
    },
  });
}
