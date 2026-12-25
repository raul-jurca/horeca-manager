"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { replaceHoursAction } from "@/app/r/[tenant]/manage/settings/actions";
import { SETTINGS_COPY as C, WEEKDAYS, settingsErrorText } from "@/lib/copy/manage-settings";
import {
  TIME_OPTIONS,
  addPeriod,
  hasEmptyPeriod,
  isOvernight,
  removePeriod,
  rowsFromEditor,
  setAllDay,
  updatePeriod,
  weekFitsRowLimit,
  type EditorWeek,
} from "@/lib/domain/hours/editor";
import { Button, Card, ClockIcon } from "@/components/ui";
import { FormNotice, notice, type FormNoticeValue } from "../FormNotice";
import { selectClass } from "../staff/select-class";

/**
 * The week editor (spec 006 AC 7). Per day: Closed (no periods), one or more periods in 15-minute steps, or "Open all
 * day" (stored as two touching rows, Q-V). A period that closes before it opens ends after midnight. Saving replaces
 * the whole week; the database refuses overlaps and the message points at the day.
 */
export function HoursEditor({ slug, initial }: { slug: string; initial: EditorWeek }) {
  const router = useRouter();
  const uid = useId();
  const [week, setWeek] = useState<EditorWeek>(initial);
  const [result, setResult] = useState<FormNoticeValue>(null);
  const [badDay, setBadDay] = useState<{ day: number; text: string } | null>(null);
  const [pending, start] = useTransition();

  const change = (weekday: number, f: (d: EditorWeek[number]) => EditorWeek[number]) => {
    setWeek((w) => w.map((d) => (d.weekday === weekday ? f(d) : d)));
    setBadDay((b) => (b?.day === weekday ? null : b));
  };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    setBadDay(null);
    const empty = week.find(hasEmptyPeriod);
    if (empty) {
      const text = `${WEEKDAYS[empty.weekday]}: ${C.hours.emptyPeriod}`;
      setBadDay({ day: empty.weekday, text });
      setResult(notice("error", text));
      return;
    }
    start(async () => {
      const res = await replaceHoursAction(slug, { rows: rowsFromEditor(week) });
      if (res.ok) {
        setWeek(res.data);
        setResult(notice("ok", C.hours.saved));
        router.refresh();
        return;
      }
      const text = settingsErrorText(res.error, res);
      if (res.error === "hours_overlap" && res.detail !== undefined)
        setBadDay({ day: Number(res.detail), text });
      setResult(notice("error", text));
      if (res.error === "reauth_required" || res.error === "signed_out") router.refresh();
    });
  }

  return (
    <Card as="section" aria-labelledby={`${uid}-title`} className="space-y-4">
      <div className="space-y-1">
        <h2 id={`${uid}-title`} className="text-heading font-semibold text-ink">
          {C.hours.title}
        </h2>
        <p className="text-body text-ink-muted">{C.hours.intro}</p>
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="divide-y divide-line">
          {week.map((day) => {
            const name = WEEKDAYS[day.weekday]!;
            const bad = badDay?.day === day.weekday;
            const errId = `${uid}-err-${day.weekday}`;
            const canAdd = weekFitsRowLimit([
              ...week.map((d) => (d.weekday === day.weekday ? addPeriod(d) : d)),
            ]);
            return (
              <fieldset
                key={day.weekday}
                aria-describedby={bad ? errId : undefined}
                className="grid gap-3 py-4 first:pt-0 last:pb-0 sm:grid-cols-[9rem_1fr]"
              >
                <legend className="sr-only">{C.hours.dayLegend(name)}</legend>
                <div className="space-y-2" aria-hidden="true">
                  <p className="text-body font-semibold text-ink">{name}</p>
                </div>
                <div className="space-y-3">
                  <label className="flex min-h-11 items-center gap-3 text-body text-ink">
                    <input
                      type="checkbox"
                      className="size-6 accent-brand"
                      checked={day.allDay}
                      onChange={(e) => change(day.weekday, (d) => setAllDay(d, e.target.checked))}
                    />
                    <span>
                      {C.hours.allDay}
                      <span className="sr-only"> ({name})</span>
                    </span>
                  </label>
                  {day.allDay ? null : day.periods.length === 0 ? (
                    <p className="flex items-center gap-2 text-body font-medium text-ink-muted">
                      <ClockIcon size={16} aria-hidden="true" />
                      {C.hours.closed}
                      <span className="sr-only"> ({name})</span>
                    </p>
                  ) : (
                    <ul className="space-y-3">
                      {day.periods.map((p, i) => (
                        <li key={i} className="space-y-1">
                          <div className="flex flex-wrap items-end gap-3">
                            <TimeSelect
                              label={C.hours.opens}
                              context={C.hours.period(name, i + 1)}
                              value={p.opens_at}
                              onChange={(v) =>
                                change(day.weekday, (d) => updatePeriod(d, i, { opens_at: v }))
                              }
                            />
                            <TimeSelect
                              label={C.hours.closes}
                              context={C.hours.period(name, i + 1)}
                              value={p.closes_at}
                              onChange={(v) =>
                                change(day.weekday, (d) => updatePeriod(d, i, { closes_at: v }))
                              }
                            />
                            <Button
                              variant="outline"
                              size="sm"
                              aria-label={`${C.hours.removePeriod}: ${C.hours.period(name, i + 1)}`}
                              onClick={() => change(day.weekday, (d) => removePeriod(d, i))}
                            >
                              {C.hours.removePeriod}
                            </Button>
                          </div>
                          {isOvernight(p) ? (
                            <p className="text-body-sm text-ink-muted">{C.hours.overnight}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                  {day.allDay ? null : (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!canAdd}
                        aria-label={`${C.hours.addPeriod}: ${name}`}
                        onClick={() => change(day.weekday, addPeriod)}
                      >
                        {C.hours.addPeriod}
                      </Button>
                      {canAdd ? null : (
                        <p className="text-body-sm text-ink-muted">{C.hours.limit}</p>
                      )}
                    </>
                  )}
                  {bad ? (
                    <p id={errId} className="text-body-sm font-medium text-danger-ink">
                      <span aria-hidden="true">! </span>
                      {badDay?.text}
                    </p>
                  ) : null}
                </div>
              </fieldset>
            );
          })}
        </div>
        <p className="text-body-sm text-ink-muted">{C.hours.note}</p>
        <FormNotice value={result} okPrefix={C.doneNote} errorPrefix={C.errorPrefix} />
        <Button type="submit" loading={pending}>
          {pending ? C.hours.saving : C.hours.save}
        </Button>
      </form>
    </Card>
  );
}

function TimeSelect({
  label,
  context,
  value,
  onChange,
}: {
  label: string;
  /** Which day and period, for screen readers. */
  context: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-body-sm font-medium text-ink">
        {label}
        <span className="sr-only"> {context}</span>
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        {TIME_OPTIONS.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
    </div>
  );
}
