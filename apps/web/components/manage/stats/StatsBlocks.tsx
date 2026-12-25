import type { TenantMoneyFormat } from "@repo/shared";
import { Card } from "@/components/ui";
import { STATS_COPY } from "@/lib/copy/manage-stats";
import {
  dayLabel,
  formatAmountWhole,
  hourSpan,
  hourTick,
  weekTick,
} from "@/lib/domain/stats/display";
import type { DayFigures } from "@/lib/domain/stats/ranges";
import { formatMoney } from "@/lib/format/money";
import type { StatsDayBlock, StatsRangeBlock } from "@/lib/manage/stats";
import { BarChart, type BarItem } from "./BarChart";
import { TopItems } from "./TopItems";

function Kpi({
  label,
  value,
  note,
  wide,
}: {
  label: string;
  value: string;
  note?: string;
  wide?: boolean;
}) {
  return (
    <Card variant="ticket" className={wide ? "col-span-2 sm:col-span-1" : undefined}>
      <p className="text-body-sm text-ink-muted">{label}</p>
      <p className="tn mt-0.5 font-mono text-xl leading-8 font-semibold break-words text-ink sm:text-2xl">
        {value}
      </p>
      {note ? <p className="text-body-sm text-ink-muted">{note}</p> : null}
    </Card>
  );
}

/** The six figures of one currency. Every amount is in `currency`; nothing here adds across currencies. */
function Figures({
  figures,
  format,
  currency,
}: {
  figures: DayFigures;
  format: TenantMoneyFormat;
  currency: string;
}) {
  const money = (minor: number) => formatMoney(minor, format, currency);
  const k = STATS_COPY.kpi;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      <Kpi
        wide
        label={k.revenue}
        value={money(figures.revenue_minor)}
        note={STATS_COPY.bills(figures.bills)}
      />
      <Kpi label={k.avgBill} value={money(figures.avg_bill_minor)} />
      <Kpi label={k.tips} value={money(figures.tips_minor)} />
      <Kpi label={k.covers} value={String(figures.covers)} />
      <Kpi label={k.avgCover} value={money(figures.avg_per_cover_minor)} />
      <Kpi wide label={k.bills} value={String(figures.bills)} />
    </div>
  );
}

function ChartPanel({ children }: { children: React.ReactNode }) {
  return (
    <Card variant="panel" className="min-w-0">
      {children}
    </Card>
  );
}

function PanelTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="text-body font-semibold text-ink">{children}</h3>;
}

/** Revenue by hour of one currency on one day (spec 006 AC 30). */
export function DayBlockView({
  block,
  format,
}: {
  block: StatsDayBlock;
  format: TenantMoneyFormat;
}) {
  const c = block.currency;
  const copy = STATS_COPY.hours;
  const items: BarItem[] = block.hours.map((h) => ({
    id: `h${h.hour}`,
    tick: hourTick(h.hour),
    label: hourSpan(h.hour),
    value: h.revenue_minor,
    valueText: formatMoney(h.revenue_minor, format, c),
    barText: formatAmountWhole(h.revenue_minor, format, c),
    detail: h.inProgress
      ? `${copy.inProgress}, ${STATS_COPY.bills(h.bills)}`
      : STATS_COPY.bills(h.bills),
    inProgress: h.inProgress,
  }));
  const peak = items.reduce<BarItem | null>((m, i) => (i.value > (m?.value ?? 0) ? i : m), null);
  const current = block.hours.find((h) => h.inProgress);
  return (
    <div className="space-y-4">
      <Figures figures={block} format={format} currency={c} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <ChartPanel>
          <PanelTitle>{copy.title}</PanelTitle>
          {items.length === 0 ? null : (
            <BarChart
              title={`${copy.title} (${c})`}
              caption={copy.caption}
              items={items}
              summary={
                peak
                  ? STATS_COPY.chartSummary(copy.title, peak.label, peak.valueText) +
                    (current ? ` ${hourSpan(current.hour)} is in progress.` : "")
                  : STATS_COPY.chartEmpty(copy.title)
              }
              columns={{ label: copy.colHour, value: copy.colRevenue, detail: copy.colBills }}
              inProgressText={copy.inProgress}
              inProgressNote={current ? copy.inProgressNote(hourSpan(current.hour)) : undefined}
            />
          )}
        </ChartPanel>
        <ChartPanel>
          <TopItems items={block.top_items} />
        </ChartPanel>
      </div>
    </div>
  );
}

/** Revenue by day of one currency over a week or month, with the totals. */
export function RangeBlockView({
  block,
  format,
  period,
}: {
  block: StatsRangeBlock;
  format: TenantMoneyFormat;
  period: "week" | "month";
}) {
  const c = block.currency;
  const copy = STATS_COPY.days;
  const last = block.days.length - 1;
  const items: BarItem[] = block.days.map((d, i) => ({
    id: d.day,
    tick:
      period === "week"
        ? weekTick(d.day)
        : i % 5 === 0 || i === last
          ? String(Number(d.day.slice(8, 10)))
          : null,
    label: dayLabel(d.day),
    value: d.revenue_minor,
    valueText: formatMoney(d.revenue_minor, format, c),
    barText: formatAmountWhole(d.revenue_minor, format, c),
    detail: STATS_COPY.bills(d.bills),
  }));
  const peak = items.reduce<BarItem | null>((m, i) => (i.value > (m?.value ?? 0) ? i : m), null);
  return (
    <div className="space-y-4">
      <Figures figures={block.totals} format={format} currency={c} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <ChartPanel>
          <PanelTitle>{copy.title}</PanelTitle>
          <BarChart
            title={`${copy.title} (${c})`}
            caption={copy.caption}
            items={items}
            summary={
              peak
                ? STATS_COPY.chartSummary(copy.title, peak.label, peak.valueText)
                : STATS_COPY.chartEmpty(copy.title)
            }
            columns={{ label: copy.colDay, value: copy.colRevenue, detail: copy.colBills }}
            barLabelEvery={period === "week" ? 1 : 0}
          />
        </ChartPanel>
        <ChartPanel>
          <TopItems items={block.top_items} />
        </ChartPanel>
      </div>
    </div>
  );
}
