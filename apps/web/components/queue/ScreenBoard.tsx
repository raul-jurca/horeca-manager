"use client";

import { BellIcon, ClockIcon } from "@/components/ui";
import { formatWait, queueCopy } from "@/lib/copy/queue";
import { estimateForNewParty, screenLists } from "@/lib/domain/queue/guest";
import { useQueueScreen } from "@/lib/queue/poll";
import type { ScreenSnapshot } from "@/lib/queue/poll-fetch";

const copy = queueCopy.screen;

export type ScreenBoardProps = {
  slug: string;
  restaurantName: string;
  initial: ScreenSnapshot;
  /** The join page's QR code as an image URL (data URI), generated on the server. */
  qrSrc: string;
};

function minutesText(minutes: number | null): string {
  if (minutes === null) return queueCopy.staff.askStaff;
  return minutes === 0 ? formatWait(0) : `~${formatWait(minutes)}`;
}

/**
 * The entrance screen on a TV (spec 005 AC 8): the called groups big on the left, the next five with their
 * estimates on the right, and a QR code to join. It polls every 5 s with no interaction. Names are the first word
 * only (the database cuts them) and there is no phone anywhere in the data.
 */
export function ScreenBoard({ slug, restaurantName, initial, qrSrc }: ScreenBoardProps) {
  const poll = useQueueScreen({ slug, initialData: initial });
  const snap = poll.data ?? initial;
  const { called, next } = screenLists(snap.rows, snap.estimates);
  const wait = estimateForNewParty(snap.inputs, 2, null);

  return (
    <main className="grid min-h-dvh grid-cols-1 bg-canvas text-ink landscape:grid-cols-[5fr_7fr]">
      <section
        aria-labelledby="calling-heading"
        className="flex flex-col justify-between gap-8 bg-brand p-12 text-on-brand"
      >
        <h1
          id="calling-heading"
          className="flex items-center gap-3 text-[clamp(1.5rem,2.2vw,2.5rem)] font-medium"
        >
          <BellIcon size={36} />
          {copy.calling}
        </h1>
        <div role="status" aria-live="polite" className="space-y-8">
          {called.length === 0 ? (
            <p className="font-serif text-[clamp(3rem,5vw,6rem)] leading-none">
              {copy.nobodyCalled}
            </p>
          ) : (
            <ul className="space-y-8">
              {called.map((c, i) => (
                <li key={`${c.name}-${i}`}>
                  <p
                    className={
                      i === 0
                        ? "font-serif text-[clamp(5rem,10vw,13rem)] leading-[0.9] tracking-tight"
                        : "font-serif text-[clamp(3rem,5vw,6rem)] leading-none"
                    }
                  >
                    {c.name}
                  </p>
                  <p className="mt-3 text-[clamp(1.5rem,2.2vw,2.5rem)]">
                    {copy.calledDetail(c.party, c.table)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="text-[clamp(1.125rem,1.5vw,1.75rem)]">{copy.meetHost}</p>
      </section>

      <section className="flex min-h-0 flex-col gap-6 p-12">
        <div className="flex items-baseline justify-between gap-6">
          <h2 className="text-[clamp(1.5rem,2.2vw,2.5rem)] font-semibold">{copy.next}</h2>
          <p className="font-serif text-[clamp(1.5rem,2.4vw,2.75rem)]">{restaurantName}</p>
        </div>
        {next.length === 0 ? (
          <p className="text-[clamp(1.5rem,2.2vw,2.5rem)] text-ink-muted">{copy.nobody}</p>
        ) : (
          <ol className="divide-y divide-line">
            {next.map((n) => (
              <li key={n.position} className="flex items-center gap-6 py-3">
                <span
                  className="flex size-[clamp(3.5rem,4.5vw,5.5rem)] shrink-0 items-center justify-center rounded-pill border-4 border-line bg-surface font-serif text-[clamp(1.5rem,2.2vw,2.75rem)] tabular-nums"
                  aria-label={copy.positionLabel(n.position)}
                >
                  {n.position}
                </span>
                <span className="min-w-0 flex-1 truncate font-serif text-[clamp(2rem,3.4vw,4rem)] leading-tight">
                  {n.name}
                </span>
                <span className="text-[clamp(1.125rem,1.6vw,2rem)] text-ink-muted">
                  {copy.party(n.party)}
                </span>
                <span className="flex w-[clamp(9rem,12vw,16rem)] items-center justify-end gap-2 whitespace-nowrap text-[clamp(1.25rem,2vw,2.5rem)] font-semibold tabular-nums">
                  <ClockIcon size={28} />
                  {minutesText(n.minutes)}
                </span>
              </li>
            ))}
          </ol>
        )}
        <div className="mt-auto flex items-center gap-6">
          {/* eslint-disable-next-line @next/next/no-img-element -- a generated SVG data URI, nothing to optimise */}
          <img
            src={qrSrc}
            alt={copy.qrAlt}
            width={160}
            height={160}
            className="size-[clamp(8rem,10vw,13rem)] shrink-0 rounded-lg border border-line"
          />
          <div className="space-y-1">
            <p className="text-[clamp(1.5rem,2.2vw,2.5rem)] font-semibold">{copy.scan}</p>
            <p className="text-[clamp(1.125rem,1.6vw,2rem)] text-ink-muted">
              {wait === null
                ? ""
                : wait.minutes === null
                  ? copy.askStaffWait
                  : copy.waitNow(wait.minutes)}
            </p>
            {poll.error ? (
              <p role="status" className="text-body text-ink-muted">
                {copy.reconnecting}
              </p>
            ) : null}
          </div>
        </div>
      </section>
    </main>
  );
}
