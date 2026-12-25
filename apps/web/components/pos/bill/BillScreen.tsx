"use client";

import type { Payment, TenantRole } from "@repo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  clearSplit,
  closeOrder,
  getBillAction,
  recordPayment,
  setSplit,
  voidPayment,
} from "@/app/r/[tenant]/pos/bill-actions";
import { AlertIcon, Badge, Button, CheckIcon, ClockIcon, buttonClasses, cn } from "@/components/ui";
import { ACTIVITY_COPY } from "@/lib/copy/manage-activity";
import { canViewActivity } from "@/lib/domain/activity/access";
import { BILL_COPY, billErrorText, closeReasonsText } from "@/lib/copy/pos";
import {
  MAX_PARTS,
  MIN_PARTS,
  canClearSplit,
  canSplit,
  isActivePayment,
  itemPaymentAmount,
  linePaidState,
  unpaidUnits,
  type ItemSelection,
} from "@/lib/domain/bill";
import { formatMoney } from "@/lib/format/money";
import { posError } from "@/lib/pos/errors";
import type { BillView, PosActionResult } from "@/lib/pos/types";
import { useTenantChannel } from "@/lib/realtime/use-tenant-channel";
import { roleMayWrite } from "../order-rules";
import { PaymentForm } from "./PaymentForm";
import { VoidPaymentDialog } from "./VoidPaymentDialog";

type Mode = "rest" | "split" | "items";

/**
 * The bill of one table (spec 003 AC 21-26, amendments 4 and 5). The server renders the first view;
 * every write is a Server Action followed by a reload with `getBillAction`, and the tenant channel
 * triggers the same reload. Amounts shown are the server's: the item amount and the part amounts come
 * from the domain functions over the loaded data, and the server recomputes them under a lock.
 * When the order is no longer open (closed on another device), the waiter goes back to the map.
 */
