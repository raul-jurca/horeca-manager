"use client";

import Link from "next/link";
import { useId, useState, useTransition } from "react";
import { ISO_4217_CODES, PLAN_CODES, PLAN_NAMES } from "@repo/shared";
import { createTenant } from "@/app/admin/tenants/actions";
import { slugFromName, slugProblem } from "@/lib/domain/admin-onboarding";
import { isKnownCurrency, normalizeCurrencyInput } from "@/lib/domain/currency-preview";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { Button, Input, buttonClasses } from "@/components/ui";
import { AdminError } from "./AdminError";
import { SelectField } from "./SelectField";

/**
 * "New restaurant" (spec 009 amendment 2, AC 13). The slug is checked as you type (format and reserved
 * names; whether it is taken is the database's answer). The plan has no default. On success the action
 * redirects to the new restaurant's page, so this component only handles errors.
 */
export function NewTenantForm({
  timezones,
  defaultTimezone,
  defaultCurrency = "RON",
}: {
  timezones: string[];
  defaultTimezone: string;
  defaultCurrency?: string;
}) {
  const c = ADMIN_COPY.create;
  const listId = useId();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [currency, setCurrency] = useState(defaultCurrency);
  const [plan, setPlan] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<AdminActionError | null>(null);
  const [pending, startTransition] = useTransition();

  const problem = slugProblem(slug);
  const code = normalizeCurrencyInput(currency);
  const currencyOk = isKnownCurrency(code);
  const nameOk = name.trim().length >= 1 && name.trim().length <= 80;
  const valid = nameOk && problem === null && currencyOk && plan !== "";

  // A slug error from the database belongs to the slug field; anything else is shown under the form.
  const slugError =
    error === "slug_reserved" || error === "slug_taken"
      ? ADMIN_COPY.errors[error]
      : slug !== "" && problem
        ? c.slugProblems[problem]
        : submitted && problem
          ? c.slugProblems[problem]
          : undefined;
  const formError = error && error !== "slug_reserved" && error !== "slug_taken" ? error : null;

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitted(true);
    if (!valid || pending) return;
    setError(null);
    startTransition(async () => {
      // On success the action redirects, so a result only ever comes back as an error.
      const result = await createTenant({
        name,
        slug,
        timezone,
        currency: code,
        plan_code: plan,
      });
      if (result && !result.ok) setError(result.error);
    });
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <Input
        id="new-name"
        name="name"
        label={c.name}
        hint={c.nameHint}
        required
        maxLength={80}
        autoComplete="off"
        value={name}
        error={submitted && !nameOk ? ADMIN_COPY.errors.invalid_input : undefined}
        onChange={(e) => {
          setName(e.target.value);
          if (!slugTouched) setSlug(slugFromName(e.target.value));
          setError(null);
        }}
      />

      <div className="space-y-1.5">
        <Input
          id="new-slug"
          name="slug"
          label={c.slug}
          required
          maxLength={40}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={slug}
          error={slugError}
          hint={slugError ? undefined : problem === null ? undefined : c.slugHint}
          className="font-mono"
          onChange={(e) => {
            setSlug(e.target.value);
            setSlugTouched(true);
            setError(null);
          }}
        />
        {/* Live format feedback: text, announced politely, never colour alone. */}
        <p role="status" className="text-body-sm font-medium text-success-ink">
          {problem === null && !slugError ? (
            <>
              <span aria-hidden="true">✓ </span>
              {c.slugOk(slug)}
            </>
          ) : null}
        </p>
      </div>

      <SelectField
        id="new-timezone"
        name="timezone"
        label={c.timezone}
        required
        value={timezone}
        onChange={(e) => setTimezone(e.target.value)}
      >
        {timezones.map((z) => (
          <option key={z} value={z}>
            {z}
          </option>
        ))}
      </SelectField>

      <div>
        <Input
          id="new-currency"
          name="currency"
          label={c.currency}
          hint={currency.trim() !== "" && !currencyOk ? undefined : c.currencyHint}
          error={currency.trim() !== "" && !currencyOk ? c.currencyInvalid : undefined}
          list={listId}
          required
          maxLength={3}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          value={currency}
          onChange={(e) => {
            setCurrency(e.target.value);
            setError(null);
          }}
          className="max-w-xs font-mono uppercase"
        />
        <datalist id={listId}>
          {ISO_4217_CODES.map((iso) => (
            <option key={iso} value={iso} />
          ))}
        </datalist>
      </div>

      <SelectField
        id="new-plan"
        name="plan_code"
        label={c.plan}
        hint={c.planHint}
        required
        value={plan}
        error={submitted && plan === "" ? c.planRequired : undefined}
        onChange={(e) => {
          setPlan(e.target.value);
          setError(null);
        }}
      >
        <option value="" disabled>
          {c.planPlaceholder}
        </option>
        {PLAN_CODES.map((p) => (
          <option key={p} value={p}>
            {PLAN_NAMES[p]}
          </option>
        ))}
      </SelectField>

      {formError ? <AdminError error={formError} next="/admin/tenants/new" /> : null}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={pending}>
          {pending ? c.pending : c.submit}
        </Button>
        <Link href="/admin" className={buttonClasses({ variant: "ghost", size: "md" })}>
          {c.cancel}
        </Link>
      </div>
    </form>
  );
}
