"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { ISO_4217_CODES, type AdminTenantDetail } from "@repo/shared";
import { setTenantCurrency } from "@/app/admin/actions";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import {
  isKnownCurrency,
  normalizeCurrencyInput,
  previewMoney,
} from "@/lib/domain/currency-preview";
import { Input, Notice, PendingButton } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "@/components/manage/FormNotice";
import { AdminError } from "./AdminError";

/**
 * Currency picker for one restaurant: an input with a datalist of ISO 4217 codes, a live preview in the
 * restaurant's current separators, the warning, and a result line in a live region. The action
 * re-checks the role and refuses while an order is open.
 */
export function CurrencyForm({ tenant }: { tenant: AdminTenantDetail }) {
  const router = useRouter();
  const listId = useId();
  const warningId = useId();
  const [text, setText] = useState(tenant.currency);
  const [saved, setSaved] = useState<FormNoticeValue>(null);
  const [error, setError] = useState<AdminActionError | null>(null);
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
    setSaved(null);
    setError(null);
    startTransition(async () => {
      const result = await setTenantCurrency({ tenant_id: tenant.id, currency: code });
      if (result.ok) {
        setSaved(notice("ok", c.saved(result.data.currency)));
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <section aria-labelledby="currency-heading" className="space-y-4">
      <h2 id="currency-heading" className="text-heading font-semibold text-ink">
        {c.heading}
      </h2>

      <Notice id={warningId} tone="warning" label={c.warningLabel}>
        {" "}
        {c.warning}
      </Notice>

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
            setSaved(null);
            setError(null);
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

        <div className="space-y-1">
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
            <p className="text-body-sm text-ink-subtle">{c.previewEmpty}</p>
          )}
          <p className="text-body-sm text-ink-subtle">{c.previewNote}</p>
        </div>

        <PendingButton
          type="submit"
          disabled={!canSave}
          pending={pending}
          pendingLabel={c.pending}
          aria-describedby={warningId}
        >
          {c.submit}
        </PendingButton>
      </form>

      <FormNotice
        value={saved}
        okPrefix={ADMIN_COPY.successPrefix}
        errorPrefix={ADMIN_COPY.errorPrefix}
      />
      {error ? <AdminError error={error} next={`/admin/tenants/${tenant.id}`} /> : null}
    </section>
  );
}
