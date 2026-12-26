import "server-only";
import {
  anyNotificationTemplateSchema,
  idSchema,
  isAllowedPushEndpoint,
  isValidAuth,
  isValidP256dh,
  notificationChannelSchema,
  type NotificationTemplate,
  type NotifyChannel,
} from "@repo/shared";
import { z } from "zod";
import { siteUrl } from "@/lib/site-url";
import { createServiceClient } from "@/lib/supabase/service";
import { ADAPTERS } from "./adapters";
import { pushAdapter } from "./adapters/push";
import { renderPushPayload } from "./push-payload";
import { renderMessage } from "./templates";
import { readVapid } from "./vapid";

/**
 * Sends the outbox rows a Server Action just queued (spec 004 AC 13, ADR 0012). Service role, `server-only`.
 *
 * - It sends only the ids it was given (never "all queued rows").
 * - It claims each row with a conditional update (`status = 'queued'` and the attempts it read), so a repeat
 *   call or a concurrent one cannot send the same row twice. Each claim moves the row to `sending` and
 *   `attempts + 1` (PostgREST cannot increment, so the read value is part of the condition).
 * - It writes only status, attempts, last_error and sent_at (the service role has no other grant).
 * - A demo tenant's rows go back to `held` before any adapter is picked; no adapter sees them. The one exception
 *   is channel `push` (spec 005 AC 9): it reaches only the visitor's own browser, so it is sent.
 * - A `push` row (a queue call, `queue_entry_id` set) reads its subscription from `queue_entry_secrets` with the
 *   service role (select of that one column only), re-checks the endpoint host against the allowlist, and sends
 *   with the VAPID keys. Without the keys it is `held`; a 404 or 410 deletes the subscription (the definer
 *   function `queue_clear_push_subscription`) and fails the row. The endpoint and keys are never logged.
 * - It never throws: it runs inside `after()`, and a failure is a `failed` row.
 *
 * `links` maps notification id -> the guest's private link. Only a guest create has one (the raw token
 * exists only then); it is passed in memory and never stored.
 */
export type DeliverOptions = { links?: Readonly<Record<string, string>> };

const claimedRow = z.object({
  id: idSchema,
  tenant_id: idSchema,
  // exactly one of the two is set (the table's check): a reservation message or a queue push
  reservation_id: idSchema.nullable(),
  queue_entry_id: idSchema.nullish(),
  channel: notificationChannelSchema,
  recipient: z.string(),
  template: anyNotificationTemplateSchema,
  params: z.record(z.string(), z.unknown()),
  attempts: z.number().int(),
});
const subscriptionRow = z.object({
  entry_id: idSchema,
  tenant_id: idSchema,
  push_subscription: z
    .object({ endpoint: z.string(), p256dh: z.string(), auth: z.string() })
    .nullable(),
});
const reservationRow = z.object({
  id: idSchema,
  tenant_id: idSchema,
  starts_at: z.string(),
  party: z.number().int(),
  name: z.string(),
  note: z.string().nullable(),
});
const tenantRow = z.object({
  id: idSchema,
  slug: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  timezone: z.string(),
  is_demo: z.boolean(),
});

const MAX_IDS = 20;
const CLAIM_COLUMNS =
  "id,tenant_id,reservation_id,queue_entry_id,channel,recipient,template,params,attempts";

export type DeliverSummary = { claimed: number; sent: number; held: number; failed: number };

