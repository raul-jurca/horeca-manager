"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { deleteTenant } from "@/app/admin/tenants/actions";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Button, PendingButton } from "@/components/ui";
import { AdminError } from "./AdminError";

/**
 * Delete an empty restaurant (spec 009 amendment 2, AC 16): the hint says when it is possible, a second
 * step asks for confirmation, and `tenant_not_empty` comes back as a message. On success the action
 * redirects to the list. The demo restaurant is never deletable, so its button is off with the reason.
 */
export function DeleteTenantSection({
  tenant,
}: {
  tenant: { id: string; name: string; is_demo: boolean };
}) {
  const c = ADMIN_COPY.remove;
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<AdminActionError | null>(null);
  const [pending, startTransition] = useTransition();
  const panelRef = useRef<HTMLDivElement>(null);

  // Move focus to the safe choice when the confirmation opens.
  useEffect(() => {
    if (confirming) panelRef.current?.querySelector<HTMLButtonElement>("[data-cancel]")?.focus();
  }, [confirming]);

  function confirm() {
    setError(null);
    startTransition(async () => {
      const result = await deleteTenant({ tenant_id: tenant.id });
      if (result && !result.ok) {
        setError(result.error);
        setConfirming(false);
      }
    });
  }

  return (
    <section aria-labelledby="delete-heading" className="space-y-4">
      <h2 id="delete-heading" className="text-heading font-semibold text-ink">
        {c.heading}
      </h2>
      <p id="delete-hint" className="text-body-sm text-ink-muted">
        {tenant.is_demo ? c.demo : c.hint}
      </p>

      {confirming ? (
        <div
          ref={panelRef}
          role="group"
          aria-labelledby="delete-confirm"
          className="space-y-3 rounded-field border border-danger bg-danger-soft p-4"
        >
          <p id="delete-confirm" className="text-body font-semibold text-danger-ink">
            {c.confirmTitle(tenant.name)}
          </p>
          <p className="text-body text-danger-ink">{c.confirmBody}</p>
          <div className="flex flex-wrap gap-3">
            <PendingButton
              variant="danger"
              onClick={confirm}
              pending={pending}
              pendingLabel={c.pending}
            >
              {c.confirm}
            </PendingButton>
            <Button
              data-cancel
              variant="outline"
              disabled={pending}
              onClick={() => setConfirming(false)}
            >
              {c.cancel}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="danger"
          disabled={tenant.is_demo}
          aria-describedby="delete-hint"
          onClick={() => {
            setError(null);
            setConfirming(true);
          }}
        >
          {c.start}
        </Button>
      )}

      {error ? <AdminError error={error} next={`/admin/tenants/${tenant.id}`} /> : null}
    </section>
  );
}
