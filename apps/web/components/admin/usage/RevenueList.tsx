import type { RevenueByCurrency } from "@repo/shared";
import { formatRevenue } from "@/lib/admin/format-revenue";
import { revenueEntries } from "@/lib/domain/admin-usage";

/** One line per currency, each with its ISO code; never a sum across currencies. */
export function RevenueList({ revenue, empty }: { revenue: RevenueByCurrency; empty: string }) {
  const entries = revenueEntries(revenue);
  if (entries.length === 0) return <span className="text-ink-muted">{empty}</span>;
  return (
    <ul className="space-y-0.5">
      {entries.map(([code, minor]) => (
        <li key={code} className="font-mono text-price whitespace-nowrap tabular-nums">
          {formatRevenue(minor, code)}
        </li>
      ))}
    </ul>
  );
}
