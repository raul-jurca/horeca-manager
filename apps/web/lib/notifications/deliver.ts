import "server-only";
import {
  idSchema,
  notificationTemplateSchema,
  notifyChannelSchema,
  type NotificationTemplate,
  type NotifyChannel,
} from "@repo/shared";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/service";
import { ADAPTERS } from "./adapters";
import { renderMessage } from "./templates";

/**
 * Sends the outbox rows a Server Action just queued (spec 004 AC 13, ADR 0012). Service role, `server-only`.
 *
 * - It sends only the ids it was given (never "all queued rows").
 * - It claims each row with a conditional update (`status = 'queued'` and the attempts it read), so a repeat
 *   call or a concurrent one cannot send the same row twice. Each claim moves the row to `sending` and
 *   `attempts + 1` (PostgREST cannot increment, so the read value is part of the condition).
 * - It writes only status, attempts, last_error and sent_at (the service role has no other grant).
 * - A demo tenant's rows go back to `held` before any adapter is picked; no adapter sees them.
 * - It never throws: it runs inside `after()`, and a failure is a `failed` row.
 *
 * `links` maps notification id -> the guest's private link. Only a guest create has one (the raw token
 * exists only then); it is passed in memory and never stored.
 */
export type DeliverOptions = { links?: Readonly<Record<string, string>> };

const claimedRow = z.object({
  id: idSchema,
  tenant_id: idSchema,
  reservation_id: idSchema,
  channel: notifyChannelSchema,
  recipient: z.string(),
  template: notificationTemplateSchema,
  params: z.record(z.string(), z.unknown()),
  attempts: z.number().int(),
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
  name: z.string(),
  phone: z.string().nullable(),
  timezone: z.string(),
  is_demo: z.boolean(),
});

const MAX_IDS = 20;
const CLAIM_COLUMNS = "id,tenant_id,reservation_id,channel,recipient,template,params,attempts";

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
      .eq("status", "queued");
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
        .eq("attempts", row.data.attempts)
        .select("id");
      if (!won.error && (won.data?.length ?? 0) === 1) claimed.push(row.data);
    }
    summary.claimed = claimed.length;
    if (claimed.length === 0) return summary;

    const reservationIds = [...new Set(claimed.map((r) => r.reservation_id))];
    const tenantIds = [...new Set(claimed.map((r) => r.tenant_id))];
    const [reservations, tenants] = await Promise.all([
      db
        .from("reservations")
        .select("id,tenant_id,starts_at,party,name,note")
        .in("id", reservationIds),
      db.from("tenants").select("id,name,phone,timezone,is_demo").in("id", tenantIds),
    ]);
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

    for (const row of claimed) {
      const reservation = resById.get(row.reservation_id);
      const tenant = tenantById.get(row.tenant_id);
      try {
        if (!reservation || !tenant || reservation.tenant_id !== row.tenant_id) {
          summary.failed += 1;
          await finish(row.id, { status: "failed", last_error: "reservation or tenant not found" });
          continue;
        }
        // The demo never sends, whatever adapter would have been picked (a held row can be re-queued).
        if (tenant.is_demo) {
          summary.held += 1;
          await finish(row.id, { status: "held" });
          continue;
        }
        const rendered = renderMessage({
          template: row.template as NotificationTemplate,
          params: row.params,
          reservation,
          tenant,
          link: opts.links?.[row.id] ?? null,
        });
        const result = await ADAPTERS[row.channel as NotifyChannel]({
          channel: row.channel,
          recipient: row.recipient,
          template: row.template,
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
        const message = e instanceof Error ? e.message : "unexpected error";
        await finish(row.id, { status: "failed", last_error: message.slice(0, 500) });
      }
    }
  } catch (e) {
    console.error("[notifications] deliver failed", e instanceof Error ? e.message : e);
  }
  return summary;
}