export async function deliver(
  ids: readonly string[],
  opts: DeliverOptions = {},
): Promise<DeliverSummary> {
  const summary: DeliverSummary = { claimed: 0, sent: 0, held: 0, failed: 0 };
  try {
    const wanted = [...new Set(ids.filter((id) => idSchema.safeParse(id).success))].slice(
      0,
      MAX_IDS,
    );
    if (wanted.length === 0) return summary;
    const db = createServiceClient();

    const queued = await db
      .from("notifications")
      .select(CLAIM_COLUMNS)
      .in("id", wanted)
      .eq("status", "queued")
      // a redacted row has no address left (spec 007 AC 4); the database refuses to claim one too
      .is("redacted_at", null);
    if (queued.error) throw new Error(queued.error.message);

    const claimed: z.infer<typeof claimedRow>[] = [];
    for (const raw of queued.data ?? []) {
      const row = claimedRow.safeParse(raw);
      if (!row.success) continue;
      const won = await db
        .from("notifications")
        .update({ status: "sending", attempts: row.data.attempts + 1 })
        .eq("id", row.data.id)
        .eq("status", "queued")
        .is("redacted_at", null)
        .eq("attempts", row.data.attempts)
        .select("id");
      if (!won.error && (won.data?.length ?? 0) === 1) claimed.push(row.data);
    }
    summary.claimed = claimed.length;
    if (claimed.length === 0) return summary;

    const reservationIds = [
      ...new Set(claimed.flatMap((r) => (r.reservation_id ? [r.reservation_id] : []))),
    ];
    const pushEntryIds = [
      ...new Set(
        claimed.flatMap((r) =>
          r.channel === "push" && r.queue_entry_id ? [r.queue_entry_id] : [],
        ),
      ),
    ];
    const tenantIds = [...new Set(claimed.map((r) => r.tenant_id))];
    const [reservations, tenants, secrets] = await Promise.all([
      reservationIds.length === 0
        ? { data: [] }
        : db
            .from("reservations")
            .select("id,tenant_id,starts_at,party,name,note")
            .in("id", reservationIds),
      db.from("tenants").select("id,slug,name,phone,timezone,is_demo").in("id", tenantIds),
      pushEntryIds.length === 0
        ? { data: [] }
        : db
            .from("queue_entry_secrets")
            .select("entry_id,tenant_id,push_subscription")
            .in("entry_id", pushEntryIds),
    ]);
    const subscriptionByEntry = new Map(
      (secrets.data ?? []).flatMap((r) => {
        const p = subscriptionRow.safeParse(r);
        return p.success ? [[p.data.entry_id, p.data] as const] : [];
      }),
    );
    const resById = new Map(
      (reservations.data ?? []).flatMap((r) => {
        const p = reservationRow.safeParse(r);
        return p.success ? [[p.data.id, p.data] as const] : [];
      }),
    );
    const tenantById = new Map(
      (tenants.data ?? []).flatMap((t) => {
        const p = tenantRow.safeParse(t);
        return p.success ? [[p.data.id, p.data] as const] : [];
      }),
    );

    const finish = async (
      id: string,
      patch:
        | { status: "sent"; sent_at: string }
        | { status: "held" }
        | { status: "failed"; last_error: string },
    ) => {
      const { error } = await db
        .from("notifications")
        .update(patch)
        .eq("id", id)
        .eq("status", "sending");
      if (error) console.error("[notifications] could not record the result", id);
    };

    /** The push path of one claimed row. Returns the summary bucket it counts in. */
    const deliverPush = async (
      row: z.infer<typeof claimedRow>,
      tenant: z.infer<typeof tenantRow> | undefined,
    ): Promise<"sent" | "held" | "failed"> => {
      const fail = async (error: string) => {
        await finish(row.id, { status: "failed", last_error: error });
        return "failed" as const;
      };
      const entryId = row.queue_entry_id;
      if (!tenant || !entryId || row.template !== "queue_called") {
        return fail("queue entry or tenant not found");
      }
      const vapid = readVapid();
      if (!vapid) {
        console.info(`[notifications] push held, no VAPID keys: template=${row.template}`);
        await finish(row.id, { status: "held" });
        return "held";
      }
      const secret = subscriptionByEntry.get(entryId);
      const sub = secret && secret.tenant_id === row.tenant_id ? secret.push_subscription : null;
      if (!sub) {
        console.info(`[notifications] push held, no subscription: template=${row.template}`);
        await finish(row.id, { status: "held" });
        return "held";
      }
      // Re-checked here, not trusted from the subscribe function: the service never calls another host (SSRF).
      if (
        !isAllowedPushEndpoint(sub.endpoint) ||
        !isValidP256dh(sub.p256dh) ||
        !isValidAuth(sub.auth)
      ) {
        return fail("subscription not allowed");
      }
      // a path, resolved by the worker against the origin the guest subscribed on (path or subdomain form)
      const url = `/r/${tenant.slug}/queue`;
      const payload = renderPushPayload({
        template: "queue_called",
        params: row.params,
        restaurant: tenant.name,
        url,
      });
      // no retry: a transient failure (5xx, timeout) is `failed`; the push is stale after its 10 minute TTL anyway
      const result = await pushAdapter(sub, payload, vapid);
      if (result.outcome === "sent") {
        await finish(row.id, { status: "sent", sent_at: new Date().toISOString() });
        return "sent";
      }
      if (result.gone) {
        const cleared = await db.rpc("queue_clear_push_subscription", { p_entry_id: entryId });
        if (cleared.error) console.error("[notifications] could not clear a gone subscription");
      }
      const error = result.outcome === "failed" ? result.error : "push not sent";
      return fail(error.slice(0, 500));
    };

    // Read once, outside the per-row catch: a bad NEXT_PUBLIC_SITE_URL is a configuration error to log in full
    // (the message names no guest), not a row failure to hide behind a generic code.
    let privacyUrl: string | null = null;
    try {
      privacyUrl = `${siteUrl()}/privacy`;
    } catch (e) {
      console.error("[notifications] no privacy link:", e instanceof Error ? e.message : "unknown");
    }

    for (const row of claimed) {
      const tenant = tenantById.get(row.tenant_id);
      try {
        if (row.channel === "push") {
          const result = await deliverPush(row, tenant);
          summary[result] += 1;
          continue;
        }
        const reservation = row.reservation_id ? resById.get(row.reservation_id) : undefined;
        if (
          !reservation ||
          !row.reservation_id ||
          !tenant ||
          reservation.tenant_id !== row.tenant_id
        ) {
          summary.failed += 1;
          await finish(row.id, { status: "failed", last_error: "reservation or tenant not found" });
          continue;
        }
        // The demo never sends, whatever adapter would have been picked (a held row can be re-queued).
        // Push is handled above: it reaches only the visitor's own browser.
        if (tenant.is_demo) {
          summary.held += 1;
          await finish(row.id, { status: "held" });
          continue;
        }
        if (row.channel === "email" && !privacyUrl) {
          summary.failed += 1;
          await finish(row.id, { status: "failed", last_error: "site_url_not_configured" });
          continue;
        }
        const rendered = renderMessage({
          template: row.template as NotificationTemplate,
          params: row.params,
          reservation,
          tenant,
          link: opts.links?.[row.id] ?? null,
          privacyUrl: privacyUrl ?? "",
        });
        const result = await ADAPTERS[row.channel as NotifyChannel]({
          channel: row.channel as NotifyChannel,
          recipient: row.recipient,
          template: row.template as NotificationTemplate,
          reservationId: row.reservation_id,
          rendered,
        });
        if (result.outcome === "sent") {
          summary.sent += 1;
          await finish(row.id, { status: "sent", sent_at: new Date().toISOString() });
        } else if (result.outcome === "held") {
          summary.held += 1;
          await finish(row.id, { status: "held" });
        } else {
          summary.failed += 1;
          await finish(row.id, { status: "failed", last_error: result.error.slice(0, 500) });
        }
      } catch (e) {
        summary.failed += 1;
        // a code, not the exception's text: it can come from a library or a provider (spec 007 AC 18)
        console.error("[notifications] delivery threw", e instanceof Error ? e.name : "unknown");
        await finish(row.id, { status: "failed", last_error: "delivery_error" });
      }
    }
  } catch (e) {
    console.error("[notifications] deliver failed", e instanceof Error ? e.message : e);
  }
  return summary;
}
