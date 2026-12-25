"use client";

import type { AvailabilitySlot, FreeTable } from "@repo/shared";
import { useId } from "react";
import {
  getFreeTablesAction,
  getStaffAvailabilityAction,
} from "@/app/r/[tenant]/pos/reservations/actions";
import { AlertIcon, cn } from "@/components/ui";
import { reservationsCopy } from "@/lib/copy/reservations";
import { useResource } from "./use-resource";

const copy = reservationsCopy.staff;

/** Do two ISO timestamps name the same instant? (Postgres and JS print them differently.) */
export function sameInstant(a: string | null | undefined, b: string | null | undefined): boolean {
  return a != null && b != null && Date.parse(a) === Date.parse(b);
}

const choice =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-pill border px-4 text-body font-medium " +
  "border-line-strong bg-surface text-ink hover:bg-surface-sunken " +
  "peer-checked:border-ink peer-checked:bg-ink peer-checked:text-canvas " +
  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-ink " +
  "peer-disabled:cursor-not-allowed peer-disabled:border-line peer-disabled:bg-surface-sunken peer-disabled:text-ink-muted";

function Problem({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-center gap-1.5 text-body-sm font-medium text-danger-ink">
      <AlertIcon size={14} />
      {message}
    </p>
  );
}

/**
 * The times of a day from the staff availability (no minimum notice), as a radio group. A time that
 * cannot be booked stays visible, disabled, with its reason in words ("Full"). `excludeId` leaves the
 * booking being rescheduled out of the count.
 */
export function SlotPicker({
  slug,
  day,
  party,
  excludeId,
  value,
  onChange,
}: {
  slug: string;
  day: string;
  party: number | null;
  excludeId?: string;
  value: string | null;
  onChange: (startsAt: string) => void;
}) {
  const name = useId();
  const key = party === null ? null : `${day}|${party}|${excludeId ?? ""}`;
  const res = useResource<AvailabilitySlot[]>(key, () =>
    getStaffAvailabilityAction(slug, { day, party, exclude_id: excludeId ?? null }),
  );
  return (
    <fieldset className="flex flex-col gap-2" aria-busy={res.status === "loading"}>
      <legend className="mb-1 text-body-sm font-medium text-ink">{copy.form.time}</legend>
      {res.status === "loading" ? (
        <p className="text-body-sm text-ink-muted" role="status">
          {copy.dialog.timesLoading}
        </p>
      ) : res.status === "error" ? (
        <Problem message={res.error.message} />
      ) : res.data.length === 0 ? (
        <p className="text-body-sm text-ink-muted">{copy.dialog.noTimes}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {res.data.map((s) => {
            const reason = s.reason ? reservationsCopy.slotReason[s.reason] : null;
            return (
              <label key={s.starts_at} className="relative">
                <input
                  type="radio"
                  name={name}
                  className="peer sr-only"
                  value={s.starts_at}
                  disabled={!s.available}
                  checked={sameInstant(value, s.starts_at)}
                  onChange={() => onChange(s.starts_at)}
                />
                <span className={cn(choice, "tn flex-col gap-0 py-1")}>
                  <span>{s.local_time}</span>
                  {reason ? <span className="text-body-sm font-normal">{reason}</span> : null}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

/**
 * The tables that fit and are free for a booking's time, smallest first, as an uncontrolled radio group
 * named `table` (read it from the form's FormData). With `withAuto`, the first choice is "Smallest free
 * table" (value ""). `preferred` is the table to preselect when it is in the list (changing a table); else
 * the smallest is preselected.
 */
export function TablePicker({
  slug,
  startsAt,
  party,
  excludeId,
  withAuto = false,
  preferred,
}: {
  slug: string;
  startsAt: string | null;
  party: number | null;
  excludeId?: string;
  withAuto?: boolean;
  preferred?: string | null;
}) {
  const key = startsAt && party !== null ? `${startsAt}|${party}|${excludeId ?? ""}` : null;
  const res = useResource<FreeTable[]>(key, () =>
    getFreeTablesAction(slug, { starts_at: startsAt, party, exclude_id: excludeId ?? null }),
  );
  if (key === null) return null;
  return (
    <fieldset className="flex flex-col gap-2" aria-busy={res.status === "loading"}>
      <legend className="mb-1 text-body-sm font-medium text-ink">
        {withAuto ? copy.form.table : copy.dialog.tableLabel}
      </legend>
      {res.status === "loading" ? (
        <p className="text-body-sm text-ink-muted" role="status">
          {copy.dialog.tablesLoading}
        </p>
      ) : res.status === "error" ? (
        <Problem message={res.error.message} />
      ) : res.data.length === 0 ? (
        <p role="alert" className="text-body-sm font-medium text-danger-ink">
          {copy.dialog.noFreeTables}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {withAuto ? (
            <label className="relative">
              <input type="radio" name="table" value="" defaultChecked className="peer sr-only" />
              <span className={choice}>{copy.form.tableAuto}</span>
            </label>
          ) : null}
          {res.data.map((t, i) => {
            const checked =
              !withAuto &&
              (preferred && res.data.some((x) => x.table_id === preferred)
                ? t.table_id === preferred
                : i === 0);
            return (
              <label key={t.table_id} className="relative">
                <input
                  type="radio"
                  name="table"
                  value={t.table_id}
                  defaultChecked={checked}
                  className="peer sr-only"
                />
                <span className={cn(choice, "flex-col gap-0 py-1")}>
                  <span className="tn" aria-hidden="true">
                    {t.label}
                  </span>
                  <span className="sr-only">{copy.tableName(t.label)}</span>
                  <span className="text-body-sm font-normal">
                    {copy.dialog.tableSeats(t.seats)}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}
