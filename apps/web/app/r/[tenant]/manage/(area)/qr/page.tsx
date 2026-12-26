import type { Metadata } from "next";
import { connection } from "next/server";
import { requireManagePage } from "@/lib/auth/require-manage";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { canonicalUrl } from "@/lib/seo/canonical";
import { menuQrSvg } from "@/lib/qr/menu-qr";
import { listTableCodes } from "@/lib/manage/table-codes";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { QrCard } from "@/components/manage/QrCard";
import { TableCodesSection, type TableCodeRow } from "@/components/manage/qr/TableCodesSection";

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
  const gate = await requireManagePage(slug, "menu_admin", { next: "/manage/qr" });
  const tenant = await getTenantBySlug(slug);
  // Built on the server from NEXT_PUBLIC_SITE_URL and the route tenant, never from client input.
  const menuUrl = canonicalUrl(tenant.slug, "/menu");
  const planLocked = !gate.features.includes("guest_requests");
  const [svg, svgHref, pngHref, printHref, codes] = await Promise.all([
    menuQrSvg(menuUrl),
    tenantHref(tenant.slug, "/manage/qr/svg"),
    tenantHref(tenant.slug, "/manage/qr/png"),
    tenantHref(tenant.slug, "/manage/table-codes"),
    planLocked ? Promise.resolve([]) : listTableCodes(tenant.id),
  ]);
  const rows: TableCodeRow[] = await Promise.all(
    codes.map(async (c) => ({
      ...c,
      svg: await menuQrSvg(canonicalUrl(tenant.slug, `/t/${c.token}`)),
      svgHref: await tenantHref(tenant.slug, `/manage/table-codes/${c.table_id}/svg`),
      pngHref: await tenantHref(tenant.slug, `/manage/table-codes/${c.table_id}/png`),
    })),
  );
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: gate.tenant.timezone,
    }).format(new Date(iso));

  return (
    <div className="space-y-10">
      <section aria-labelledby="qr-heading" className="space-y-6">
        <div className="space-y-1">
          <h1 id="qr-heading" className="text-title font-semibold text-ink">
            QR code for the menu
          </h1>
          <p className="text-body text-ink-muted">
            Guests scan it to open your menu. Print it for the tables.
          </p>
        </div>
        <QrCard
          name={tenant.name}
          menuUrl={menuUrl}
          svg={svg}
          svgHref={svgHref}
          pngHref={pngHref}
        />
      </section>
      <TableCodesSection
        slug={tenant.slug}
        rows={rows}
        printHref={printHref}
        planLocked={planLocked}
        formatDate={formatDate}
      />
    </div>
  );
}
