"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, useTransition } from "react";
import type { MoneyDisplayInput, TenantMoneyFormat } from "@repo/shared";
import { updateMoneyDisplayAction } from "@/app/r/[tenant]/manage/settings/actions";
import { SETTINGS_COPY as C, settingsErrorText } from "@/lib/copy/manage-settings";
import { previewMoneyDisplay } from "@/lib/domain/money-display-preview";
import { Button, Card, Input, Label } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "../FormNotice";
import { selectClass } from "../staff/select-class";

const NBSP = "\u00a0";

/**
 * Money display (spec 006 AC 8): symbol, position, space and separators, with a live preview made by the same
 * formatter as every price. The currency is shown, read-only: only the platform admin changes it.
 */
export function MoneyForm({ slug, money }: { slug: string; money: TenantMoneyFormat }) {
  const router = useRouter();
  const uid = useId();
  const [symbol, setSymbol] = useState(money.currency_symbol);
  const [position, setPosition] = useState<MoneyDisplayInput["position"]>(money.symbol_position);
  const [space, setSpace] = useState(money.symbol_space);
  const [decimal, setDecimal] = useState<MoneyDisplayInput["decimal_separator"]>(
    money.decimal_separator,
  );
  const [thousands, setThousands] = useState<MoneyDisplayInput["thousands_separator"]>(
    money.thousands_separator,
  );
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [pending, start] = useTransition();
  const [symbolError, setSymbolError] = useState(false);
  useEffect(() => {
    if (symbolError) document.getElementById(`${uid}-symbol`)?.focus();
  }, [symbolError, uid]);
  const same = decimal === thousands;
  const proposed: MoneyDisplayInput = {
    symbol: symbol.trim(),
    position,
    space,
    decimal_separator: decimal,
    thousands_separator: thousands,
  };
  const preview = useMemo(
    () => previewMoneyDisplay(proposed, money.currency),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [symbol, position, space, decimal, thousands, money.currency],
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    if (proposed.symbol === "") {
      setSymbolError(true);
      setResult(notice("error", C.money.symbolRequired));
      return;
    }
    setSymbolError(false);
    if (same) {
      setResult(notice("error", C.money.sameSeparators));
      return;
    }
    start(async () => {
      const res = await updateMoneyDisplayAction(slug, proposed);
      if (res.ok) {
        setResult(notice("ok", C.money.saved));
        router.refresh();
        return;
      }
      if (res.error === "invalid_input" && res.detail === "symbol") setSymbolError(true);
      setResult(notice("error", settingsErrorText(res.error, res)));
      if (res.error === "reauth_required" || res.error === "signed_out") router.refresh();
    });
  }

  return (
    <Card as="section" aria-labelledby={`${uid}-title`} className="space-y-4">
      <div className="space-y-1">
        <h2 id={`${uid}-title`} className="text-heading font-semibold text-ink">
          {C.money.title}
        </h2>
        <p className="text-body text-ink-muted">{C.money.intro}</p>
      </div>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div>
          <p className="text-body-sm font-medium text-ink">{C.money.currency}</p>
          <p className="text-body text-ink">{money.currency}</p>
          <p className="text-body-sm text-ink-muted">{C.money.currencyNote}</p>
        </div>
        <Input
          id={`${uid}-symbol`}
          label={C.money.symbol}
          value={symbol}
          onChange={(e) => setSymbol(e.target.value)}
          maxLength={8}
          required
          error={symbolError ? C.money.symbolRequired : undefined}
        />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-position`}>{C.money.position}</Label>
          <select
            id={`${uid}-position`}
            value={position}
            onChange={(e) => setPosition(e.target.value as typeof position)}
            className={selectClass}
          >
            <option value="prefix">{C.money.before}</option>
            <option value="suffix">{C.money.after}</option>
          </select>
        </div>
        <label className="flex min-h-11 items-center gap-3 self-end text-body text-ink">
          <input
            type="checkbox"
            className="size-6 accent-brand"
            checked={space}
            onChange={(e) => setSpace(e.target.checked)}
          />
          {C.money.space}
        </label>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-decimal`}>{C.money.decimal}</Label>
          <select
            id={`${uid}-decimal`}
            value={decimal}
            onChange={(e) => setDecimal(e.target.value as typeof decimal)}
            aria-describedby={same ? `${uid}-same` : undefined}
            className={selectClass}
          >
            <option value=",">{C.money.comma}</option>
            <option value=".">{C.money.dot}</option>
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${uid}-thousands`}>{C.money.thousands}</Label>
          <select
            id={`${uid}-thousands`}
            value={thousands}
            onChange={(e) => setThousands(e.target.value as typeof thousands)}
            aria-describedby={same ? `${uid}-same` : undefined}
            className={selectClass}
          >
            <option value=".">{C.money.dot}</option>
            <option value=",">{C.money.comma}</option>
            <option value={NBSP}>{C.money.thin}</option>
            <option value="">{C.money.none}</option>
          </select>
        </div>
        {same ? (
          <p id={`${uid}-same`} className="text-body-sm font-medium text-danger-ink sm:col-span-2">
            <span aria-hidden="true">! </span>
            {C.money.sameSeparators}
          </p>
        ) : null}
        <div className="sm:col-span-2">
          <p className="text-body-sm font-medium text-ink">{C.money.preview}</p>
          <ul
            aria-label={C.money.preview}
            className="mt-1 flex flex-wrap gap-x-6 gap-y-1 rounded-lg bg-surface-sunken px-4 py-3 font-mono text-price text-ink tabular-nums"
          >
            {preview.map((line) => (
              <li key={line.minor} data-testid="money-preview">
                {line.text}
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-3 sm:col-span-2">
          <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
          <Button type="submit" loading={pending}>
            {pending ? C.money.saving : C.money.save}
          </Button>
        </div>
      </form>
    </Card>
  );
}
