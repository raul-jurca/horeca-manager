"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  BILLING_PERIODS,
  billingDateInputSchema,
  billingPeriodSchema,
  type AdminTenantBillingDetail,
  type BillingPeriod,
} from "@repo/shared";
import { setTenantBilling } from "@/app/admin/tenants/billing-actions";
import { formatAdminDate } from "@/lib/admin/format-date";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import {
  anchorOf,
  billingBadge,
  billingState,
  nextBillingDate,
} from "@/lib/domain/billing/billing";
import { Input, PendingButton, Select, Switch } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "@/components/manage/FormNotice";
import { AdminError } from "./AdminError";

/**
 * Edit the billing (spec 009 amendment 3, AC 6): a Complimentary switch, a period and a date. Turning Complimentary on
 * hides and clears the other two. The preview shows the date after the next payment and the status the typed date
 * gives (`today` is the restaurant's own date). The anchor day is never typed: the database takes it from the date.
 */
export function BillingForm({
  billing,
  tenantId,
  today,
}: {
  billing: Pick<AdminTenantBillingDetail, "billing_period" | "next_billing_on" | "complimentary">;
  tenantId: string;
  /** The restaurant's local date, `YYYY-MM-DD`. */
  today: string;
}) {
  const router = useRouter();
  const c = ADMIN_COPY.billing.edit;
  const [complimentary, setComplimentary] = useState(billing.complimentary);
  const [period, setPeriod] = useState<BillingPeriod | "">(billing.billing_period ?? "");
  const [date, setDate] = useState(billing.next_billing_on ?? "");
  const [saved, setSaved] = useState<FormNoticeValue>(null);
  const [error, setError] = useState<AdminActionError | null>(null);
  const [pending, startTransition] = useTransition();

  const dateOk = date === "" || billingDateInputSchema.safeParse(date).success;
  const together = complimentary || (period === "") === (date === "");
  const valid = dateOk && together;
  const unchanged =
    complimentary === billing.complimentary &&
    (complimentary ||
      (period === (billing.billing_period ?? "") && date === (billing.next_billing_on ?? "")));

  const dateError = !dateOk ? c.dateRange : undefined;
  const pairError = dateOk && !together ? c.bothOrNeither : undefined;
  const typed = !complimentary && period !== "" && date !== "" && dateOk;
  const preview = typed
    ? {
        next: nextBillingDate(date, period, anchorOf(date)),
        badge: (({ state, days }) => billingBadge(state, days))(
          billingState(today, { complimentary: false, next_billing_on: date }),
        ),
      }
    : null;

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!valid || unchanged || pending) return;
    setSaved(null);
    setError(null);
    startTransition(async () => {
      const result = await setTenantBilling({
        tenant_id: tenantId,
        complimentary,
        billing_period: complimentary || period === "" ? null : period,
        next_billing_on: complimentary || date === "" ? null : date,
      });
      if (result.ok) {
        setSaved(notice("ok", c.saved));
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <section aria-labelledby="billing-edit-heading" className="space-y-4">
      <h2 id="billing-edit-heading" className="text-heading font-semibold text-ink">
        {c.heading}
      </h2>
      <form onSubmit={save} noValidate className="space-y-4">
        <Switch
          id="billing-complimentary"
          label={c.complimentary}
          onText={c.complimentaryOn}
          offText={c.complimentaryOff}
          checked={complimentary}
          onChange={(e) => {
            setComplimentary(e.target.checked);
            if (e.target.checked) {
              setPeriod("");
              setDate("");
            }
            setSaved(null);
            setError(null);
          }}
        />
        {complimentary ? null : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              id="billing-period"
              name="billing_period"
              label={c.period}
              value={period}
              error={pairError && period === "" ? pairError : undefined}
              onChange={(e) => {
                const next = billingPeriodSchema.safeParse(e.target.value);
                setPeriod(next.success ? next.data : "");
                setSaved(null);
              }}
            >
              <option value="">{c.periodPlaceholder}</option>
              {BILLING_PERIODS.map((p) => (
                <option key={p} value={p}>
                  {ADMIN_COPY.billing.periodOptions[p]}
                </option>
              ))}
            </Select>
            <Input
              id="billing-date"
              name="next_billing_on"
              type="date"
              label={c.date}
              min="2000-01-01"
              max="2100-12-31"
              value={date}
              hint={c.dateHint}
              error={dateError ?? (pairError && date === "" ? pairError : undefined)}
              onChange={(e) => {
                setDate(e.target.value);
                setSaved(null);
              }}
            />
          </div>
        )}
        {preview ? (
          <p className="text-body-sm text-ink-muted" data-testid="billing-preview">
            {c.preview(formatAdminDate(preview.next))}
            {preview.badge ? ` · ${c.previewState(preview.badge.label)}` : null}
          </p>
        ) : null}
        <PendingButton
          type="submit"
          disabled={!valid || unchanged}
          pending={pending}
          pendingLabel={c.pending}
        >
          {c.submit}
        </PendingButton>
        {unchanged ? <p className="text-body-sm text-ink-muted">{c.unchanged}</p> : null}
      </form>
      <FormNotice
        value={saved}
        okPrefix={ADMIN_COPY.successPrefix}
        errorPrefix={ADMIN_COPY.errorPrefix}
      />
      {error ? <AdminError error={error} next={`/admin/tenants/${tenantId}/billing`} /> : null}
    </section>
  );
}
