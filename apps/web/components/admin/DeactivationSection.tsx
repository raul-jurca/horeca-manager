"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DEACTIVATION_REASON_MAX, type AdminDeactivationImpact } from "@repo/shared";
import { getTenantDeactivationImpact, setTenantActive } from "@/app/admin/tenants/billing-actions";
import { formatAdminDate } from "@/lib/admin/format-date";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Button, DescriptionList, Modal, Notice, PendingButton, Textarea } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "@/components/manage/FormNotice";
import { AdminError } from "./AdminError";

type Impact =
  { status: "loading" } | { status: "failed" } | { status: "ready"; data: AdminDeactivationImpact };

/**
 * Deactivate and reactivate (spec 009 amendment 3, AC 13). Deactivating asks first and shows the counts that
 * `admin_tenant_deactivation_impact` returns (open orders, bookings from today on, people waiting, active staff), so the
 * admin can tell the restaurant: nothing is cancelled. The demo restaurant has no button. Reactivating needs no dialog.
 */
export function DeactivationSection({
  tenant,
  deactivatedAt,
}: {
  tenant: { id: string; name: string; is_demo: boolean };
  deactivatedAt: string | null;
}) {
  const router = useRouter();
  const c = ADMIN_COPY.deactivation;
  const [open, setOpen] = useState(false);
  const [impact, setImpact] = useState<Impact>({ status: "loading" });
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [error, setError] = useState<AdminActionError | null>(null);
  const [pending, startTransition] = useTransition();

  function openDialog() {
    setError(null);
    setResult(null);
    setReason("");
    setImpact({ status: "loading" });
    setOpen(true);
    void getTenantDeactivationImpact({ tenant_id: tenant.id }).then(
      (res) => setImpact(res.ok ? { status: "ready", data: res.data } : { status: "failed" }),
      () => setImpact({ status: "failed" }),
    );
  }

  function run(active: boolean) {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const res = await setTenantActive({
        tenant_id: tenant.id,
        active,
        reason: active ? undefined : reason,
      });
      setOpen(false);
      if (res.ok) {
        setResult(active ? notice("ok", c.reactivated) : null);
        router.refresh();
      } else {
        setError(res.error);
      }
    });
  }

  const hint = tenant.is_demo ? c.demo : deactivatedAt ? c.inactiveHint : c.activeHint;
  return (
    <section aria-labelledby="deactivation-heading" className="space-y-4">
      <h2 id="deactivation-heading" className="text-heading font-semibold text-ink">
        {c.heading}
      </h2>
      <p id="deactivation-hint" className="text-body-sm text-ink-muted">
        {hint}
      </p>
      {deactivatedAt ? (
        <p className="text-body font-medium text-ink">{c.status(formatAdminDate(deactivatedAt))}</p>
      ) : null}

      {tenant.is_demo ? null : deactivatedAt ? (
        <PendingButton
          variant="outline"
          onClick={() => run(true)}
          pending={pending}
          pendingLabel={c.reactivatePending}
        >
          {c.reactivate}
        </PendingButton>
      ) : (
        <Button variant="danger" aria-describedby="deactivation-hint" onClick={openDialog}>
          {c.start}
        </Button>
      )}

      <Modal
        open={open}
        onClose={() => (pending ? undefined : setOpen(false))}
        title={c.confirmTitle(tenant.name)}
      >
        <div className="space-y-4">
          <p className="text-body text-ink">{c.intro}</p>
          {impact.status === "loading" ? (
            <p role="status" className="text-body-sm text-ink-muted">
              {c.loading}
            </p>
          ) : impact.status === "failed" ? (
            <Notice tone="warning" label={ADMIN_COPY.errorPrefix}>
              {" "}
              {c.loadFailed}
            </Notice>
          ) : (
            <DescriptionList
              layout="inline"
              dense
              items={(Object.keys(c.counts) as (keyof typeof c.counts)[]).map((k) => ({
                key: k,
                term: c.counts[k],
                details: <span data-testid={`impact-${k}`}>{impact.data[k]}</span>,
              }))}
            />
          )}
          <Textarea
            id="deactivation-reason"
            label={c.reason}
            hint={c.reasonHint}
            maxLength={DEACTIVATION_REASON_MAX}
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex flex-wrap gap-3">
            <PendingButton
              variant="danger"
              onClick={() => run(false)}
              pending={pending}
              pendingLabel={c.pending}
            >
              {c.confirm}
            </PendingButton>
            <Button variant="outline" disabled={pending} onClick={() => setOpen(false)}>
              {c.cancel}
            </Button>
          </div>
        </div>
      </Modal>

      <FormNotice
        value={result}
        okPrefix={ADMIN_COPY.successPrefix}
        errorPrefix={ADMIN_COPY.errorPrefix}
      />
      {error ? <AdminError error={error} next={`/admin/tenants/${tenant.id}`} /> : null}
    </section>
  );
}
