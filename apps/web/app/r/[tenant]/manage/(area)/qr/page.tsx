import type { Metadata } from "next";
import { connection } from "next/server";
import { requireManagePage } from "@/lib/auth/require-manage";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { canonicalUrl } from "@/lib/seo/canonical";
import { menuQrSvg } from "@/lib/qr/menu-qr";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { QrCard } from "@/components/manage/QrCard";

// Same as the other /manage pages: the layout redirects signed-out visitors, so
// instant validation cannot render this segment (dev-only error). The QR code is
// not private data, but the page is only reachable through the manager gate.
export const instant = false;

export const metadata: Metadata = { title: "QR code", robots: { index: false } };

export default async function QrPage({ params }: PageProps<"/r/[tenant]/manage/qr">) {
  // Supabase's session check reads Date.now(); wait for a real request first (see the other /manage pages).
  await connection();
  const { tenant: slug } = await params;
  // The layout is not re-rendered on client navigation: the page checks role, plan and the manage token itself.
  await requireManagePage(slug, "menu_admin", { next: "/manage/qr" });
  const tenant = await getTenantBySlug(slug);
  // Built on the server from NEXT_PUBLIC_SITE_URL and the route tenant, never from client input.
  const menuUrl = canonicalUrl(tenant.slug, "/menu");
  const [svg, svgHref, pngHref] = await Promise.all([
    menuQrSvg(menuUrl),
    tenantHref(tenant.slug, "/manage/qr/svg"),
    tenantHref(tenant.slug, "/manage/qr/png"),
  ]);

  return (
    <section aria-labelledby="qr-heading" className="space-y-6">
      <div className="space-y-1">
        <h1 id="qr-heading" className="text-title font-semibold text-ink">
          QR code for the menu
        </h1>
        <p className="text-body text-ink-muted">
          Guests scan it to open your menu. Print it for the tables.
        </p>
      </div>
      <QrCard name={tenant.name} menuUrl={menuUrl} svg={svg} svgHref={svgHref} pngHref={pngHref} />
    </section>
  );
}
