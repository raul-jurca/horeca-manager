"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { AvailabilitySlot } from "@repo/shared";
import { Button, CheckIcon, FieldError, Input, Label, cn } from "@/components/ui";
import { createGuestBooking, getAvailabilityAction } from "@/app/r/[tenant]/book/actions";
import { reservationsCopy } from "@/lib/copy/reservations";
import {
  clampParty,
  describeActionError,
  firstInvalid,
  isClosedDay,
  partyState,
  validateBooking,
  type DayChip,
  type DemoPrefill,
  type FieldErrors,
  type FieldName,
} from "@/lib/domain/reservations/booking-ui";
import { HONEYPOT_FIELD } from "@/lib/reservations/honeypot";
import type { PublicBookingConfig } from "@/lib/reservations/types";
import { DayPicker } from "./DayPicker";
import { PartyStepper } from "./PartyStepper";
import { TimeGrid } from "./TimeGrid";

const copy = reservationsCopy.book;

const FIELD_IDS: Record<FieldName, string> = {
  time: "book-time-heading",
  name: "book-name",
  phone: "book-phone",
  email: "book-email",
  note: "book-note",
};

type Loaded =
  | { key: string; slots: readonly AvailabilitySlot[]; error?: undefined }
  | { key: string; error: string; slots?: undefined };

export type BookingFormProps = {
  slug: string;
  config: PublicBookingConfig;
  days: readonly DayChip[];
  /** The restaurant's phone for the "please call" messages, or null. */
  phone: string | null;
  /** Set on the demo tenant only: a fictional guest to prefill, and the notice is shown. */
  demo: DemoPrefill | null;
};

function CallLink({ phone, label }: { phone: string; label: string }) {
  return (
    <a
      href={`tel:${phone.replace(/[^\d+]/g, "")}`}
      className="focus-ring inline-flex min-h-11 items-center font-medium text-brand-ink underline underline-offset-4"
    >
      {label}
    </a>
  );
}

