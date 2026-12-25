import "server-only";
import type { Feature } from "@repo/shared";
import { PLAN_COPY } from "@/lib/copy/plans";
import { isDemoTenant } from "@/lib/auth/demo";
import { planLanding } from "@/lib/domain/plan-landing";
import { getMembership } from "@/lib/tenant/get-membership";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { notInPlanHtml } from "./not-in-plan-html";
import { tenantHref } from "./tenant-path.server";

/**
 * The 403 "Not in your plan" document, for the GET/other-method rewrite target and for the switch
 * form's re-render. It reveals nothing private: the feature key comes from the proxy (or the
 * validated form), and the page names only the lowest plan for it (public reference data), plus
 * links and, for a signed-in member of the DEMO tenant only, the "Switch the demo plan" form.
 *
 * The membership lookup is best effort: any failure (signed out, not a member, database down) just
 * leaves the public-page link and no form. The server re-checks everything on the POST.
 */
export async function notInPlanResponse(opts: {
  slug: string;
  feature: Feature;
  /** Tenant-relative path to return to after a switch (already validated), or null. */
  returnTo: string | null;
  /** Shown above the buttons (an error from the last switch attempt). */
  message?: string | null;
  status?: number;
}): Promise<Response> {
  const { slug, feature, returnTo, message = null, status = 403 } = opts;
  let alternative: { href: string; label: string } | null = null;
  let demoSwitch: Parameters<typeof notInPlanHtml>[0]["demoSwitch"] = null;
  try {
    const tenant = await getTenantBySlug(slug);
    const membership = await getMembership(tenant.id);
    if (membership) {
      const landing = planLanding(membership.features);
      if (landing) {
        alternative = {
          href: await tenantHref(slug, landing.path),
          label: landing.label === "pos" ? PLAN_COPY.lockedOpenPos : PLAN_COPY.lockedOpenKds,
        };
      }
      if (isDemoTenant(tenant)) {
        demoSwitch = {
          action: await tenantHref(slug, "/not-in-plan"),
          currentPlan: membership.planCode,
          returnTo,
          message,
        };
      }
    }
  } catch (e) {
    // keep what we have: the page without links or form
    console.error("not-in-plan context failed", e instanceof Error ? e.message : e);
  }
  const html = notInPlanHtml({
    feature,
    home: await tenantHref(slug, "/"),
    alternative,
    demoSwitch,
  });
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}
