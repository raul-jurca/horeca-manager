import type { AdminTenantBillingDetail } from "@repo/shared";
import { formatAdminDate, formatAdminDateTime } from "@/lib/admin/format-date";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { anchorLabel } from "@/lib/domain/billing/billing";
import { DescriptionList, type DescriptionItem } from "@/components/ui";
import { BillingBadge } from "./BillingBadge";

/**
 * The read-only billing facts: period, next date with its badge, the anchor day, and who last marked it paid
 * (spec 009 amendment 3, AC 6). `viewer` lets "by <admin>" say "you" for the signed-in admin; other admins are not
 * named because the database keeps only their id and no page reads the auth users.
 */
export function BillingSummary({
  billing,
  viewer,
}: {
  billing: AdminTenantBillingDetail;
  viewer: { userId: string; email: string };
}) {
  const c = ADMIN_COPY.billing;
  const items: DescriptionItem[] = [
    {
      key: "state",
      term: c.heading,
      details: <BillingBadge state={billing.billing_state} days={billing.billing_days} />,
    },
  ];
  if (billing.complimentary) {
    items.push({ key: "comp", term: c.period, details: c.complimentaryNote });
  } else {
    items.push(
      {
        key: "period",
        term: c.period,
        details: billing.billing_period ? c.periodOptions[billing.billing_period] : c.notSet,
      },
      {
        key: "next",
        term: c.nextDate,
        details: billing.next_billing_on ? (
          <time dateTime={billing.next_billing_on}>{formatAdminDate(billing.next_billing_on)}</time>
        ) : (
          c.notSet
        ),
      },
    );
    if (billing.billing_anchor_day !== null) {
      items.push({
        key: "anchor",
        term: c.anchor,
        details: anchorLabel(billing.billing_anchor_day),
      });
    }
  }
  items.push({
    key: "created",
    term: c.created,
    details: <time dateTime={billing.created_at}>{formatAdminDate(billing.created_at)}</time>,
  });
  const by = billing.last_paid_by === viewer.userId ? c.paidByYou(viewer.email) : c.paidByOther;
  return (
    <div className="space-y-3">
      <DescriptionList items={items} layout="inline" dense />
      <p className="text-body text-ink" data-testid="last-paid">
        {billing.last_paid_at
          ? c.lastPaid(formatAdminDateTime(billing.last_paid_at), by)
          : c.neverPaid}
      </p>
    </div>
  );
}
