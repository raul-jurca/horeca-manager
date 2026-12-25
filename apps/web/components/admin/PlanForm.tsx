"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import {
  PLAN_CODES,
  PLAN_NAMES,
  planCodeSchema,
  type AdminPlanUsageRow,
  type PlanCode,
} from "@repo/shared";
import { setTenantPlan } from "@/app/admin/tenants/actions";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { planWarning } from "@/lib/domain/admin-onboarding";
import { AlertIcon, Button } from "@/components/ui";
import { AdminError } from "./AdminError";
import { SelectField } from "./SelectField";
import { SuccessNote } from "./SuccessNote";

/**
 * Assign a plan (spec 009 amendment 2, AC 15). Picking a plan that is smaller than the restaurant's
 * current staff or areas lists every exceeded limit before saving; saving is still allowed (existing staff
 * and areas are kept, only new ones are refused).
 */
export function PlanForm({
  tenant,
  usage,
}: {
  tenant: { id: string; plan_code: PlanCode; is_demo: boolean };
  usage: AdminPlanUsageRow[];
}) {
  const router = useRouter();
  const c = ADMIN_COPY.plan;
  const warningId = useId();
  const [plan, setPlan] = useState<PlanCode>(tenant.plan_code);
  const [saved, setSaved] = useState<PlanCode | null>(null);
  const [error, setError] = useState<AdminActionError | null>(null);
  const [pending, startTransition] = useTransition();

  const unchanged = plan === tenant.plan_code;
  const warning = unchanged ? [] : planWarning(usage, plan);
  const current = usage.find((u) => u.is_current) ?? usage[0];

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (unchanged || pending) return;
    setSaved(null);
    setError(null);
    startTransition(async () => {
      const result = await setTenantPlan({ tenant_id: tenant.id, plan_code: plan });
      if (result.ok) {
        setSaved(result.data.plan_code);
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <section aria-labelledby="plan-heading" className="space-y-4">
      <h2 id="plan-heading" className="text-heading font-semibold text-ink">
        {c.heading}
      </h2>
      <p className="text-body text-ink">{c.current(PLAN_NAMES[tenant.plan_code])}</p>
      {current ? (
        <p className="text-body-sm text-ink-muted">
          {c.usage}: {c.usageLine(current.staff_count, current.area_count)}
        </p>
      ) : null}
      {tenant.is_demo ? <p className="text-body-sm text-ink-muted">{c.demoNote}</p> : null}

      <form onSubmit={save} noValidate className="space-y-4">
        <SelectField
          id="plan-select"
          name="plan_code"
          label={c.label}
          value={plan}
          hint={unchanged ? c.same : undefined}
          aria-describedby={warning.length > 0 ? warningId : undefined}
          onChange={(e) => {
            const next = planCodeSchema.safeParse(e.target.value);
            if (next.success) setPlan(next.data);
            setSaved(null);
            setError(null);
          }}
        >
          {PLAN_CODES.map((p) => (
            <option key={p} value={p}>
              {PLAN_NAMES[p]}
            </option>
          ))}
        </SelectField>

        {/* The warning region exists before the first warning, so it is announced when it appears. */}
        <div role="status" id={warningId}>
          {warning.length > 0 ? (
            <div className="flex items-start gap-2 rounded-field border border-warning bg-warning-soft p-3 text-body text-warning-ink">
              <AlertIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
              <div className="space-y-1">
                <p>
                  <span className="font-semibold">{c.warningLabel}</span>{" "}
                  {c.warningIntro(PLAN_NAMES[plan])}
                </p>
                <ul className="list-disc pl-5">
                  {warning.map((w) => (
                    <li key={w.kind}>
                      {w.kind === "staff" ? c.staff(w.count, w.max) : c.areas(w.count, w.max)}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
        </div>

        <Button type="submit" disabled={unchanged} loading={pending}>
          {pending ? c.pending : c.submit}
        </Button>
      </form>

      <SuccessNote>{saved ? c.saved(PLAN_NAMES[saved]) : null}</SuccessNote>
      {error ? <AdminError error={error} next={`/admin/tenants/${tenant.id}`} /> : null}
    </section>
  );
}
