import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { requireManagePage } from "@/lib/auth/require-manage";
import { getTenantBySlug } from "@/lib/tenant/get-tenant";
import { canonicalUrl } from "@/lib/seo/canonical";
import { menuQrSvg } from "@/lib/qr/menu-qr";
import { listTableCodes } from "@/lib/manage/table-codes";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { tableCodesCopy as copy } from "@/lib/copy/guest-request";
import { buttonClasses } from "@/components/ui";
import { PrintButton } from "@/components/manage/PrintButton";
import { TableCodeCard } from "@/components/manage/qr/TableCodesSection";

export const instant = false;

export const metadata: Metadata = { title: "Print table codes", robots: { index: false } };

/**
 * The print view (spec 008 AC 4): one A6 card per table, in the order of the list. It needs the plan feature
 * `guest_requests` (403 without), owner or manager, and the manage token. The print stylesheet (globals.css) hides
 * everything but the cards.
 */
export default async function PrintTableCodesPage({
  params,
}: PageProps<"/r/[tenant]/manage/table-codes">) {
  await connection();
  const { tenant: slug } = await params;
  const gate = await requireManagePage(slug, "guest_requests", { next: "/manage/table-codes" });
  const tenant = await getTenantBySlug(slug);
  const [codes, back] = await Promise.all([
    listTableCodes(gate.tenant.id),
    tenantHref(tenant.slug, "/manage/qr"),
  ]);
  const cards = await Promise.all(
    codes.map(async (c) => ({
      id: c.table_id,
      label: c.label,
      svg: await menuQrSvg(canonicalUrl(tenant.slug, `/t/${c.token}`)),
    })),
  );
  return (
    <section aria-labelledby="print-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="print-heading" className="text-title font-semibold text-ink">
          {copy.printTitle}
        </h1>
        <div className="flex flex-wrap gap-2">
          <Link href={back} className={buttonClasses({ variant: "ghost" })}>
            {copy.back}
          </Link>
          <PrintButton label={copy.printAll} />
        </div>
      </div>
      {cards.length === 0 ? <p className="text-body text-ink-muted">{copy.empty}</p> : null}
      <div className="table-cards grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <TableCodeCard key={c.id} restaurant={tenant.name} label={c.label} svg={c.svg} />
        ))}
      </div>
    </section>
  );
}
