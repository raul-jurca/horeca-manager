import type { TenantMoneyFormat } from "@repo/shared";
import { moneyFormatSummary } from "@/lib/admin/format-summary";
import { ADMIN_COPY } from "@/lib/copy/admin";

function separatorName(value: string): string {
  return ADMIN_COPY.format.separatorNames[value] ?? value;
}

/** The whole money format, read only. */
export function MoneyFormatDetails({ format }: { format: TenantMoneyFormat }) {
  const c = ADMIN_COPY.format;
  const rows: [string, string][] = [
    [c.currency, format.currency],
    [c.symbol, format.currency_symbol],
    [c.position, format.symbol_position === "prefix" ? c.prefix : c.suffix],
    [c.space, format.symbol_space ? c.yes : c.no],
    [c.decimal, separatorName(format.decimal_separator)],
    [c.thousands, separatorName(format.thousands_separator)],
  ];
  return (
    <section aria-labelledby="format-heading" className="space-y-3">
      <h2 id="format-heading" className="text-heading font-semibold text-ink">
        {c.heading}
      </h2>
      <p className="text-body-sm text-ink-muted">{c.readOnlyNote}</p>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        {rows.map(([term, value]) => (
          <div key={term}>
            <dt className="text-body-sm text-ink-muted">{term}</dt>
            <dd className="text-body font-medium text-ink">{value}</dd>
          </div>
        ))}
        <div>
          <dt className="text-body-sm text-ink-muted">{c.example}</dt>
          <dd className="font-mono text-price whitespace-nowrap text-ink tabular-nums">
            {moneyFormatSummary(format)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
