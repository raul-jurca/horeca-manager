import Link from "next/link";
import { Card, QueueIcon, buttonClasses } from "@/components/ui";
import { queueCopy } from "@/lib/copy/queue";
import { estimateForNewParty } from "@/lib/domain/queue/guest";
import { getPublicQueue } from "@/lib/queue/public-loaders";
import { tenantHref } from "@/lib/routing/tenant-path.server";

const copy = queueCopy.card;

/**
 * "Queue now" on the restaurant's public page (spec 005 AC 2): the current wait for a party of 2, the groups
 * waiting, and the way in. It renders nothing unless the plan has `queue`, the restaurant is open and the queue
 * is accepting (the status function answers the plan error, `open_now` and `accepting`). Request-time, never
 * cached; put it inside `<Suspense fallback={null}>`. Any read error hides the card: the page is fine without it.
 */
export async function QueueCard({ slug }: { slug: string }) {
  const result = await getPublicQueue(slug);
  if (!result.ok) return null;
  const { status, inputs } = result.data;
  if (!status.accepting || !status.open_now) return null;
  const wait = estimateForNewParty(inputs, 2, null);
  const href = await tenantHref(slug, "/queue");
  return (
    <Card as="section" aria-labelledby="queue-card-heading" className="space-y-3">
      <h2
        id="queue-card-heading"
        className="flex items-center gap-2 text-heading font-semibold text-ink"
      >
        <QueueIcon size={20} />
        {copy.title}
      </h2>
      <p className="font-serif text-[40px] leading-[44px] text-ink tabular-nums">
        {wait === null || wait.minutes === null
          ? queueCopy.staff.askStaff
          : wait.minutes === 0
            ? copy.waitNow
            : copy.wait(wait.minutes)}
      </p>
      <p className="text-body text-ink-muted">{copy.groups(status.groups)}</p>
      <Link href={href} className={buttonClasses({ size: "lg" })}>
        {copy.join}
      </Link>
    </Card>
  );
}
