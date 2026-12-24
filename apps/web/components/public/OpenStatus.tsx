import { CheckIcon, ClockIcon } from "@/components/ui";

function localDate(instant: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(instant); // YYYY-MM-DD
}

/** "12:00" today, "Friday at 12:00" otherwise, in the tenant's time zone. */
export function formatChange(changesAt: Date, now: Date, timezone: string): string {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(changesAt);
  if (localDate(changesAt, timezone) === localDate(now, timezone)) return `at ${time}`;
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "long" }).format(
    changesAt,
  );
  return `${weekday} at ${time}`;
}

/**
 * "Open now · Closes at 23:00" / "Closed · Opens Friday at 12:00". The state is
 * words plus an icon, never colour alone. `changesAt` null: only the state.
 */
export function OpenStatusLine({
  open,
  changesAt,
  now,
  timezone,
}: {
  open: boolean;
  changesAt: Date | null;
  now: Date;
  timezone: string;
}) {
  const when = changesAt ? formatChange(changesAt, now, timezone) : null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body">
      <span
        className={`inline-flex items-center gap-1.5 rounded-pill px-3 py-1 text-label font-medium ${
          open ? "bg-success-soft text-success-ink" : "bg-surface-sunken text-ink-muted"
        }`}
      >
        {open ? <CheckIcon size={14} /> : <ClockIcon size={14} />}
        {open ? "Open now" : "Closed"}
      </span>
      {when ? (
        <span className="text-ink-muted">
          {open ? "Closes" : "Opens"} {when}
        </span>
      ) : null}
    </p>
  );
}
