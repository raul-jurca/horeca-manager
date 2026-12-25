import Link from "next/link";
import type { PlanCode } from "@repo/shared";
import { Card, LockIcon, buttonClasses } from "@/components/ui";
import { ACTIVITY_COPY } from "@/lib/copy/manage-activity";
import { activityQuery } from "@/lib/domain/activity";
import type { ActivityFeedData } from "@/lib/manage/activity";
import { ActivityFilters } from "./ActivityFilters";
import { ActivityList } from "./ActivityList";

const C = ACTIVITY_COPY;

/** The Menu plan, or a plan that dropped `pos` while the page was open. */
export function ActivityLocked({ plan }: { plan: PlanCode }) {
  return (
    <Card
      as="section"
      aria-labelledby="activity-locked"
      className="flex flex-col items-start gap-3"
    >
      <span
        aria-hidden="true"
        className="flex size-12 items-center justify-center rounded-pill bg-brand-soft text-brand-ink"
      >
        <LockIcon size={24} />
      </span>
      <h2 id="activity-locked" className="text-heading font-semibold text-ink">
        {C.notInPlan.title}
      </h2>
      <p className="text-body text-ink-muted">{C.notInPlan.body(plan)}</p>
    </Card>
  );
}

/**
 * `/manage/activity`: filters, the entries by day, and "Load 50 more" (the next keyset page as a link; the URL is the
 * state). `pageHref` is the page's own tenant path; `orderBase` where an order's timeline lives.
 */
export function ActivityView({
  data,
  pageHref,
  orderBase,
}: {
  data: ActivityFeedData;
  pageHref: string;
  orderBase: string;
}) {
  const now = new Date(data.nowIso);
  const here = (cursor?: NonNullable<ActivityFeedData["next"]>) =>
    `${pageHref}${activityQuery(data.form, data.timezone, now, cursor)}`;
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h1 className="font-serif text-4xl leading-tight tracking-tight text-ink">{C.title}</h1>
        <p className="max-w-prose text-body text-ink-muted">{C.intro}</p>
      </div>

      {data.reset ? (
        <p
          role="alert"
          className="rounded-lg border border-line bg-warning-soft px-4 py-3 text-body font-medium text-warning-ink"
        >
          <span aria-hidden="true">! </span>
          {C.invalidFilters}
        </p>
      ) : null}

      {/* Keyed by the filters: the fields are uncontrolled (defaultValue), so they remount when the URL changes. */}
      <ActivityFilters key={here()} data={data} resetHref={pageHref} />

      {data.paged ? (
        <p className="flex flex-wrap items-center gap-3 text-body text-ink-muted">
          {C.more.pageNote}
          <Link
            href={here()}
            prefetch={false}
            className={buttonClasses({ variant: "outline", size: "sm" })}
          >
            {C.more.newest}
          </Link>
        </p>
      ) : null}

      {data.rows.length === 0 ? (
        <Card as="section" aria-labelledby="activity-empty" className="space-y-1">
          <h2 id="activity-empty" className="text-heading font-semibold text-ink">
            {C.empty.title}
          </h2>
          <p className="text-body text-ink-muted">
            {data.filtered || data.paged ? C.empty.bodyFiltered : C.empty.body}
          </p>
        </Card>
      ) : (
        <ActivityList
          rows={data.rows}
          timezone={data.timezone}
          format={data.format}
          orderBase={orderBase}
        />
      )}

      {data.next ? (
        <nav aria-label={C.more.olderHint} className="flex justify-center">
          <Link
            href={here(data.next)}
            prefetch={false}
            rel="next"
            className={buttonClasses({ variant: "outline", size: "lg" })}
          >
            {C.more.older}
          </Link>
        </nav>
      ) : null}
    </div>
  );
}
