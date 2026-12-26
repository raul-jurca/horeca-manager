"use client";

import Link from "next/link";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import {
  GUEST_REQUEST_EXTRAS,
  GUEST_REQUEST_PAYMENTS,
  type GuestRequestExtra,
  type GuestRequestKind,
  type GuestRequestPayment,
  type GuestRequestStatusRow,
} from "@repo/shared";
import { cancelGuestRequest, createGuestRequest } from "@/app/r/[tenant]/t/actions";
import {
  BellIcon,
  Button,
  CheckIcon,
  ClockIcon,
  ListIcon,
  Notice,
  ReceiptIcon,
  Switch,
  buttonClasses,
  cn,
} from "@/components/ui";
import {
  EXTRA_LABELS,
  PAYMENT_LABELS,
  extrasList,
  guestRequestCopy as copy,
} from "@/lib/copy/guest-request";
import { clockIn, guestRequestViews, isIdle, type KindView } from "@/lib/domain/guest-request/view";
import { useGuestRequestStatus } from "@/lib/guest-request/poll";
import { GoneView } from "./GoneView";

export type GuestRequestPageProps = {
  slug: string;
  token: string;
  initial: GuestRequestStatusRow;
  /** The restaurant's time zone, for "Done at 20:41". */
  timeZone: string;
  menuHref: string | null;
  homeHref: string;
  /** Ids of the requests this device sent and still holds the secret for (read from the httpOnly cookies on the server). */
  mineIds: string[];
};

/** "Sent" / "Taken" line: an icon and words, never colour alone (spec 008 AC 9). */
function StateLine({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p role="status" className="flex items-start gap-2 text-body font-medium text-ink">
      <span aria-hidden="true" className="mt-0.5 shrink-0">
        {icon}
      </span>
      <span>{children}</span>
    </p>
  );
}

function Block({
  id,
  icon,
  heading,
  children,
}: {
  id: string;
  icon: ReactNode;
  heading: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="space-y-4 rounded-card border border-line bg-surface px-5 py-5"
    >
      <h2 id={id} className="flex items-center gap-2 text-heading font-semibold text-ink">
        <span aria-hidden="true">{icon}</span>
        {heading}
      </h2>
      {children}
    </section>
  );
}

