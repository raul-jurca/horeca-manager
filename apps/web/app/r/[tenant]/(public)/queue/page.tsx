import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ConsentLine } from "@/components/legal/ConsentLine";
import { JoinForm } from "@/components/queue/JoinForm";
import { isDemoTenant } from "@/lib/auth/demo";
import { queueCopy } from "@/lib/copy/queue";
import { periodEnd } from "@/lib/domain/hours/periods";
import { getPublicQueue } from "@/lib/queue/public-loaders";
import { getPushConfig } from "@/lib/queue/push-config";
import { requestNow } from "@/lib/reservations/now";
import { canonicalUrl } from "@/lib/seo/canonical";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { getOpeningHours } from "@/lib/tenant/get-opening-hours";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { getTenantProfile } from "@/lib/tenant/get-tenant-profile";
import { PLACEHOLDER_TENANT } from "../static-params";

// See (public)/page.tsx: the tenant layout owns notFound(), so skip instant validation here.
export const instant = false;

export function generateStaticParams() {
  return [{ tenant: PLACEHOLDER_TENANT }];
}

export async function generateMetadata({
  params,
}: PageProps<"/r/[tenant]/queue">): Promise<Metadata> {
  const { tenant: slug } = await params;
  const profile = await getTenantProfile({ slug });
  const title = `${queueCopy.join.title} — ${profile.name}`;
  const description = `Join the queue at ${profile.name} from your phone and follow your place live.`;
  const url = canonicalUrl(slug, "/queue");
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      type: "website",
      ...(profile.og_image_url ? { images: [profile.og_image_url] } : {}),
    },
  };
}

export default async function QueueJoinPage({ params }: PageProps<"/r/[tenant]/queue">) {
  // Request-time data (spec AC 5a): stop the build and dev prerenders here, so the aborted fetch of that pass is
  // never read as a failed load (supabase-js returns an abort as an error value, which this page would throw).
  await connection();
  const { tenant: slug } = await params;
  const [profile, tenant, snapshot] = await Promise.all([
    getTenantProfile({ slug }),
    getTenantBySlug(slug),
    getPublicQueue(slug),
  ]);
  if (!snapshot.ok) {
    // not in the plan (the proxy answers first) or unknown: nothing to join here
    if (snapshot.error.code === "feature_not_in_plan" || snapshot.error.code === "not_found") {
      notFound();
    }
    throw new Error(`Failed to load the queue: ${snapshot.error.code}`);
  }
  const { status, areas, inputs, estimates } = snapshot.data;
  const hours = await getOpeningHours(profile.id);
  // the end of the open period, as the database computes it for the entry's stored end; closed or no end = no notice
  const now = new Date(requestNow());
  const end = periodEnd(hours, profile.timezone, now);
  const closesAt = end && end.getTime() > now.getTime() ? end.toISOString() : null;
  const home = await tenantHref(slug, "/");

  return (
    <main className="mx-auto w-full max-w-xl flex-1 space-y-5 px-5 pt-2 pb-12 sm:px-8">
      <Link
        href={home}
        className="focus-ring inline-flex min-h-11 items-center text-body-sm font-medium text-ink-muted underline underline-offset-4"
      >
        {queueCopy.join.back}
      </Link>
      <h1 className="font-serif text-[42px] leading-[46px] tracking-tight text-ink">
        {queueCopy.join.title}
      </h1>
      <JoinForm
        slug={slug}
        initial={{ status, inputs, estimates, serverNow: inputs.server_now }}
        areas={areas}
        closesAt={closesAt}
        demoName={isDemoTenant(tenant) ? queueCopy.join.demoName : null}
        publicKey={getPushConfig().publicKey}
        consent={<ConsentLine />}
      />
    </main>
  );
}
