"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { ISO_4217_CODES, type AdminTenantRow } from "@repo/shared";
import { setTenantCurrency } from "@/app/admin/actions";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import {
  isKnownCurrency,
  normalizeCurrencyInput,
  previewMoney,
} from "@/lib/domain/currency-preview";
import { AlertIcon, Button, CheckIcon, Input } from "@/components/ui";
import { AdminError } from "./AdminError";

type Outcome = { ok: true; currency: string } | { ok: false; error: AdminActionError } | null;

/**
 * Currency picker for one restaurant: an input with a datalist of ISO 4217 codes, a live preview in the
 * restaurant's current separators, the warning, and a result line in a live region. The action
 * re-checks the role and refuses while an order is open.
 */
export function CurrencyForm({ tenant }: { tenant: AdminTenantRow }) {
  const router = useRouter();
  const listId = useId();
  const warningId = useId();
  const [text, setText] = useState(tenant.currency);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [pending, startTransition] = useTransition();
  const c = ADMIN_COPY.currency;

  const code = normalizeCurrencyInput(text);
  const known = isKnownCurrency(code);
  const unchanged = code === tenant.currency;
  const fieldError = text.trim() !== "" && !known ? c.invalid : undefined;
  const canSave = known && !unchanged && !pending;
  const preview = known ? previewMoney(tenant, code) : null;

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canSave) return;
    setOutcome(null);
    startTransition(async () => {
      const result = await setTenantCurrency({ tenant_id: tenant.id, currency: code });
      if (result.ok) {
        setOutcome({ ok: true, currency: result.data.currency });
        router.refresh();
      } else {
        setOutcome({ ok: false, error: result.error });
      }
    });
  }

  return (
    <section aria-labelledby="currency-heading" className="space-y-4">
      <h2 id="currency-heading" className="text-heading font-semibold text-ink">
        {c.heading}
      </h2>

      <p
        id={warningId}
        className="flex items-start gap-2 rounded-field border border-warning bg-warning-soft p-3 text-body text-warning-ink"
      >
        <AlertIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>
          <span className="font-semibold">{c.warningLabel}</span> {c.warning}
        </span>
      </p>

      <form onSubmit={save} className="space-y-4" noValidate>
        <Input
          id="currency"
          name="currency"
          label={c.label}
          hint={fieldError ? undefined : unchanged ? c.unchanged : c.hint}
          error={fieldError}
          list={listId}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setOutcome(null);
          }}
          maxLength={3}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="max-w-xs font-mono uppercase"
        />
        <datalist id={listId}>
          {ISO_4217_CODES.map((iso) => (
            <option key={iso} value={iso} />
          ))}
        </datalist>

        <div aria-live="polite" className="space-y-1">
          <h3 className="text-body-sm font-medium text-ink">{c.previewHeading}</h3>
          {preview ? (
            <ul className="font-mono text-price tabular-nums text-ink">
              {preview.map((line) => (
                <li key={line} className="whitespace-nowrap">
                  {line}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body-sm text-ink-subtle">{c.invalid}</p>
          )}
          <p className="text-body-sm text-ink-subtle">{c.previewNote}</p>
        </div>

        <Button type="submit" disabled={!canSave} loading={pending} aria-describedby={warningId}>
          {pending ? c.pending : c.submit}
        </Button>
      </form>

      <div aria-live="polite" aria-atomic="true">
        {outcome?.ok ? (
          <p
            role="status"
            className="flex items-start gap-2 rounded-field border border-success bg-success-soft p-3 text-body font-medium text-success-ink"
          >
            <CheckIcon size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>{c.saved(outcome.currency)}</span>
          </p>
        ) : outcome ? (
          <AdminError error={outcome.error} next={`/admin/tenants/${tenant.id}`} />
        ) : null}
      </div>
    </section>
  );
}
