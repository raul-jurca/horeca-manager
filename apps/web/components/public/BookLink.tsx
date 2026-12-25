import Link from "next/link";
import { buttonClasses } from "@/components/ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { tenantFeatures } from "@/lib/tenant/proxy-plan";

/**
 * The "Book a table" button, only when the tenant's plan has the `reservations` feature (the same read the
 * proxy uses to gate `/book`, never cached, so a plan switch shows at once). Reads headers and the plan, so
 * it sits inside `<Suspense>` and renders nothing without the feature.
 */
export async function BookLink({ slug, tenantId }: { slug: string; tenantId: string }) {
  let features: string[];
  try {
    features = await tenantFeatures(tenantId);
  } catch {
    return null; // the page is fine without the link
  }
  if (!features.includes("reservations")) return null;
  return (
    <Link
      href={await tenantHref(slug, "/book")}
      className={buttonClasses({ size: "lg", variant: "outline" })}
    >
      {reservationsCopy.book.title}
    </Link>
  );
}
