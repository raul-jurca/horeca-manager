import {
  guestBookingInputSchema,
  normalizePhone,
  PHONE_COUNTRIES,
  type PhoneCountry,
  type AvailabilitySlot,
  type GuestBookingInput,
  type PublicConfig,
  type SlotReason,
} from "@repo/shared";
import { SLOT_REASON_COPY, reservationsCopy } from "@/lib/copy/reservations";
import { localDayString } from "./day";
import { dayNumber, parseLocalDate, type LocalDate } from "./local-time";

/*
 * Pure rules of the guest booking page (spec 004 AC 3-6): the day chips, the party limit, what each time
 * shows, field validation and how an action error maps to the screen. No React, no I/O.
 */

export type DayChip = {
  /** `YYYY-MM-DD` in the tenant's zone. */
  day: string;
  isToday: boolean;
  /** "Mon" */
  weekday: string;
  dayOfMonth: number;
  /** "Monday 28 December", for assistive tech and the summary. */
  long: string;
};

const weekdayShort = new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "UTC" });
const longFormat = new Intl.DateTimeFormat("en", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

function addDays(d: LocalDate, n: number): Date {
  return new Date(Date.UTC(d.year, d.month - 1, d.day + n, 12));
}

/** Today and the next `horizonDays` days (the whole booking window), in the tenant's time zone. */
export function bookingDays(now: number, timeZone: string, horizonDays: number): DayChip[] {
  const today = localDayString(now, timeZone);
  const start = parseLocalDate(today);
  const chips: DayChip[] = [];
  for (let i = 0; i <= horizonDays; i++) {
    const date = addDays(start, i);
    const day = date.toISOString().slice(0, 10);
    chips.push({
      day,
      isToday: i === 0,
      weekday: weekdayShort.format(date),
      dayOfMonth: date.getUTCDate(),
      long: longFormat.format(date),
    });
  }
  return chips;
}

/** Whole days from `from` to `to` (both `YYYY-MM-DD`). */
export function daysBetween(from: string, to: string): number {
  return dayNumber(parseLocalDate(to)) - dayNumber(parseLocalDate(from));
}

export type PartyState =
  /** The party can book online. */
  | { kind: "ok" }
  /** Larger than the biggest table: "For more than N guests, please call". */
  | { kind: "too_large"; biggest: number }
  /** The restaurant has no table to book online. */
  | { kind: "no_tables" };

export function partyState(party: number, config: Pick<PublicConfig, "biggest_table">): PartyState {
  if (config.biggest_table <= 0) return { kind: "no_tables" };
  if (party > config.biggest_table) return { kind: "too_large", biggest: config.biggest_table };
  return { kind: "ok" };
}

export function clampParty(party: number, config: Pick<PublicConfig, "max_party">): number {
  return Math.min(Math.max(1, Math.trunc(party)), config.max_party);
}

export type SlotView = {
  startsAt: string;
  time: string;
  disabled: boolean;
  /** The text reason of an unavailable time ("Past", "Too soon", "Closed", "Full"). */
  reason: string | null;
};

export function slotView(slot: AvailabilitySlot): SlotView {
  const reason: SlotReason | null = slot.available ? null : (slot.reason ?? "closed");
  return {
    startsAt: slot.starts_at,
    time: slot.local_time,
    disabled: !slot.available,
    reason: reason ? SLOT_REASON_COPY[reason] : null,
  };
}

/** A day with no times, or only "Closed" ones, is a closed day. */
export function isClosedDay(slots: readonly AvailabilitySlot[]): boolean {
  return slots.every((s) => !s.available && (s.reason === "closed" || s.reason === null));
}

export type BookingValues = {
  startsAt: string | null;
  party: number;
  name: string;
  phone: string;
  channel: "email" | "phone";
  email: string;
  note: string;
};

export type FieldName = "name" | "phone" | "email" | "note" | "time";
export type FieldErrors = Partial<Record<FieldName, string>>;

/** Order the fields appear on the page, for focusing the first invalid one. */
export const FIELD_ORDER: readonly FieldName[] = ["time", "name", "phone", "email", "note"];

const FIELD_MESSAGES: Record<FieldName, string> = reservationsCopy.book.fieldErrors;

/** Check the form like the server will, so the guest sees the problem next to the field. */
export function validateBooking(
  values: BookingValues,
  country: string,
): { ok: true; input: GuestBookingInput } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  if (!values.startsAt) errors.time = FIELD_MESSAGES.time;
  if (!normalizePhone(values.phone, country).ok) errors.phone = FIELD_MESSAGES.phone;
  const parsed = guestBookingInputSchema.safeParse({
    starts_at: values.startsAt ?? "",
    party: values.party,
    name: values.name,
    phone: values.phone,
    email: values.channel === "email" ? values.email.trim() : null,
    channel: values.channel,
    note: values.note.trim() === "" ? null : values.note,
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "");
      if (field === "name" || field === "phone" || field === "email" || field === "note") {
        errors[field] ??= FIELD_MESSAGES[field];
      }
    }
  }
  if (Object.keys(errors).length > 0 || !parsed.success) return { ok: false, errors };
  return { ok: true, input: parsed.data };
}

/** First field with an error, in page order. */
export function firstInvalid(errors: FieldErrors): FieldName | null {
  return FIELD_ORDER.find((f) => errors[f]) ?? null;
}

export type ErrorView = {
  message: string;
  /** Field to mark invalid and focus, when the error belongs to one. */
  field: FieldName | null;
  /** Reload the times (the picked one is gone). */
  refreshTimes: boolean;
  /** The time must be picked again. */
  clearTime: boolean;
};

/** How a Server Action error (`code`, `detail`) shows on the form. */
export function describeActionError(error: {
  code: string;
  message: string;
  detail?: string;
}): ErrorView {
  const base = { field: null, refreshTimes: false, clearTime: false };
  switch (error.code) {
    case "slot_taken":
    case "slot_unavailable":
      return { ...base, message: error.message, refreshTimes: true, clearTime: true };
    case "invalid_input": {
      const field =
        (["name", "phone", "email", "note"] as const).find((f) => f === error.detail) ?? null;
      return { ...base, message: field ? FIELD_MESSAGES[field] : error.message, field };
    }
    default:
      return { ...base, message: error.message };
  }
}

export type DemoPrefill = { name: string; phone: string; email: string };

const DEMO_NAMES = [
  "Ana Demo",
  "Mihai Demo",
  "Ioana Demo",
  "Radu Demo",
  "Elena Demo",
  "Andrei Demo",
];

/**
 * Fictional guest for the demo tenant (spec 004 AC 4): a name, a phone of the right shape for the
 * country and a random `guest-<random>@example.com`, so the per-phone and per-email limits never block
 * the next visitor. `random` returns [0, 1) and is injectable for tests.
 */
export function demoPrefill(country: string, random: () => number = Math.random): DemoPrefill {
  const digits = (n: number) =>
    Array.from({ length: n }, () => String(Math.floor(random() * 10))).join("");
  const name = DEMO_NAMES[Math.floor(random() * DEMO_NAMES.length)] ?? "Ana Demo";
  const rule = PHONE_COUNTRIES[country as PhoneCountry] ?? PHONE_COUNTRIES.RO;
  const lead = country === "RO" || country === "MD" ? "7" : "5";
  // E.164 needs at least 8 digits in all, which a short national rule (AT) does not reach alone
  const length = Math.min(rule.length[1], Math.max(rule.length[0], 8 - rule.code.length));
  const national = lead + digits(length - 1);
  return { name, phone: `+${rule.code} ${national}`, email: `guest-${digits(10)}@example.com` };
}