export function BookingForm({ slug, config, days, phone, demo }: BookingFormProps) {
  const router = useRouter();
  const pathname = usePathname();
  const uid = useId();
  const [pending, startTransition] = useTransition();
  const [redirecting, setRedirecting] = useState(false);

  const [party, setParty] = useState(() => clampParty(2, config));
  const [day, setDay] = useState(days[0]?.day ?? "");
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  const [name, setName] = useState(demo?.name ?? "");
  const [phoneValue, setPhoneValue] = useState(demo?.phone ?? "");
  const [channel, setChannel] = useState<"email" | "phone">("email");
  const [email, setEmail] = useState(demo?.email ?? "");
  const [note, setNote] = useState("");
  const [honeypot, setHoneypot] = useState("");

  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);

  const state = partyState(party, config);
  const key = `${day}|${party}|${refresh}`;

  useEffect(() => {
    if (state.kind !== "ok") return;
    let cancelled = false;
    getAvailabilityAction(slug, { day, party })
      .then((r) => {
        if (cancelled) return;
        setLoaded(r.ok ? { key, slots: r.data } : { key, error: r.error.message });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key, error: copy.timesError });
      });
    return () => {
      cancelled = true;
    };
  }, [slug, day, party, key, state.kind]);

  // Move focus after a step changed the page (an error, a refresh): in an effect so the element exists, and
  // only once the form is enabled again (a disabled field cannot take focus).
  const busy = pending || redirecting;
  const focused = useRef(0);
  useEffect(() => {
    if (!focus || busy || focused.current === focus.n) return;
    focused.current = focus.n;
    document.getElementById(focus.id)?.focus();
  }, [focus, busy]);
  const moveFocus = (id: string) => setFocus((f) => ({ id, n: (f?.n ?? 0) + 1 }));

  const current = loaded?.key === key ? loaded : null;
  const slots = current?.slots ?? null;
  const picked = slots?.find((s) => s.starts_at === startsAt && s.available) ?? null;
  const dayChip = days.find((d) => d.day === day);
  const dayShort = dayChip
    ? dayChip.isToday
      ? copy.today
      : `${dayChip.weekday} ${dayChip.dayOfMonth}`
    : day;

  const closedDay = slots ? isClosedDay(slots) : false;
  const available = slots ? slots.filter((s) => s.available).length : 0;
  let status = "";
  if (state.kind === "ok") {
    if (current?.error) status = current.error;
    else if (!slots) status = copy.loadingTimes;
    else if (closedDay) status = copy.closedDay;
    else status = available > 0 ? copy.timesAvailable(available) : copy.noTimesFree;
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending || redirecting) return;
    const result = validateBooking(
      { startsAt: picked?.starts_at ?? null, party, name, phone: phoneValue, channel, email, note },
      config.country,
    );
    if (!result.ok) {
      setErrors(result.errors);
      setFormError(null);
      const first = firstInvalid(result.errors);
      if (first) moveFocus(FIELD_IDS[first]);
      return;
    }
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      let res;
      try {
        res = await createGuestBooking(slug, { ...result.input, [HONEYPOT_FIELD]: honeypot });
      } catch {
        setFormError(reservationsCopy.errors.internal);
        moveFocus("book-error");
        return;
      }
      if (res.ok) {
        setRedirecting(true);
        router.push(`${pathname.replace(/\/$/, "")}/${res.data.token}`);
        return;
      }
      const view = describeActionError(res.error);
      if (view.clearTime) setStartsAt(null);
      if (view.refreshTimes) setRefresh((n) => n + 1);
      if (view.field) {
        setErrors({ [view.field]: view.message });
        moveFocus(FIELD_IDS[view.field]);
      } else {
        setFormError(view.message);
        moveFocus("book-error");
      }
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      className="relative space-y-5"
      aria-busy={busy || undefined}
    >
      {demo ? (
        <p
          role="note"
          className="rounded-field bg-info-soft px-4 py-3 text-body-sm font-medium text-info-ink"
          data-testid="demo-notice"
        >
          {copy.demoNotice}
        </p>
      ) : null}

      <PartyStepper
        value={party}
        max={config.max_party}
        onChange={(n) => {
          setParty(n);
          setStartsAt(null);
        }}
      />

      {state.kind !== "ok" ? (
        <div role="status" className="space-y-1 rounded-card border border-line bg-surface p-5">
          <p className="text-heading font-semibold text-ink">
            {state.kind === "too_large" ? copy.bigParty(state.biggest) : copy.closedOnline}
          </p>
          {phone ? <CallLink phone={phone} label={copy.callUs(phone)} /> : null}
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <p id="day-label" className="text-body-sm font-medium text-ink">
              {copy.dayLabel}
            </p>
            <DayPicker
              days={days}
              value={day}
              onChange={(d) => {
                setDay(d);
                setStartsAt(null);
              }}
            />
          </div>

          <div className="space-y-2">
            <h2
              id={FIELD_IDS.time}
              tabIndex={-1}
              aria-describedby={errors.time ? "book-time-error" : undefined}
              className="focus-ring text-body-sm font-medium text-ink outline-none"
            >
              {copy.timeLabel}
            </h2>
            <p role="status" aria-live="polite" className="text-body-sm text-ink-muted">
              {status}
            </p>
            {current?.error ? (
              <Button variant="outline" size="sm" onClick={() => setRefresh((n) => n + 1)}>
                {copy.retry}
              </Button>
            ) : slots && !closedDay && slots.length > 0 ? (
              <>
                <TimeGrid slots={slots} value={startsAt} onChange={setStartsAt} />
                <p className="text-body-sm text-ink-muted">{copy.unavailableHint}</p>
              </>
            ) : slots && closedDay ? (
              <p className="rounded-field border border-dashed border-line-strong px-4 py-3 text-body font-medium text-ink">
                {copy.closedDay}
              </p>
            ) : !slots ? (
              <div
                aria-hidden="true"
                className="h-14 animate-pulse rounded-field bg-surface-sunken motion-reduce:animate-none"
              />
            ) : null}
            <FieldError id="book-time-error">{errors.time}</FieldError>
          </div>

          <fieldset className="space-y-4" disabled={busy}>
            <legend className="mb-1 text-heading font-semibold text-ink">
              {copy.detailsTitle}
            </legend>
            <Input
              id="book-name"
              label={copy.nameLabel}
              autoComplete="name"
              maxLength={60}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={errors.name}
            />
            <Input
              id="book-phone"
              label={copy.phoneLabel}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              value={phoneValue}
              onChange={(e) => setPhoneValue(e.target.value)}
              error={errors.phone}
            />
            <fieldset className="space-y-2">
              <legend className="text-body-sm font-medium text-ink">{copy.channelLabel}</legend>
              <div className="grid grid-cols-2 gap-2">
                {(["email", "phone"] as const).map((c) => (
                  <label
                    key={c}
                    className={cn(
                      "flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-field border px-3 font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-ink",
                      channel === c
                        ? "border-ink bg-ink text-canvas"
                        : "border-line-strong bg-surface text-ink",
                    )}
                  >
                    <input
                      type="radio"
                      name={`${uid}-channel`}
                      value={c}
                      checked={channel === c}
                      onChange={() => setChannel(c)}
                      className="sr-only"
                    />
                    {channel === c ? <CheckIcon size={16} /> : null}
                    {c === "email" ? copy.channelEmail : copy.channelPhone}
                  </label>
                ))}
              </div>
            </fieldset>
            {channel === "email" ? (
              <Input
                id="book-email"
                label={copy.emailLabel}
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                hint={copy.emailRequiredHint}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                error={errors.email}
              />
            ) : null}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="book-note">{copy.noteLabel}</Label>
              <textarea
                id="book-note"
                rows={3}
                maxLength={300}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                aria-invalid={errors.note ? true : undefined}
                aria-describedby={errors.note ? "book-note-error" : undefined}
                className="rounded-field border border-line-strong bg-surface px-4 py-3 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
              />
              <FieldError id="book-note-error">{errors.note}</FieldError>
            </div>
            {/* Honeypot: out of sight, out of the tab order and the accessibility tree; a bot fills it. */}
            <div inert className="absolute -left-[9999px] size-px overflow-hidden">
              <label>
                Leave this field empty
                <input
                  type="text"
                  name={HONEYPOT_FIELD}
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </label>
            </div>
          </fieldset>

          {formError ? (
            <p
              id="book-error"
              role="alert"
              tabIndex={-1}
              className="rounded-field bg-danger-soft px-4 py-3 text-body font-medium text-danger-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
            >
              <span aria-hidden="true">! </span>
              {formError}
            </p>
          ) : null}

          <Button type="submit" size="block" loading={busy} disabled={busy}>
            {busy
              ? copy.submitting
              : picked
                ? copy.submitFor(dayShort, picked.local_time)
                : copy.submit}
          </Button>
          <p className="text-center text-body-sm text-ink-muted">{copy.submitHint}</p>
        </>
      )}
    </form>
  );
}
