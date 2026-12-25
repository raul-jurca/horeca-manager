import Link from "next/link";
import { PLAN_NAMES, type AdminTenantRow } from "@repo/shared";
import { moneyFormatSummary } from "@/lib/admin/format-summary";
import { formatAdminDate } from "@/lib/admin/format-date";
import { ADMIN_COPY } from "@/lib/copy/admin";
import { AlertIcon, Badge, CheckIcon, Card, ClockIcon, type BadgeTone } from "@/components/ui";
import type { ReactNode } from "react";

/** Owner state as text, an icon and a tone: never colour alone. */
const OWNER_BADGE: Record<AdminTenantRow["owner_state"], { tone: BadgeTone; icon: ReactNode }> = {
  has_owner: { tone: "success", icon: <CheckIcon size={14} aria-hidden="true" /> },
  invite_open: { tone: "info", icon: <ClockIcon size={14} aria-hidden="true" /> },
  no_owner: { tone: "warning", icon: <AlertIcon size={14} aria-hidden="true" /> },
};

/** The restaurants as a list of cards: readable on a phone and a tablet, one link per restaurant. */
export function TenantList({
  tenants,
  search = "",
}: {
  tenants: AdminTenantRow[];
  search?: string;
}) {
  const c = ADMIN_COPY.tenants;
  if (tenants.length === 0) {
    return <p className="text-body text-ink-muted">{search ? c.noResults(search) : c.empty}</p>;
  }
  return (
    <ul className="grid gap-3">
      {tenants.map((t) => (
        <li key={t.id}>
          <Card
            as="article"
            aria-labelledby={`tenant-${t.id}`}
            className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-1">
              <h2
                id={`tenant-${t.id}`}
                className="flex flex-wrap items-center gap-2 text-heading font-semibold text-ink"
              >
                {t.name}
                {t.is_demo ? <Badge tone="info">{c.demo}</Badge> : null}
              </h2>
              <dl className="flex flex-wrap gap-x-5 gap-y-1 text-body-sm text-ink-muted">
                <div className="flex gap-1.5">
                  <dt>{c.columns.slug}:</dt>
                  <dd className="font-mono text-ink">{t.slug}</dd>
                </div>
                <div className="flex gap-1.5">
                  <dt>{c.columns.timezone}:</dt>
                  <dd className="text-ink">{t.timezone}</dd>
                </div>
                <div className="flex gap-1.5">
                  <dt>{c.columns.plan}:</dt>
                  <dd className="text-ink">{PLAN_NAMES[t.plan_code]}</dd>
                </div>
                <div className="flex items-center gap-1.5">
                  <dt>{c.columns2.owner}:</dt>
                  <dd>
                    <Badge
                      tone={OWNER_BADGE[t.owner_state].tone}
                      icon={OWNER_BADGE[t.owner_state].icon}
                    >
                      {c.ownerState[t.owner_state]}
                    </Badge>
                  </dd>
                </div>
                <div className="flex gap-1.5">
                  <dt>{c.columns2.created}:</dt>
                  <dd className="text-ink">
                    <time dateTime={t.created_at}>{formatAdminDate(t.created_at)}</time>
                  </dd>
                </div>
                <div className="flex gap-1.5">
                  <dt>{c.columns.format}:</dt>
                  <dd className="font-mono whitespace-nowrap text-ink tabular-nums">
                    {moneyFormatSummary(t)}
                  </dd>
                </div>
              </dl>
            </div>
            <Link
              href={`/admin/tenants/${t.id}`}
              aria-label={c.open(t.name)}
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-pill border border-line-strong bg-surface px-4 text-body-sm font-medium text-ink hover:bg-surface-sunken focus-ring"
            >
              {c.details}
            </Link>
          </Card>
        </li>
      ))}
    </ul>
  );
}