export function GuestRequestPage({
  slug,
  token,
  initial,
  timeZone,
  menuHref,
  homeHref,
  mineIds,
}: GuestRequestPageProps) {
  const poll = useGuestRequestStatus({ slug, token, initialData: initial });
  const status = poll.data ?? initial;
  const gone = poll.terminal === "not_found";

  const [mine, setMine] = useState<ReadonlySet<string>>(() => new Set(mineIds));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<GuestRequestKind | null>(null);
  const [, startTransition] = useTransition();

  const [payment, setPayment] = useState<GuestRequestPayment>("card");
  const [separate, setSeparate] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<GuestRequestExtra>>(new Set());

  // "Done at 20:41" shows for 10 minutes: a clock that moves, so the line goes away without a poll.
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [status]);
  const views = guestRequestViews(status.requests, nowMs);

  const closed = status.feature_enabled && !status.accepting;

  function run(
    kind: GuestRequestKind,
    action: () => ReturnType<typeof createGuestRequest> | ReturnType<typeof cancelGuestRequest>,
    after?: (data: unknown) => void,
  ) {
    setError(null);
    setBusy(kind);
    startTransition(async () => {
      try {
        const res = await action();
        if (res.ok) after?.(res.data);
        else setError(res.error.message);
      } catch {
        setError(copy.errors.internal);
      } finally {
        setBusy(null);
        poll.refresh();
      }
    });
  }

  function send(input: Record<string, unknown>, kind: GuestRequestKind, after?: () => void) {
    run(
      kind,
      () => createGuestRequest(slug, { token, kind, ...input }),
      (data) => {
        const created = data as { request_id: string; mine: boolean };
        if (created.mine) setMine((m) => new Set(m).add(created.request_id));
        after?.();
      },
    );
  }

  function cancel(kind: GuestRequestKind) {
    run(kind, () => cancelGuestRequest(slug, { token, kind }));
  }

  if (gone) return <GoneView homeHref={homeHref} />;

  const doneLine = (view: KindView) =>
    view.doneAt ? (
      <p className="flex items-center gap-2 text-body-sm text-ink-muted">
        <CheckIcon size={16} aria-hidden="true" />
        {copy.doneAt(clockIn(view.doneAt, timeZone))}
      </p>
    ) : null;

  const cancelButton = (kind: GuestRequestKind, view: KindView) =>
    view.open && mine.has(view.open.id) ? (
      <Button
        variant="outline"
        size="sm"
        loading={busy === kind}
        onClick={() => cancel(kind)}
        aria-label={`${copy.cancel}: ${copy[kind].heading}`}
      >
        {copy.cancel}
      </Button>
    ) : null;

  const call = views.call;
  const bill = views.bill;
  const extras = views.extras;
  const disabled = closed || busy !== null;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-5 pt-2 pb-12">
      {/* The restaurant name is in the public layout's header above. */}
      <header>
        <h1 className="font-serif text-[48px] leading-[52px] text-ink" data-testid="table-label">
          {copy.page.table(status.table_label)}
        </h1>
      </header>

      {!status.feature_enabled ? (
        <Notice tone="info" label="Info" title={copy.askStaff.heading} data-testid="ask-staff">
          {copy.askStaff.body}
        </Notice>
      ) : (
        <>
          {closed ? (
            <Notice tone="info" label="Closed" title={copy.closed} data-testid="closed-notice">
              {copy.closedHint}
            </Notice>
          ) : null}
          {error ? (
            <Notice tone="warning" data-testid="request-error">
              {error}
            </Notice>
          ) : null}

          <Block id="gr-call" icon={<BellIcon size={22} />} heading={copy.call.heading}>
            {call.open ? (
              <StateLine icon={<ClockIcon size={20} />}>{copy.call.sent}</StateLine>
            ) : call.taken ? (
              <StateLine icon={<BellIcon size={20} />}>{copy.call.taken}</StateLine>
            ) : (
              <Button
                size="block"
                disabled={disabled}
                loading={busy === "call"}
                onClick={() => send({}, "call")}
              >
                {copy.call.idle}
              </Button>
            )}
            {cancelButton("call", call)}
            {isIdle("call", call) ? doneLine(call) : null}
          </Block>

          <Block id="gr-bill" icon={<ReceiptIcon size={22} />} heading={copy.bill.heading}>
            {bill.open ? (
              <StateLine icon={<ClockIcon size={20} />}>
                {copy.bill.sent(bill.open.payment ?? "card", bill.open.separate === true)}
              </StateLine>
            ) : bill.taken ? (
              <StateLine icon={<BellIcon size={20} />}>
                {copy.bill.taken(bill.taken.payment ?? "card")}
              </StateLine>
            ) : (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  send({ payment, separate }, "bill");
                }}
              >
                <fieldset className="space-y-2" disabled={disabled}>
                  <legend className="mb-2 text-body-sm font-medium text-ink-muted">
                    {copy.bill.hint}
                  </legend>
                  <div className="grid grid-cols-2 gap-2">
                    {GUEST_REQUEST_PAYMENTS.map((p) => (
                      <label key={p} className="relative block">
                        <input
                          type="radio"
                          name="gr-payment"
                          value={p}
                          checked={payment === p}
                          onChange={() => setPayment(p)}
                          className="peer sr-only"
                        />
                        <span
                          className={cn(
                            "flex min-h-12 items-center justify-center gap-2 rounded-pill border border-line-strong bg-surface px-4 text-body font-medium text-ink",
                            "peer-checked:border-brand peer-checked:bg-brand peer-checked:text-on-brand",
                            "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-ink",
                            "peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
                          )}
                        >
                          {payment === p ? <CheckIcon size={18} aria-hidden="true" /> : null}
                          {PAYMENT_LABELS[p]}
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Switch
                  id="gr-separate"
                  label={copy.bill.separate}
                  checked={separate}
                  disabled={disabled}
                  onChange={(e) => setSeparate(e.target.checked)}
                  onText="Yes"
                  offText="No"
                />
                <Button type="submit" size="block" disabled={disabled} loading={busy === "bill"}>
                  {copy.bill.submit}
                </Button>
              </form>
            )}
            {cancelButton("bill", bill)}
            {isIdle("bill", bill) ? doneLine(bill) : null}
          </Block>

          <Block id="gr-extras" icon={<ListIcon size={22} />} heading={copy.extras.heading}>
            {extras.open ? (
              <StateLine icon={<ClockIcon size={20} />}>
                {copy.extras.sent(extras.open.extras)}
              </StateLine>
            ) : null}
            {extras.taken ? (
              <StateLine icon={<BellIcon size={20} />}>
                {extrasList(extras.taken.extras)}: {copy.extras.taken}
              </StateLine>
            ) : null}
            {isIdle("extras", extras) ? (
              <form
                className="space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (chosen.size === 0) return;
                  send({ extras: [...chosen] }, "extras", () => setChosen(new Set()));
                }}
              >
                <fieldset disabled={disabled}>
                  <legend className="sr-only">{copy.extras.legend}</legend>
                  <div className="flex flex-wrap gap-2">
                    {GUEST_REQUEST_EXTRAS.map((x) => {
                      const on = chosen.has(x);
                      return (
                        <button
                          key={x}
                          type="button"
                          aria-pressed={on}
                          onClick={() =>
                            setChosen((c) => {
                              const next = new Set(c);
                              if (on) next.delete(x);
                              else next.add(x);
                              return next;
                            })
                          }
                          className={cn(
                            "focus-ring inline-flex min-h-12 items-center gap-2 rounded-pill border px-4 text-body font-medium",
                            "disabled:cursor-not-allowed disabled:opacity-50",
                            on
                              ? "border-brand bg-brand text-on-brand"
                              : "border-line-strong bg-surface text-ink",
                          )}
                        >
                          {on ? <CheckIcon size={18} aria-hidden="true" /> : null}
                          {EXTRA_LABELS[x]}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <Button
                  type="submit"
                  size="block"
                  disabled={disabled || chosen.size === 0}
                  loading={busy === "extras"}
                >
                  {copy.extras.send}
                </Button>
              </form>
            ) : null}
            {cancelButton("extras", extras)}
            {isIdle("extras", extras) ? doneLine(extras) : null}
          </Block>
        </>
      )}

      {poll.error ? (
        <Notice
          tone="info"
          action={
            <Button variant="outline" size="sm" onClick={poll.refresh}>
              {copy.page.retry}
            </Button>
          }
        >
          {copy.page.pollError}
        </Notice>
      ) : null}

      <div className="mt-auto flex flex-col gap-2 pt-2">
        {menuHref ? (
          <Link
            href={menuHref}
            className={buttonClasses({ variant: "outline", size: "lg", className: "w-full" })}
          >
            {copy.page.menu}
          </Link>
        ) : null}
        {status.feature_enabled ? (
          <p className="text-center text-body-sm text-ink-muted">{copy.page.autoRefresh}</p>
        ) : null}
      </div>
    </main>
  );
}
