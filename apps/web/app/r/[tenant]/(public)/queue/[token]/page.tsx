import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { LiveEntry } from "@/components/queue/LiveEntry";
import { getQueueLive } from "@/lib/queue/public-loaders";
import { getPushConfig } from "@/lib/queue/push-config";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { getTenantProfile } from "@/lib/tenant/get-tenant-profile";
import { isTenantDeactivated } from "@/lib/tenant/get-tenant-status";
import { PLACEHOLDER_ITEM, PLACEHOLDER_TENANT } from "../../static-params";

// See (public)/page.tsx: the tenant layout owns notFound(), so skip instant validation here.
export const instant = false;

export function generateStaticParams() {
  return [{ tenant: PLACEHOLDER_TENANT, token: PLACEHOLDER_ITEM }];
}

// The private link: never indexed (the proxy also sends X-Robots-Tag and Referrer-Policy: no-referrer).
export const metadata: Metadata = {
  title: "Your place in the queue",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * The private live link (spec 005 AC 4): the entry behind the token, refreshed by the browser every 10 s. No
 * plan check, so it outlives a downgrade. An unknown or another tenant's token is a 404.
 */
export default async function QueueLivePage({ params }: PageProps<"/r/[tenant]/queue/[token]">) {
  await connection(); // request-time, see the join page
  const { tenant: slug, token } = await params;
  // A deactivated restaurant (spec 009 amendment 3, AC 11): the guest's place still shows, with a notice and no ETA.
  // Only `queue_live` and `queue_leave` are used; `queue_eta_inputs` and `queue_status` would be refused (QU010).
  const closed = await isTenantDeactivated(slug);
  const found = await getQueueLive(slug, token, { closed });
  if (!found) notFound();
  const entry = {
    live: found.live,
    estimate: found.estimate,
    serverNow: found.inputs?.server_now ?? null,
  };
  const [profile, tenant, home, manifestHref] = await Promise.all([
    getTenantProfile({ slug }),
    getTenantBySlug(slug),
    tenantHref(slug, "/"),
    // The guest manifest (spec 007 AC 27) makes the page installable, which iPhone Safari needs before Web Push.
    tenantHref(slug, `/queue/${token}/manifest.webmanifest`),
  ]);
  const menuHref = tenant.has_menu && !closed ? await tenantHref(slug, "/menu") : null;
  return (
    <LiveEntry
      slug={slug}
      token={token}
      initial={entry}
      timeZone={profile.timezone}
      menuHref={menuHref}
      homeHref={home}
      publicKey={getPushConfig().publicKey}
      closed={closed}
      manifestHref={manifestHref}
    />
  );
}
