import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ScreenBoard } from "@/components/queue/ScreenBoard";
import { getQueueScreen } from "@/lib/queue/public-loaders";
import { menuQrSvg } from "@/lib/qr/menu-qr";
import { canonicalUrl } from "@/lib/seo/canonical";
import { getTenantProfile } from "@/lib/tenant/get-tenant-profile";
import { PLACEHOLDER_TENANT } from "../../(public)/static-params";

// See (public)/page.tsx: the tenant layout owns notFound(), so skip instant validation here.
export const instant = false;

export function generateStaticParams() {
  return [{ tenant: PLACEHOLDER_TENANT }];
}

// A public screen for a TV: no login, never indexed (the proxy also sends X-Robots-Tag).
export const metadata: Metadata = {
  title: "Queue",
  robots: { index: false, follow: false },
};

/** The entrance screen (spec 005 AC 8, design screen 24). Needs the `queue` feature (the proxy answers first). */
export default async function QueueScreenPage({ params }: PageProps<"/r/[tenant]/queue/screen">) {
  await connection(); // request-time, see the join page
  const { tenant: slug } = await params;
  const [profile, screen, qr] = await Promise.all([
    getTenantProfile({ slug }),
    getQueueScreen(slug),
    menuQrSvg(canonicalUrl(slug, "/queue")),
  ]);
  if (!screen.ok) {
    if (screen.error.code === "feature_not_in_plan" || screen.error.code === "not_found") {
      notFound();
    }
    throw new Error(`Failed to load the queue screen: ${screen.error.code}`);
  }
  const { rows, inputs, estimates } = screen.data;
  return (
    <ScreenBoard
      slug={slug}
      restaurantName={profile.name}
      initial={{ rows, inputs, estimates, serverNow: inputs.server_now }}
      qrSrc={`data:image/svg+xml;base64,${Buffer.from(qr).toString("base64")}`}
    />
  );
}
