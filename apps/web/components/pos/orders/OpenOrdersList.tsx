"use client";

import Link from "next/link";
import { useCallback, useId, useRef, useState } from "react";
import { getOpenOrdersAction } from "@/app/r/[tenant]/pos/bill-actions";
import { AlertIcon, Badge, CheckIcon, SearchIcon, cn, type BadgeTone } from "@/components/ui";
import { ORDERS_COPY, posCopy } from "@/lib/copy/pos";
import {
  ORDER_FILTERS,
  ORDER_STATE_LABELS,
  matchesFilter,
  matchesOrderSearch,
  type OrderFilter,
  type OrderState,
} from "@/lib/domain/order-state";
import { formatElapsed } from "@/lib/format/duration";
import { formatMoney } from "@/lib/format/money";
import { posError } from "@/lib/pos/errors";
import type { OpenOrdersSnapshot } from "@/lib/pos/types";
import { clockOffset, elapsedSince } from "@/lib/realtime/clock";
import { useTenantChannel } from "@/lib/realtime/use-tenant-channel";
import { useNow } from "../use-now";

const STATE_TONE: Record<OrderState, BadgeTone> = {
  ready: "success",
  bill_requested: "accent",
  preparing: "info",
  sent: "info",
  served: "neutral",
  no_items: "neutral",
  not_sent: "neutral",
};

/**
 * `/pos/orders` (spec 003 amendment 2): every open order with its state as text, filter chips with
 * counts, search, and live updates. Every event reloads the snapshot; totals are never patched.
 */
export function OpenOrdersList({
  slug,
  initial,
  tablesHref,
}: {
  slug: string;
  initial: OpenOrdersSnapshot;
  tablesHref: string;
}) {
  const searchId = useId();
  const [snapshot, setSnapshot] = useState(initial);
  const [filter, setFilter] = useState<OrderFilter>("all");
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const now = useNow();
  const [offset, setOffset] = useState(() => clockOffset(initial.serverTime, Date.now()));

  const reloads = useRef<Promise<void>>(Promise.resolve());
  const reload = useCallback((): Promise<void> => {
    const load = async () => {
      try {
        const res = await getOpenOrdersAction(slug);
        if (!res.ok) {
          setError(ORDERS_COPY.refreshFailed);
          return;
        }
        setSnapshot(res.data);
        setOffset(clockOffset(res.data.serverTime, Date.now()));
        setError(null);
      } catch {
        setError(posError("internal").message);
      }
    };
    const next = reloads.current.then(load);
    reloads.current = next;
    return next;
  }, [slug]);

  const status = useTenantChannel({
    tenantId: snapshot.tenantId,
    onChange: reload,
    onSubscribed: reload,
  });

  const { format } = snapshot;
  const rows = snapshot.orders.filter(
    (o) =>
      matchesFilter(filter, o.state) &&
      matchesOrderSearch(query, { number: o.number, tableLabel: o.tableLabel }),
  );

  return (
    <section aria-label={ORDERS_COPY.title} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <p data-testid="orders-header" className="tn text-body text-ink-muted">
          {ORDERS_COPY.header(snapshot.openCount, formatMoney(snapshot.openTotalMinor, format))}
        </p>
        <div className="ml-auto" role="status">
          {status === "live" ? (
            <Badge tone="success" icon={<CheckIcon size={14} />}>
              {posCopy.live}
            </Badge>
          ) : (
            <Badge tone="warning" icon={<AlertIcon size={14} />}>
              {status === "connecting" ? posCopy.connecting : posCopy.offline}
            </Badge>
          )}
        </div>
      </div>

      <div className="relative">
        <label htmlFor={searchId} className="sr-only">
          {ORDERS_COPY.searchLabel}
        </label>
        <SearchIcon
          size={18}
          className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-subtle"
        />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={ORDERS_COPY.searchPlaceholder}
          className="min-h-12 w-full rounded-field border border-line-strong bg-surface pr-4 pl-11 text-base text-ink placeholder:text-ink-subtle focus-ring [--focus-gap:var(--hm-canvas)]"
        />
      </div>

      <div
        role="group"
        aria-label={ORDERS_COPY.filtersLabel}
        className="-mx-1 flex gap-2 overflow-x-auto px-1 py-1"
      >
        {ORDER_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-pill border px-4 text-body font-medium focus-ring",
              filter === f
                ? "border-ink bg-ink text-canvas"
                : "border-line-strong bg-surface text-ink hover:bg-surface-sunken",
            )}
          >
            {ORDERS_COPY.filters[f]}
            <span className="tn font-mono">{snapshot.counts[f]}</span>
          </button>
        ))}
      </div>

      {error ? (
        <p role="alert" className="text-body font-medium text-danger-ink">
          <span aria-hidden="true">! </span>
          {error}
        </p>
      ) : null}

      {snapshot.orders.length === 0 ? (
        <p
          role="status"
          className="rounded-card border border-line bg-surface p-6 text-body text-ink-muted"
        >
          {ORDERS_COPY.empty}
        </p>
      ) : rows.length === 0 ? (
        <p
          role="status"
          className="rounded-card border border-line bg-surface p-6 text-body text-ink-muted"
        >
          {ORDERS_COPY.noMatch}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <div
            aria-hidden="true"
            className="hidden grid-cols-[9rem_minmax(0,1fr)_7rem_8.5rem_5rem_7rem] gap-3 px-4 text-body-sm font-medium text-ink-muted md:grid"
          >
            <span>{ORDERS_COPY.columns.order}</span>
            <span>{ORDERS_COPY.columns.items}</span>
            <span>{ORDERS_COPY.columns.waiter}</span>
            <span>{ORDERS_COPY.columns.state}</span>
            <span>{ORDERS_COPY.columns.waiting}</span>
            <span className="text-right">{ORDERS_COPY.columns.total}</span>
          </div>
          <ul className="flex flex-col gap-2">
            {rows.map((o) => (
              <li key={o.id}>
                <Link
                  href={`${tablesHref}/${o.tableId}`}
                  data-testid="open-order"
                  className="flex min-h-14 flex-col gap-1 rounded-card border border-line bg-surface p-4 text-ink focus-ring [--focus-gap:var(--hm-canvas)] hover:bg-surface-sunken md:grid md:grid-cols-[9rem_minmax(0,1fr)_7rem_8.5rem_5rem_7rem] md:items-center md:gap-3"
                >
                  <span className="flex flex-col">
                    <span className="tn font-mono text-body font-medium">
                      {ORDERS_COPY.orderLabel(o.tableLabel, o.number)}
                    </span>
                    <span className="text-body-sm text-ink-muted">
                      {ORDERS_COPY.opened(
                        new Intl.DateTimeFormat("en-GB", {
                          timeStyle: "short",
                          hour12: false,
                        }).format(new Date(o.openedAt)),
                      )}
                    </span>
                  </span>
                  <span className="min-w-0 truncate text-body">
                    {ORDERS_COPY.summary(o.summary)}
                  </span>
                  <span className="text-body-sm text-ink-muted">{o.openerName}</span>
                  <span>
                    <Badge tone={STATE_TONE[o.state]}>{ORDER_STATE_LABELS[o.state]}</Badge>
                  </span>
                  <span className="tn font-mono text-body-sm text-ink-muted">
                    {o.waitingSince === null || now === 0
                      ? ORDERS_COPY.nothingWaiting
                      : formatElapsed(elapsedSince(o.waitingSince, offset, now))}
                  </span>
                  <span className="tn font-mono text-price md:text-right">
                    {formatMoney(o.totalMinor, format)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
