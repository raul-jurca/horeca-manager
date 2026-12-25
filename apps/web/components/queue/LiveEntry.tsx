"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { BellIcon, CheckIcon, CloseIcon, ClockIcon, buttonClasses } from "@/components/ui";
import { formatWait, queueCopy } from "@/lib/copy/queue";
import { formatClock, liveKind } from "@/lib/domain/queue/guest";
import { clearStoredEntry, readStoredEntry } from "@/lib/queue/guest-storage";
import { useQueueLive } from "@/lib/queue/poll";
import type { LiveSnapshot } from "@/lib/queue/poll-fetch";
import { LeaveQueue } from "./LeaveQueue";
import { NotifyMe } from "./NotifyMe";

const copy = queueCopy.live;
const noSubscribe = () => () => {};

export type LiveEntryProps = {
  slug: string;
  token: string;
  initial: LiveSnapshot;
  /** The restaurant's time zone, for "Joined at 19:30". */
  timeZone: string;
  /** The menu page, or null when the restaurant has none. */
  menuHref: string | null;
  homeHref: string;
  publicKey: string | null;
};

const FINAL_TEXT: Record<string, string> = {
  seated: copy.seated,
  no_show: copy.noShow,
  left: copy.left,
  removed: copy.removed,
  expired: copy.expired,
};

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-3 last:border-b-0">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="text-right font-medium text-ink">{children}</dd>
    </div>
  );
}

export function LiveEntry({
  slug,
  token,
  initial,
  timeZone,
  menuHref,
  homeHref,
  publicKey,
}: LiveEntryProps) {
  const poll = useQueueLive({ slug, token, initialData: initial });
  const snap = poll.data ?? initial;
  const { live, estimate } = snap;
  const kind = liveKind(live.status);
  const gone = poll.terminal === "not_found";

  // Move focus to the headline when the table becomes ready while the page is open.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previous = useRef(kind);
  useEffect(() => {
    if (kind === "called" && previous.current !== "called") headingRef.current?.focus();
    previous.current = kind;
  }, [kind]);

  // A closed entry (or a link the server no longer knows) is not remembered for the join page.
  useEffect(() => {
    if (kind === "final" || gone) clearStoredEntry(slug, token);
  }, [kind, gone, slug, token]);

  const subscribed = useSyncExternalStore(
    noSubscribe,
    () => {
      const stored = readStoredEntry(slug);
      return stored?.token === token && stored.push;
    },
    () => false,
  );

  const minutes = estimate?.eta_minutes ?? null;
  const tableText = live.table_label ? copy.calledTable(live.table_label) : copy.calledNoTable;

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-5 pt-2 pb-12 text-center sm:px-8">
      {gone ? (
        <div className="space-y-3 rounded-card border border-line bg-surface p-6">
          <h1 className="font-serif text-[36px] leading-[40px] text-ink">{copy.linkGone}</h1>
          <Link href={homeHref} className={buttonClasses({ variant: "outline", size: "lg" })}>
            {copy.home}
          </Link>
        </div>
      ) : kind === "called" ? (
        <section
          role="status"
          aria-live="assertive"
          className="space-y-3 rounded-card bg-brand px-6 py-8 text-on-brand"
          data-testid="called-card"
        >
          <BellIcon size={44} className="mx-auto" />
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-serif text-[40px] leading-[44px] outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-on-brand"
          >
            {copy.calledTitle}
          </h1>
          <p className="font-serif text-[64px] leading-[68px] tabular-nums">{tableText}</p>
          <p className="text-body">{copy.calledHint}</p>
        </section>
      ) : kind === "final" ? (
        <section
          role="status"
          className="space-y-3 rounded-card border border-line bg-surface px-6 py-8"
          data-testid="final-card"
        >
          {live.status === "seated" ? (
            <CheckIcon size={36} className="mx-auto" />
          ) : (
            <CloseIcon size={36} className="mx-auto" />
          )}
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-serif text-[34px] leading-[38px] text-ink outline-none"
          >
            {FINAL_TEXT[live.status] ?? copy.expired}
          </h1>
        </section>
      ) : (
        <>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="font-serif text-[36px] leading-[40px] text-ink outline-none"
          >
            {copy.title}
          </h1>
          <div
            role="group"
            aria-label={copy.position(live.queue_position ?? 0)}
            className="mx-auto flex size-56 flex-col items-center justify-center rounded-pill border-[14px] border-line bg-surface"
          >
            <span className="text-body-sm text-ink-muted">{copy.yourPlace}</span>
            <span
              className="font-serif text-[104px] leading-[96px] text-ink tabular-nums"
              data-testid="position"
            >
              {live.queue_position}
            </span>
          </div>
          <div aria-live="polite" className="space-y-1">
            <p
              className="font-serif text-[48px] leading-[52px] text-ink tabular-nums"
              data-testid="live-estimate"
            >
              {minutes === null
                ? copy.askStaffShort
                : minutes === 0
                  ? queueCopy.card.waitNow
                  : `~${formatWait(minutes)}`}
            </p>
            <p className="text-heading text-ink-muted">{copy.ahead(live.groups_ahead ?? 0)}</p>
          </div>
        </>
      )}

      {!gone ? (
        <dl className="rounded-card border border-line bg-surface px-5 text-left text-body">
          <Fact label={copy.partyLabel}>{copy.party(live.party)}</Fact>
          <Fact label={copy.joinedLabel}>{formatClock(live.joined_at, timeZone)}</Fact>
          <Fact label={copy.statusLabel}>
            <span className="inline-flex items-center gap-1.5">
              {kind === "waiting" ? <ClockIcon size={16} /> : null}
              {kind === "called" ? <BellIcon size={16} /> : null}
              {copy.status[live.status]}
            </span>
          </Fact>
        </dl>
      ) : null}

      {kind === "waiting" ? (
        <NotifyMe slug={slug} token={token} publicKey={publicKey} subscribed={subscribed} />
      ) : null}

      {poll.error && !gone ? (
        <p role="status" className="text-body-sm text-ink-muted">
          {copy.pollError}{" "}
          <button
            type="button"
            onClick={poll.refresh}
            className="focus-ring min-h-11 font-medium text-brand-ink underline underline-offset-4"
          >
            {copy.retry}
          </button>
        </p>
      ) : null}

      <div className="mt-auto flex flex-col gap-2 pt-2">
        {menuHref ? (
          <Link
            href={menuHref}
            className={buttonClasses({ variant: "outline", size: "lg", className: "w-full" })}
          >
            {copy.menu}
          </Link>
        ) : null}
        {kind === "waiting" || kind === "called" ? (
          <LeaveQueue slug={slug} token={token} onLeft={poll.refresh} />
        ) : (
          <Link
            href={homeHref}
            className={buttonClasses({ variant: "ghost", size: "lg", className: "w-full" })}
          >
            {copy.home}
          </Link>
        )}
        {kind === "waiting" ? (
          <p className="text-body-sm text-ink-muted">{copy.autoRefresh}</p>
        ) : null}
      </div>
    </main>
  );
}
