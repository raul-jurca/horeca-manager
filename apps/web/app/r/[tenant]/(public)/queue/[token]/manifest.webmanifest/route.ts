import { queueTokenSchema, tenantSlugSchema } from "@repo/shared";
import { getQueueLive } from "@/lib/queue/public-loaders";
import { MANIFEST_CONTENT_TYPE, guestQueueManifest } from "@/lib/pwa/manifest";
import { tenantHref } from "@/lib/routing/tenant-path.server";

// The guest's manifest (spec 007 AC 27): it makes the live page installable, which iPhone Safari needs before it
// allows Web Push. The token is the guest's private link, so the answer is `no-store` and `noindex` (the proxy sets
// the same headers on everything under `/queue/<token>`). An unknown, ended or erased token is a 404, so no
// manifest outlives the place in the queue.
export async function GET(
  _request: Request,
  { params }: RouteContext<"/r/[tenant]/queue/[token]/manifest.webmanifest">,
) {
  const { tenant, token } = await params;
  const slug = tenantSlugSchema.safeParse(tenant);
  const parsed = queueTokenSchema.safeParse(token);
  const headers = {
    "cache-control": "private, no-store",
    "x-robots-tag": "noindex, nofollow",
    "referrer-policy": "no-referrer",
  };
  if (!slug.success || !parsed.success) return new Response("Not found", { status: 404, headers });
  const found = await getQueueLive(slug.data, parsed.data, { closed: true });
  const status = found?.live.status;
  if (!found || (status !== "waiting" && status !== "called")) {
    return new Response("Not found", { status: 404, headers });
  }
  const [liveHref, queueHref] = await Promise.all([
    tenantHref(slug.data, `/queue/${parsed.data}`),
    tenantHref(slug.data, "/queue"),
  ]);
  return new Response(
    JSON.stringify(
      guestQueueManifest({ restaurantName: found.live.restaurant_name, liveHref, queueHref }),
    ),
    { headers: { ...headers, "content-type": MANIFEST_CONTENT_TYPE } },
  );
}
