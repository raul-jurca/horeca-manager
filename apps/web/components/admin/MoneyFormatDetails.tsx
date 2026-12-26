import type { TenantMoneyFormat } from "@repo/shared";
import { moneyFormatSummary } from "@/lib/admin/format-summary";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { DescriptionList, type DescriptionItem } from "@/components/ui";

function separatorName(value: string): string {
  return ADMIN_COPY.format.separatorNames[value] ?? value;
}

/** The whole money format, read only, as a description list. */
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
  const items: DescriptionItem[] = [
    ...rows.map(([term, value]) => ({
      key: term,
      term,
      details: <span className="font-medium">{value}</span>,
    })),
    {
      key: c.example,
      term: c.example,
      details: (
        <span className="font-mono text-price whitespace-nowrap tabular-nums">
          {moneyFormatSummary(format)}
        </span>
      ),
    },
  ];
  return (
    <section aria-labelledby="format-heading" className="space-y-3">
      <h2 id="format-heading" className="text-heading font-semibold text-ink">
        {c.heading}
      </h2>
      <p className="text-body-sm text-ink-muted">{c.readOnlyNote}</p>
      <DescriptionList items={items} layout="inline" dense />
    </section>
  );
}
