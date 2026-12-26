"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { BillingPeriod } from "@repo/shared";
import { markTenantPaid } from "@/app/admin/tenants/billing-actions";
import { formatAdminDate } from "@/lib/admin/format-date";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { nextBillingDate } from "@/lib/domain/billing/billing";
import { Button, Modal, PendingButton } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "@/components/manage/FormNotice";
import { AdminError } from "./AdminError";

/**
 * "Mark as paid" (spec 009 amendment 3, AC 3 and 6). The confirmation names the new date. The date the admin sees is
 * sent with the request, so a second press on a stale page is refused (`stale_billing`) instead of moving the date
 * twice. With no set billing the button is off and says why.
 */
export function MarkPaidControl({
  tenantId,
  billing,
}: {
  tenantId: string;
  billing: {
    billing_period: BillingPeriod | null;
    next_billing_on: string | null;
    billing_anchor_day: number | null;
    complimentary: boolean;
  };
}) {
  const router = useRouter();
  const c = ADMIN_COPY.billing.paid;
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [error, setError] = useState<AdminActionError | null>(null);
  const [pending, startTransition] = useTransition();

  const { billing_period: period, next_billing_on: current, billing_anchor_day: anchor } = billing;
  const ready = !billing.complimentary && period !== null && current !== null && anchor !== null;
  const next = ready ? nextBillingDate(current, period, anchor) : null;

  function confirm() {
    if (!ready || pending) return;
    setError(null);
    startTransition(async () => {
      const res = await markTenantPaid({ tenant_id: tenantId, expected_next_billing_on: current });
      setOpen(false);
      if (res.ok) {
        setResult(
          notice(
            "ok",
            c.done(res.data.next_billing_on ? formatAdminDate(res.data.next_billing_on) : ""),
          ),
        );
        router.refresh();
      } else {
        setResult(null);
        setError(res.error);
      }
    });
  }

  return (
    <div className="space-y-3">
      <Button
        type="button"
        disabled={!ready}
        aria-describedby={ready ? undefined : "mark-paid-hint"}
        onClick={() => {
          setResult(null);
          setError(null);
          setOpen(true);
        }}
      >
        {c.start}
      </Button>
      {ready ? null : (
        <p id="mark-paid-hint" className="text-body-sm text-ink-muted">
          {c.needsBilling}
        </p>
      )}
      <Modal
        open={open}
        onClose={() => (pending ? undefined : setOpen(false))}
        title={c.confirmTitle}
      >
        {next && current ? (
          <div className="space-y-4">
            <p className="text-body text-ink">
              {c.confirmBody(formatAdminDate(current), formatAdminDate(next))}
            </p>
            <div className="flex flex-wrap gap-3">
              <PendingButton onClick={confirm} pending={pending} pendingLabel={c.pending}>
                {c.confirm}
              </PendingButton>
              <Button variant="outline" disabled={pending} onClick={() => setOpen(false)}>
                {c.cancel}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
      <FormNotice
        value={result}
        okPrefix={ADMIN_COPY.successPrefix}
        errorPrefix={ADMIN_COPY.errorPrefix}
      />
      {error ? <AdminError error={error} next={`/admin/tenants/${tenantId}/billing`} /> : null}
    </div>
  );
}
