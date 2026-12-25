import Link from "next/link";
import { useId } from "react";
import type { Feature, PlanCode } from "@repo/shared";
import { Card, LockIcon, cn } from "@/components/ui";
import { STATS_COPY } from "@/lib/copy/manage-stats";
import { addDays } from "@/lib/domain/stats/days";
import { dayLabel, formatClock, rangeLabel } from "@/lib/domain/stats/display";
import type { StatsDayData, StatsRangeData } from "@/lib/manage/stats";
import { DayBlockView, RangeBlockView } from "./StatsBlocks";
import { StatsRefresh } from "./StatsRefresh";

export type StatsTab = "today" | "week" | "month";

export type StatsState =
  | { kind: "day"; data: StatsDayData }
  | { kind: "range"; data: StatsRangeData }
  /** Week or month on the Service plan: "On the Full plan". */
  | { kind: "locked-full" }
  /** The Menu plan: "Not in your plan", no tabs, no numbers. */
  | { kind: "locked-stats"; plan: PlanCode; feature: Extract<Feature, "stats_basic"> }
  | { kind: "invalid" };

export type DashboardLink = { href: string; label: string };

const tabHref = (tab: StatsTab) => `?period=${tab}`;
const dayHref = (day: string, today: string) =>
  day === today ? tabHref("today") : `?period=today&day=${day}`;
const anchorHref = (period: "week" | "month", anchor: string, today: string) =>
  anchor === today ? tabHref(period) : `?period=${period}&anchor=${anchor}`;

const stepClass =
  "focus-ring inline-flex min-h-11 min-w-11 items-center justify-center rounded-pill border border-line-strong bg-surface px-4 text-label font-medium text-ink hover:bg-surface-sunken";

