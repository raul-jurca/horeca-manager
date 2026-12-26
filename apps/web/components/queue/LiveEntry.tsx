"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  BellIcon,
  Button,
  CheckIcon,
  CloseIcon,
  ClockIcon,
  DescriptionList,
  Notice,
  buttonClasses,
} from "@/components/ui";
import { formatWait, queueCopy } from "@/lib/copy/queue";
import { formatClock, liveKind } from "@/lib/domain/queue/guest";
import { clearStoredEntry, readStoredEntry } from "@/lib/queue/guest-storage";
import { useQueueLive } from "@/lib/queue/poll";
import type { LiveSnapshot } from "@/lib/queue/poll-fetch";
import { ClosedNotice } from "@/components/public/ClosedNotice";
import { RegisterServiceWorker } from "@/components/pwa/RegisterServiceWorker";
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
  /**
   * The restaurant is deactivated (spec 009 amendment 3, AC 11): the notice with its phone replaces the estimate, and
   * the menu link and the notify control are left out. Leaving the queue still works.
   */
  closed?: boolean;
  /** The guest manifest of this place (spec 007 AC 27); with it the page can be added to the Home Screen. */
  manifestHref?: string;
};

const FINAL_TEXT: Record<string, string> = {
  seated: copy.seated,
  no_show: copy.noShow,
  left: copy.left,
  removed: copy.removed,
  expired: copy.expired,
  ended: copy.ended,
};

export function LiveEntry({
  slug,
  token,
  initial,
  timeZone,
  menuHref,
  homeHref,
  publicKey,
  manifestHref,
  closed = false,
}: LiveEntryProps) {
  const poll = useQueueLive({ slug, token, initialData: initial, estimate: !closed });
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
      {/* React hoists these to <head>. */}
      {manifestHref ? <link rel="manifest" href={manifestHref} /> : null}
      {manifestHref ? <link rel="apple-touch-icon" href="/icons/icon-192.png" /> : null}
      <RegisterServiceWorker />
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
          {/* An erased entry has nothing else to show but the restaurant (spec 007 AC 5). */}
          {live.status === "ended" ? (
            <p className="text-body text-ink-muted" data-testid="ended-restaurant">
              {live.restaurant_name}
            </p>
          ) : null}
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
            {closed ? null : (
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
            )}
            <p className="text-heading text-ink-muted">{copy.ahead(live.groups_ahead ?? 0)}</p>
          </div>
        </>
      )}

      {closed && !gone ? (
        <ClosedNotice phone={live.restaurant_phone} className="text-left" />
      ) : null}

      {!gone && live.status !== "ended" ? (
        <DescriptionList
          layout="inline"
          className="rounded-card border border-line bg-surface px-5 text-left [&_dd]:font-medium"
          items={[
            { key: "party", term: copy.partyLabel, details: copy.party(live.party) },
            {
              key: "joined",
              term: copy.joinedLabel,
              details: formatClock(live.joined_at, timeZone),
            },
            {
              key: "status",
              term: copy.statusLabel,
              details: (
                <span className="inline-flex items-center gap-1.5">
                  {kind === "waiting" ? <ClockIcon size={16} /> : null}
                  {kind === "called" ? <BellIcon size={16} /> : null}
                  {copy.status[live.status]}
                </span>
              ),
            },
          ]}
        />
      ) : null}

      {kind === "waiting" && !closed ? (
        <NotifyMe slug={slug} token={token} publicKey={publicKey} subscribed={subscribed} />
      ) : null}

      {poll.error && !gone ? (
        <Notice
          tone="info"
          className="text-left"
          action={
            <Button variant="outline" size="sm" onClick={poll.refresh}>
              {copy.retry}
            </Button>
          }
        >
          {copy.pollError}
        </Notice>
      ) : null}

      <div className="mt-auto flex flex-col gap-2 pt-2">
        {menuHref && !closed ? (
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
