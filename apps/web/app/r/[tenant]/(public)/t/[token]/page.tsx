import type { Metadata } from "next";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { GUEST_REQUEST_KINDS, tableCodeTokenSchema, tenantSlugSchema } from "@repo/shared";
import { GoneView } from "@/components/guest-request/GoneView";
import { GuestRequestPage } from "@/components/guest-request/GuestRequestPage";
import { guestRequestCookieName, parseGuestRequestCookie } from "@/lib/guest-request/cookie";
import { readGuestRequestStatus, type StatusClient } from "@/lib/guest-request/read";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { createPublicClient } from "@/lib/supabase/public";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { getTenantProfile } from "@/lib/tenant/get-tenant-profile";
import { PLACEHOLDER_ITEM, PLACEHOLDER_TENANT } from "../../static-params";

// See (public)/page.tsx: the tenant layout owns notFound(), so skip instant validation here.
export const instant = false;

export function generateStaticParams() {
  return [{ tenant: PLACEHOLDER_TENANT, token: PLACEHOLDER_ITEM }];
}

// A printed code is public, but the page is still not for search engines, and the code must not leak through the
// Referer header (the proxy also sends X-Robots-Tag, Referrer-Policy and no-store).
export const metadata: Metadata = {
  title: "Call the waiter",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

/**
 * The guest page at the table (spec 008 AC 6-10): `/r/<tenant>/t/<token>`, no login. It renders the table, the state of
 * its requests and the three blocks, and then the browser polls `guest_request_status` every 10 seconds. An unknown,
 * replaced or another restaurant's code (and a malformed one, which never reaches the database) is the same
 * "This code no longer works" page.
 */
export default async function TablePage({ params }: PageProps<"/r/[tenant]/t/[token]">) {
  await connection(); // request-time: the answer changes with every request and is private to one code
  const { tenant: slug, token } = await params;
  const homeHref = await tenantHref(slug, "/");
  if (!tenantSlugSchema.safeParse(slug).success || !tableCodeTokenSchema.safeParse(token).success) {
    return <GoneView homeHref={homeHref} />;
  }
  const out = await readGuestRequestStatus(
    createPublicClient() as unknown as StatusClient,
    slug,
    token,
  );
  if (out.kind === "gone") return <GoneView homeHref={homeHref} />;
  if (out.kind === "error")
    throw new Error(`guest_request_status failed (${out.code ?? "no code"})`);

  const [profile, tenant, menuHref, jar] = await Promise.all([
    getTenantProfile({ slug }),
    getTenantBySlug(slug),
    tenantHref(slug, "/menu"),
    cookies(),
  ]);
  // The requests this device may cancel: their ids are in its httpOnly cookies (the secrets never leave the server).
  const mineIds = GUEST_REQUEST_KINDS.flatMap((kind) => {
    const proof = parseGuestRequestCookie(jar.get(guestRequestCookieName(kind, token))?.value);
    return proof ? [proof.id] : [];
  });
  return (
    <GuestRequestPage
      slug={slug}
      token={token}
      initial={out.status}
      timeZone={profile.timezone}
      menuHref={tenant.has_menu ? menuHref : null}
      homeHref={homeHref}
      mineIds={mineIds}
    />
  );
}