function PeriodTabs({ active, fullPlan }: { active: StatsTab; fullPlan: boolean }) {
  return (
    <nav aria-label={STATS_COPY.periodLabel}>
      <ul className="flex gap-0.5 rounded-pill border border-line bg-surface p-1">
        {(["today", "week", "month"] as const).map((tab) => {
          const current = tab === active;
          const locked = tab !== "today" && !fullPlan;
          return (
            <li key={tab}>
              <Link
                href={tabHref(tab)}
                prefetch={false}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "focus-ring inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-pill px-4 text-label font-medium",
                  current ? "bg-brand text-on-brand" : "text-ink-muted hover:bg-surface-sunken",
                )}
              >
                {STATS_COPY.tabs[tab]}
                {locked ? (
                  <>
                    <LockIcon size={14} aria-hidden="true" />{" "}
                    <span className="sr-only">{STATS_COPY.needsFullSr}</span>
                  </>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Stepper({
  tab,
  label,
  prev,
  next,
}: {
  tab: StatsTab;
  label: string;
  prev: string;
  next: string | null;
}) {
  return (
    <div className="flex items-center gap-2">
      <Link
        href={prev}
        prefetch={false}
        aria-label={STATS_COPY.prev[tab]}
        rel="prev"
        className={stepClass}
      >
        <span aria-hidden="true">&larr;</span>
        <span className="sr-only sm:not-sr-only sm:ml-2">{STATS_COPY.prevShort}</span>
      </Link>
      <p className="min-w-0 flex-1 text-center text-body font-semibold text-ink sm:flex-none sm:px-2">
        {label}
      </p>
      {next ? (
        <Link
          href={next}
          prefetch={false}
          aria-label={STATS_COPY.next[tab]}
          rel="next"
          className={stepClass}
        >
          <span className="sr-only sm:not-sr-only sm:mr-2">{STATS_COPY.nextShort}</span>
          <span aria-hidden="true">&rarr;</span>
        </Link>
      ) : (
        <span
          aria-disabled="true"
          className={cn(
            stepClass,
            "cursor-not-allowed border-line text-ink-subtle hover:bg-surface",
          )}
        >
          <span className="sr-only sm:not-sr-only sm:mr-2">{STATS_COPY.nextShort}</span>
          <span aria-hidden="true">&rarr;</span>
          <span className="sr-only">{STATS_COPY.nextDisabled}</span>
        </span>
      )}
    </div>
  );
}

function Locked({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  const headingId = useId();
  return (
    <Card as="section" aria-labelledby={headingId} className="flex flex-col items-start gap-3">
      <span
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-pill bg-brand-soft text-brand-ink"
      >
        <LockIcon size={24} />
      </span>
      <h2 id={headingId} className="text-heading font-semibold text-ink">
        {title}
      </h2>
      <p className="text-body text-ink-muted">{body}</p>
      {children}
    </Card>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <Card as="section" role="status" className="text-center">
      <p className="text-body text-ink-muted">{text}</p>
    </Card>
  );
}

/** Always present so the headings step h1, h2, h3; only seen when there is more than one currency. */
function CurrencyHeading({ code, visible }: { code: string; visible: boolean }) {
  return (
    <h2 className={cn("text-heading font-semibold text-ink", !visible && "sr-only")}>
      {STATS_COPY.currencyHeading(code)}
    </h2>
  );
}

/**
 * The dashboard body of `/manage` (spec 006 AC 30-35; screens 12 and M14). Presentational: the page loads, this draws.
 * Blocks are per currency, one heading each when there is more than one, and never summed.
 */
export function StatsView({
  tab,
  state,
  links,
  currentHref,
  fullPlan,
}: {
  tab: StatsTab;
  state: StatsState;
  /** Menu, Settings and Staff, for the Menu plan (AC 34). */
  links: readonly DashboardLink[];
  /** The URL being shown, for "Refresh". */
  currentHref: string;
  /** The plan has `stats_full` (Full). Without it the Week and Month tabs carry the lock on every view. */
  fullPlan: boolean;
}) {
  const showTabs = state.kind !== "locked-stats";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="font-serif text-4xl leading-tight tracking-tight text-ink">
          {STATS_COPY.title}
        </h1>
        {showTabs ? <PeriodTabs active={tab} fullPlan={fullPlan} /> : null}
      </div>

      {state.kind === "day" ? <DayBody data={state.data} currentHref={currentHref} /> : null}
      {state.kind === "range" ? <RangeBody data={state.data} currentHref={currentHref} /> : null}
      {state.kind === "locked-full" ? (
        <Locked title={STATS_COPY.locked.fullTitle} body={STATS_COPY.locked.fullBody}>
          <Link
            href={tabHref("today")}
            prefetch={false}
            className="focus-ring inline-flex min-h-11 items-center rounded-md px-1 text-label font-medium text-brand-ink underline underline-offset-2"
          >
            {STATS_COPY.locked.backToday}
          </Link>
        </Locked>
      ) : null}
      {state.kind === "locked-stats" ? (
        <>
          <Locked
            title={STATS_COPY.locked.notInPlanTitle}
            body={STATS_COPY.locked.notInPlanBody(state.plan)}
          />
          {links.length > 0 ? (
            <nav aria-label={STATS_COPY.locked.goTitle}>
              <ul className="flex flex-wrap gap-3">
                {links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className={stepClass}>
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </>
      ) : null}
      {state.kind === "invalid" ? (
        <Locked title={STATS_COPY.invalid.title} body={STATS_COPY.invalid.body}>
          <Link href={tabHref("today")} prefetch={false} className={stepClass}>
            {STATS_COPY.locked.backToday}
          </Link>
        </Locked>
      ) : null}
    </div>
  );
}

function Computed({ iso, timeZone, href }: { iso: string; timeZone: string; href: string }) {
  return (
    <p className="flex flex-wrap items-center gap-x-1 text-body-sm text-ink-muted">
      <span>{STATS_COPY.computedAt(formatClock(iso, timeZone))}</span>
      <StatsRefresh href={href} />
    </p>
  );
}

function DayBody({ data, currentHref }: { data: StatsDayData; currentHref: string }) {
  const label = dayLabel(data.day);
  const many = data.blocks.length > 1;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Stepper
          tab="today"
          label={data.isToday ? STATS_COPY.today(label) : label}
          prev={dayHref(addDays(data.day, -1), data.today)}
          next={data.isToday ? null : dayHref(addDays(data.day, 1), data.today)}
        />
        <Computed iso={data.computedAt} timeZone={data.timezone} href={currentHref} />
      </div>
      {data.isToday ? (
        <Card variant="inset" className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-body text-ink-muted">{STATS_COPY.tablesTitle}</p>
          <p className="tn font-mono text-xl font-semibold text-ink">
            {STATS_COPY.tablesValue(data.tablesOccupied, data.tablesTotal)}
          </p>
        </Card>
      ) : null}
      {many ? <p className="text-body-sm text-ink-muted">{STATS_COPY.currenciesNote}</p> : null}
      {data.blocks.length === 0 ? (
        <Empty text={data.isToday ? STATS_COPY.empty.today : STATS_COPY.empty.day} />
      ) : (
        data.blocks.map((block) => (
          <section key={block.currency} className="space-y-3">
            <CurrencyHeading code={block.currency} visible={many} />
            <DayBlockView block={block} format={data.format} />
          </section>
        ))
      )}
    </>
  );
}

function RangeBody({ data, currentHref }: { data: StatsRangeData; currentHref: string }) {
  const many = data.blocks.length > 1;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Stepper
          tab={data.period}
          label={rangeLabel(data.from, data.to)}
          prev={anchorHref(data.period, data.prevAnchor, data.today)}
          next={data.nextAnchor ? anchorHref(data.period, data.nextAnchor, data.today) : null}
        />
        <Computed iso={data.computedAt} timeZone={data.timezone} href={currentHref} />
      </div>
      {many ? <p className="text-body-sm text-ink-muted">{STATS_COPY.currenciesNote}</p> : null}
      {data.blocks.length === 0 ? (
        <Empty text={STATS_COPY.empty.range} />
      ) : (
        data.blocks.map((block) => (
          <section key={block.currency} className="space-y-3">
            <CurrencyHeading code={block.currency} visible={many} />
            <RangeBlockView block={block} format={data.format} period={data.period} />
          </section>
        ))
      )}
    </>
  );
}