export function BillScreen({
  slug,
  initial,
  role,
  mapHref,
  orderHref,
  historyHref = null,
}: {
  slug: string;
  initial: BillView;
  role: TenantRole;
  mapHref: string;
  orderHref: string;
  /** The order's history in Admin (spec 006 amendment 1 AC 8); the page passes it to owners and managers only. */
  historyHref?: string | null;
}) {
  const router = useRouter();
  const tableId = initial.table.id;
  const [bill, setBill] = useState(initial);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>("rest");
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [partCount, setPartCount] = useState(2);
  const [partChosen, setPartChosen] = useState<number | null>(null);
  const [voidTarget, setVoidTarget] = useState<Payment | null>(null);
  const latest = useRef(initial);
  const working = useRef(false);

  const reloads = useRef<Promise<void>>(Promise.resolve());
  const reload = useCallback((): Promise<void> => {
    const load = async () => {
      try {
        const res = await getBillAction(slug, tableId);
        if (!res.ok) {
          setMessage(res.error.message);
          return;
        }
        if (res.data === null) {
          // The order is no longer open: closed (or cancelled) on another device.
          router.push(mapHref);
          return;
        }
        latest.current = res.data;
        setBill(res.data);
      } catch {
        setMessage(posError("internal").message);
      }
    };
    const next = reloads.current.then(load);
    reloads.current = next;
    return next;
  }, [slug, tableId, router, mapHref]);

  const status = useTenantChannel({
    tenantId: bill.tenantId,
    onChange: reload,
    onSubscribed: reload,
  });

  const { format, order, lines, payments, summary } = bill;
  const money = useCallback((m: number) => formatMoney(m, format), [format]);
  const canWrite = roleMayWrite(role);
  const canVoid = role === "owner" || role === "manager";
  const split = bill.splitParts;
  const effectiveMode: Mode = split ? "split" : mode;
  const balance = summary.balanceMinor;

  const paidUnits = useMemo(() => new Map(Object.entries(summary.paidUnits)), [summary.paidUnits]);
  // A selection never goes past what is still unpaid, even after a refresh.
  const selection: ItemSelection[] = lines
    .map((l) => ({
      order_line_id: l.id,
      quantity: Math.min(picked[l.id] ?? 0, unpaidUnits(l, paidUnits.get(l.id) ?? 0)),
    }))
    .filter((s) => s.quantity > 0);
  const itemAmount = itemPaymentAmount(lines, paidUnits, selection);

  /** Run one write at a time; reload after it either way. Resolves to an error text, null on success, or undefined when skipped. */
  async function act<T>(
    op: () => Promise<PosActionResult<T>>,
    onError?: (code: string) => string | null,
  ) {
    if (working.current) return undefined; // skipped: another write is in flight
    working.current = true;
    setBusy(true);
    setMessage(null);
    let text: string | null = null;
    try {
      const res = await op();
      if (!res.ok) {
        text = onError?.(res.error.code) ?? billErrorText(res.error, money);
      }
      // After a failure too: the screen may be out of date (a part paid, the split changed).
      await reload();
    } catch {
      text = posError("internal").message;
    } finally {
      working.current = false;
      setBusy(false);
    }
    setMessage(text);
    return text;
  }

  const pay = (
    base:
      | { kind: "amount"; amount_minor: number }
      | { kind: "items"; lines: ItemSelection[] }
      | { kind: "equal_part"; split_seq: number; split_part: number; amount_minor: number },
    p: { method: Payment["method"]; tipMinor: number },
  ) =>
    act(() =>
      recordPayment(slug, {
        ...base,
        order_id: order.id,
        method: p.method,
        tip_minor: p.tipMinor,
        client_key: crypto.randomUUID(),
      }),
    ).then((text) => {
      if (text === null) {
        setPicked({});
        setPartChosen(null);
      }
    });

  const closeNow = () =>
    void act(() =>
      closeOrder(slug, { order_id: order.id, expected_version: latest.current.order.version }),
    ).then((text) => {
      if (text === null) router.push(mapHref);
    });

  const confirmVoid = async (payment: Payment, reason: string) => {
    const text = await act(() => voidPayment(slug, { payment_id: payment.id, reason }));
    return text === undefined ? BILL_COPY.busyTryAgain : text;
  };

  const splitFinished =
    split === null &&
    balance > 0 &&
    payments.some(
      (p) => p.kind === "equal_part" && isActivePayment(p) && p.split_seq === order.split_seq,
    );

  const chosenPart = split?.find((p) => p.part === partChosen && !p.paid) ?? null;
  const anyPartPaid = split ? split.some((p) => p.paid) : false;
  const clearAllowed =
    split !== null &&
    order.split_parts !== null &&
    canClearSplit({ parts: order.split_parts, seq: order.split_seq }, payments);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={orderHref} className={buttonClasses({ variant: "outline", size: "sm" })}>
          <span aria-hidden="true">←</span> {BILL_COPY.backToOrder}
        </Link>
        <h1 className="text-title font-semibold text-ink">
          {BILL_COPY.title} · {BILL_COPY.forTable(bill.table.label)}
        </h1>
        <span data-testid="bill-number" className="font-mono text-body text-ink-muted tn">
          #{order.number}
        </span>
        {/* the page passes the link to owner and manager only; the role is checked again here */}
        {historyHref && canViewActivity(role) ? (
          // A plain anchor: this enters /manage, and the manage token is handled on a top-level load (plan U16).
          <a
            href={historyHref}
            aria-label={ACTIVITY_COPY.bill.linkLabel}
            className={buttonClasses({ variant: "outline", size: "sm" })}
          >
            <ClockIcon size={16} aria-hidden="true" />
            {ACTIVITY_COPY.bill.link}
          </a>
        ) : null}
        <div className="ml-auto" role="status">
          {status === "live" ? (
            <Badge tone="success" icon={<CheckIcon size={14} />}>
              {BILL_COPY.live}
            </Badge>
          ) : (
            <Badge tone="warning" icon={<AlertIcon size={14} />}>
              {status === "connecting" ? BILL_COPY.connecting : BILL_COPY.offline}
            </Badge>
          )}
        </div>
      </div>

      {message ? (
        <p role="alert" className="text-body font-medium text-danger-ink">
          <span aria-hidden="true">! </span>
          {message}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex flex-col gap-4">
          <section
            aria-label={BILL_COPY.linesTitle}
            className="rounded-card border border-line bg-surface p-4"
          >
            <h2 className="mb-2 text-heading font-semibold text-ink">{BILL_COPY.linesTitle}</h2>
            {lines.length === 0 ? (
              <p className="text-body text-ink-muted">{BILL_COPY.noLines}</p>
            ) : (
              <ul className="divide-y divide-line">
                {lines.map((l) => {
                  const paid = paidUnits.get(l.id) ?? 0;
                  const state = linePaidState(l.quantity, paid);
                  const open = unpaidUnits(l, paid);
                  const count = picked[l.id] ?? 0;
                  const selectable = canWrite && effectiveMode === "items" && open > 0;
                  return (
                    <li
                      key={l.id}
                      className="flex flex-wrap items-center gap-3 py-2"
                      data-testid="bill-line"
                    >
                      <span className="min-w-0 flex-1 text-body text-ink">
                        <span className="tn font-mono">{l.quantity} ×</span> {l.name}
                        {state === "paid" ? (
                          <Badge tone="success" icon={<CheckIcon size={14} />} className="ml-2">
                            {BILL_COPY.paidLine}
                          </Badge>
                        ) : state === "partly_paid" ? (
                          <Badge tone="info" className="ml-2">
                            {BILL_COPY.unitsPaid(paid, l.quantity)}
                          </Badge>
                        ) : null}
                      </span>
                      <span className="tn font-mono text-price text-ink">
                        {formatMoney(l.unit_price_minor * l.quantity, format, l.currency)}
                      </span>
                      {selectable ? (
                        <span
                          role="group"
                          aria-label={BILL_COPY.itemUnits(l.name)}
                          className="flex items-center gap-1"
                        >
                          <button
                            type="button"
                            aria-label={BILL_COPY.fewerUnits(l.name)}
                            disabled={count <= 0 || busy}
                            onClick={() =>
                              setPicked((p) => ({ ...p, [l.id]: Math.max(0, count - 1) }))
                            }
                            className="inline-flex size-11 items-center justify-center rounded-pill border border-line-strong bg-surface text-body font-semibold text-ink focus-ring [--focus-gap:var(--hm-surface)] disabled:opacity-50"
                          >
                            −
                          </button>
                          <output
                            className="tn min-w-8 text-center font-mono text-body text-ink"
                            aria-label={BILL_COPY.unitsOutput(l.name, count, open)}
                          >
                            {count}
                          </output>
                          <button
                            type="button"
                            aria-label={BILL_COPY.moreUnits(l.name)}
                            disabled={count >= open || busy}
                            onClick={() =>
                              setPicked((p) => ({ ...p, [l.id]: Math.min(open, count + 1) }))
                            }
                            className="inline-flex size-11 items-center justify-center rounded-pill border border-line-strong bg-surface text-body font-semibold text-ink focus-ring [--focus-gap:var(--hm-surface)] disabled:opacity-50"
                          >
                            +
                          </button>
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section
            aria-label={BILL_COPY.paymentsTitle}
            className="rounded-card border border-line bg-surface p-4"
          >
            <h2 className="mb-2 text-heading font-semibold text-ink">{BILL_COPY.paymentsTitle}</h2>
            {payments.length === 0 ? (
              <p className="text-body text-ink-muted">{BILL_COPY.noPayments}</p>
            ) : (
              <ul className="divide-y divide-line">
                {payments.map((p) => {
                  const active = isActivePayment(p);
                  return (
                    <li
                      key={p.id}
                      className="flex flex-wrap items-center gap-3 py-2"
                      data-testid="bill-payment"
                    >
                      <span
                        className={cn(
                          "min-w-0 flex-1 text-body",
                          active ? "text-ink" : "text-ink-subtle line-through",
                        )}
                      >
                        {BILL_COPY.methods[p.method]} · {BILL_COPY.paymentKinds[p.kind]}
                        {p.split_part ? ` · ${BILL_COPY.partTitle(p.split_part)}` : ""}
                        {p.tip_minor > 0 ? ` · ${BILL_COPY.tipShown(money(p.tip_minor))}` : ""}
                      </span>
                      <span className={cn("tn font-mono text-price", !active && "line-through")}>
                        {money(p.amount_minor)}
                      </span>
                      {!active ? (
                        <Badge tone="danger" icon={<AlertIcon size={14} />}>
                          {BILL_COPY.voided}
                          {p.void_reason ? `: ${p.void_reason}` : ""}
                        </Badge>
                      ) : canVoid ? (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          onClick={() => setVoidTarget(p)}
                        >
                          {BILL_COPY.voidPayment}
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <aside
          aria-label={BILL_COPY.title}
          className="flex flex-col gap-4 lg:sticky lg:top-4 lg:self-start"
        >
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-card border border-line bg-surface p-4">
            <dt className="text-body text-ink-muted">{BILL_COPY.total}</dt>
            <dd className="tn text-right font-mono text-price text-ink" data-testid="bill-total">
              {money(summary.totalMinor)}
            </dd>
            <dt className="text-body text-ink-muted">{BILL_COPY.paid}</dt>
            <dd className="tn text-right font-mono text-price text-ink" data-testid="bill-paid">
              {money(summary.paidMinor)}
            </dd>
            {summary.tipsMinor > 0 ? (
              <>
                <dt className="text-body text-ink-muted">{BILL_COPY.tips}</dt>
                <dd className="tn text-right font-mono text-price text-ink">
                  {money(summary.tipsMinor)}
                </dd>
              </>
            ) : null}
            <dt className="border-t border-line pt-1 text-heading font-semibold text-ink">
              {BILL_COPY.balance}
            </dt>
            <dd
              className="tn border-t border-line pt-1 text-right font-mono text-heading font-semibold text-ink"
              data-testid="bill-balance"
            >
              {money(balance)}
            </dd>
          </dl>

          {!canWrite ? (
            <p className="rounded-card border border-line bg-surface p-4 text-body text-ink-muted">
              {BILL_COPY.readOnly}
            </p>
          ) : (
            <section className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4">
              {splitFinished ? (
                <p role="status" className="text-body font-medium text-ink">
                  {BILL_COPY.splitFinished(money(balance))}
                </p>
              ) : null}

              {split === null ? (
                <div
                  role="group"
                  aria-label={BILL_COPY.modeLabel}
                  className="grid grid-cols-3 gap-2"
                >
                  {(["rest", "split", "items"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={effectiveMode === m}
                      onClick={() => setMode(m)}
                      className={cn(
                        "inline-flex min-h-11 items-center justify-center rounded-pill border px-2 text-body-sm font-medium focus-ring [--focus-gap:var(--hm-surface)]",
                        effectiveMode === m
                          ? "border-ink bg-ink text-canvas"
                          : "border-line-strong bg-surface text-ink hover:bg-surface-sunken",
                      )}
                    >
                      {BILL_COPY.modes[m]}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-body-sm text-ink-muted">{BILL_COPY.splitLocked}</p>
              )}

              {balance <= 0 ? (
                <p className="text-body text-ink-muted">{BILL_COPY.nothingToPay}</p>
              ) : effectiveMode === "rest" ? (
                <PaymentForm
                  key="rest"
                  amountMinor={balance}
                  format={format}
                  busy={busy}
                  onPay={(p) => void pay({ kind: "amount", amount_minor: balance }, p)}
                />
              ) : effectiveMode === "items" ? (
                <div className="flex flex-col gap-3">
                  {selection.length === 0 || !itemAmount.ok ? (
                    <p className="text-body text-ink-muted">{BILL_COPY.pickItems}</p>
                  ) : (
                    <>
                      <p className="tn text-body text-ink-muted">
                        {BILL_COPY.selectedItems(selection.reduce((n, s) => n + s.quantity, 0))}
                      </p>
                      <PaymentForm
                        key="items"
                        amountMinor={itemAmount.amountMinor}
                        format={format}
                        busy={busy}
                        onPay={(p) => void pay({ kind: "items", lines: selection }, p)}
                      />
                    </>
                  )}
                </div>
              ) : split === null ? (
                <div className="flex flex-col gap-3">
                  <div
                    role="group"
                    aria-label={BILL_COPY.partsLabel}
                    className="flex items-center gap-2"
                  >
                    <button
                      type="button"
                      aria-label={BILL_COPY.fewerParts}
                      disabled={partCount <= MIN_PARTS}
                      onClick={() => setPartCount((n) => Math.max(MIN_PARTS, n - 1))}
                      className="inline-flex size-11 items-center justify-center rounded-pill border border-line-strong text-body font-semibold text-ink focus-ring [--focus-gap:var(--hm-surface)] disabled:opacity-50"
                    >
                      −
                    </button>
                    <output
                      className="tn min-w-10 text-center font-mono text-heading text-ink"
                      aria-label={BILL_COPY.partsLabel}
                    >
                      {partCount}
                    </output>
                    <button
                      type="button"
                      aria-label={BILL_COPY.moreParts}
                      disabled={partCount >= MAX_PARTS}
                      onClick={() => setPartCount((n) => Math.min(MAX_PARTS, n + 1))}
                      className="inline-flex size-11 items-center justify-center rounded-pill border border-line-strong text-body font-semibold text-ink focus-ring [--focus-gap:var(--hm-surface)] disabled:opacity-50"
                    >
                      +
                    </button>
                  </div>
                  {!canSplit(balance, partCount) ? (
                    <p className="text-body-sm text-ink-muted">{BILL_COPY.splitTooSmall}</p>
                  ) : null}
                  <Button
                    disabled={!canSplit(balance, partCount) || busy}
                    onClick={() =>
                      void act(
                        () =>
                          setSplit(slug, {
                            order_id: order.id,
                            parts: partCount,
                            expected_version: latest.current.order.version,
                          }),
                        (code) => (code === "split_active" ? BILL_COPY.splitPartPaid : null),
                      )
                    }
                  >
                    {BILL_COPY.splitInto}
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <h2 className="text-heading font-semibold text-ink">{BILL_COPY.partsTitle}</h2>
                  <ul className="flex flex-col gap-2">
                    {split.map((p) => (
                      <li
                        key={p.part}
                        data-testid="split-part"
                        className={cn(
                          "flex flex-wrap items-center gap-2 rounded-md border p-3",
                          partChosen === p.part ? "border-brand" : "border-line",
                        )}
                      >
                        <span className="text-body font-medium text-ink">
                          {BILL_COPY.partTitle(p.part)}
                        </span>
                        <span className="tn ml-auto font-mono text-price text-ink">
                          {money(p.amountMinor)}
                        </span>
                        {p.paid ? (
                          <Badge tone="success" icon={<CheckIcon size={14} />}>
                            {BILL_COPY.partPaid(BILL_COPY.methods[p.method ?? "other"])}
                          </Badge>
                        ) : (
                          <>
                            <Badge tone="neutral">{BILL_COPY.partOpen}</Badge>
                            <Button
                              size="sm"
                              variant={partChosen === p.part ? "dark" : "outline"}
                              aria-pressed={partChosen === p.part}
                              disabled={busy}
                              onClick={() => setPartChosen(partChosen === p.part ? null : p.part)}
                            >
                              {BILL_COPY.payPart(p.part)}
                            </Button>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                  {chosenPart ? (
                    <PaymentForm
                      key={`part-${order.split_seq}-${chosenPart.part}`}
                      amountMinor={chosenPart.amountMinor}
                      format={format}
                      busy={busy}
                      onPay={(p) =>
                        void pay(
                          {
                            kind: "equal_part",
                            split_seq: order.split_seq,
                            split_part: chosenPart.part,
                            amount_minor: chosenPart.amountMinor,
                          },
                          p,
                        )
                      }
                    />
                  ) : null}
                  {clearAllowed ? (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void act(() =>
                          clearSplit(slug, {
                            order_id: order.id,
                            expected_version: latest.current.order.version,
                          }),
                        )
                      }
                    >
                      {BILL_COPY.clearSplit}
                    </Button>
                  ) : anyPartPaid ? (
                    <p className="text-body-sm text-ink-muted">{BILL_COPY.splitPartPaid}</p>
                  ) : null}
                </div>
              )}

              <div className="flex flex-col gap-2 border-t border-line pt-3">
                <Button
                  size="lg"
                  disabled={!summary.close.ok || busy}
                  aria-describedby="close-reasons"
                  onClick={closeNow}
                >
                  {BILL_COPY.close}
                </Button>
                {!summary.close.ok ? (
                  <ul
                    id="close-reasons"
                    className="flex list-disc flex-col gap-1 pl-5 text-body-sm text-ink-muted"
                  >
                    {closeReasonsText(summary.close.reasons).map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </section>
          )}

          <p className="text-body-sm text-ink-muted">{BILL_COPY.fiscalHint}</p>
        </aside>
      </div>

      <VoidPaymentDialog
        payment={voidTarget}
        format={format}
        onClose={() => setVoidTarget(null)}
        onConfirm={confirmVoid}
      />
    </div>
  );
}
