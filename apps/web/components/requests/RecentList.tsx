import type { InboxRecent } from "@repo/shared";
import { requestsCopy } from "@/lib/copy/requests";
import { clockTime } from "@/lib/domain/requests/inbox";

const copy = requestsCopy.recent;

/**
 * "Recently resolved" (spec 008 AC 23): the last 10 requests done and orders served today, newest first. Staff names
 * are fine here, only members see it. A served order shows no name (order lines record no one); a request the
 * system closed says "Closed automatically".
 */
export function RecentList({
  recent,
  timezone,
}: {
  recent: readonly InboxRecent[];
  timezone: string;
}) {
  return (
    <aside
      aria-labelledby="recent-title"
      className="h-fit rounded-card border border-line bg-surface p-4"
    >
      <h2 id="recent-title" className="mb-3 text-heading font-semibold text-ink">
        {copy.title}
      </h2>
      {recent.length === 0 ? (
        <p className="text-body text-ink-muted">{copy.empty}</p>
      ) : (
        <ol className="flex flex-col divide-y divide-line">
          {recent.map((r) => (
            <li key={`${r.kind}:${r.id}:${r.at}`} className="flex gap-3 py-3 first:pt-0 last:pb-0">
              <time dateTime={r.at} className="tn w-12 shrink-0 text-body-sm text-ink-muted">
                {clockTime(r.at, timezone)}
              </time>
              <div className="min-w-0">
                <p className="text-body text-ink">
                  {r.kind === "order"
                    ? copy.order(r.table_label)
                    : copy.request(r.table_label, r.request_kind ?? "call", r.extras)}
                </p>
                <p className="text-body-sm text-ink-muted">
                  {copy.by(r.resolved_by_name, r.duration_seconds, r.kind === "request")}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
