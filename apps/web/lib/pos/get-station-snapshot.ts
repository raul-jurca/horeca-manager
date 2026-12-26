import "server-only";
import {
  idSchema,
  lineStatusSchema,
  orderLineSchema,
  orderSchema,
  stationSchema,
  type Station,
} from "@repo/shared";
import { z } from "zod";
import { requireFeature } from "@/lib/plans/require-feature";
import type { TenantWithFormat } from "@/lib/tenant/get-tenant";
import { groupTickets, type Ticket, type TicketOrder } from "@/lib/domain/tickets";
import { shortName } from "@/lib/domain/short-name";
import { createClient } from "@/lib/supabase/server";

/** Bumped tickets are read from this far back; the Recall list then keeps today's (tenant zone). */
const RECALL_LOOKBACK_MS = 48 * 60 * 60 * 1000;

const LINE_COLUMNS =
  "id,order_id,send_batch,station,name,quantity,note,status,sent_at,ready_at,bumped_at,void_reason";
const SELECT = `${LINE_COLUMNS},orders!inner(id,number,status,opened_by,dining_tables(label))`;

const lineRow = orderLineSchema
  .pick({
    id: true,
    order_id: true,
    send_batch: true,
    station: true,
    name: true,
    quantity: true,
    note: true,
    status: true,
    sent_at: true,
    ready_at: true,
    bumped_at: true,
    void_reason: true,
  })
  .extend({
    status: lineStatusSchema,
    orders: orderSchema
      .pick({ id: true, number: true, status: true, opened_by: true })
      .extend({ dining_tables: z.object({ label: z.string() }).nullable() }),
  });
const memberRow = z.object({ user_id: idSchema, display_name: z.string() });

export type StationSnapshot = {
  tenantId: string;
  station: Station;
  /** ISO time on the server when read; feed it to `clockOffset`. */
  serverTime: string;
  /** The tenant's time zone, for the Recall list's "today". */
  timeZone: string;
  /**
   * Unbumped tickets of open orders, plus tickets bumped in the last 48 hours (any order status:
   * bump works on closed orders, plan L4). Feed to `activeTickets`, `ticketsByColumn`,
   * `summarizeStation` and `recallTickets` with a corrected clock.
   */
  tickets: Ticket[];
};

/**
 * Everything a station display needs. Request-time, with the signed-in user's client (RLS
 * applies); never cached. The tenant comes from the route `slug`; any member, host included, may
 * read. Never selects prices or payments.
 */
export async function getStationSnapshot(
  slug: string,
  stationInput: string,
): Promise<StationSnapshot> {
  const station = stationSchema.parse(stationInput);
  const { tenant } = await requireFeature(slug, "kds");
  return loadStationSnapshot(tenant, station);
}

/**
 * The same read for a caller that has already passed the gate (the reload action). It must not gate again: a
 * second plan read can see a plan that changed in between, and its `forbidden()` would replace the whole page
 * with the 403 view instead of returning "Not in your plan" as a value. `tenant` is the one the gate resolved.
 */
export async function loadStationSnapshot(
  tenant: Pick<TenantWithFormat, "id" | "timezone">,
  station: Station,
): Promise<StationSnapshot> {
  const supabase = await createClient();
  const serverNow = new Date();
  const since = new Date(serverNow.getTime() - RECALL_LOOKBACK_MS).toISOString();

  const base = () =>
    supabase
      .from("order_lines")
      .select(SELECT)
      .eq("tenant_id", tenant.id)
      .eq("station", station)
      .not("send_batch", "is", null)
      .order("sent_at");
  // No .limit(): a station shows a few dozen tickets, below the default 1000-row cap.
  const [active, bumped] = await Promise.all([
    base().is("bumped_at", null).eq("orders.status", "open"),
    base().gte("bumped_at", since),
  ]);
  for (const r of [active, bumped]) {
    if (r.error) throw new Error(`Failed to load the station snapshot: ${r.error.message}`);
  }

  // A ticket bumped as a whole has no unbumped line; one with mixed lines would appear in both
  // queries, so de-duplicate by line id.
  const rows = new Map<string, z.infer<typeof lineRow>>();
  for (const row of lineRow.array().parse([...(active.data ?? []), ...(bumped.data ?? [])])) {
    rows.set(row.id, row);
  }

  // `orders.opened_by` points at auth.users, so the names come from a second query.
  const openerIds = [...new Set([...rows.values()].map((r) => r.orders.opened_by))];
  const members = new Map<string, string>();
  if (openerIds.length > 0) {
    const res = await supabase
      .from("tenant_members")
      .select("user_id,display_name")
      .eq("tenant_id", tenant.id)
      .in("user_id", openerIds);
    if (res.error) throw new Error(`Failed to load the station snapshot: ${res.error.message}`);
    for (const m of memberRow.array().parse(res.data)) members.set(m.user_id, m.display_name);
  }

  const orders = new Map<string, TicketOrder>();
  for (const { orders: o } of rows.values()) {
    orders.set(o.id, {
      number: o.number,
      tableLabel: o.dining_tables?.label ?? "—",
      openerName: shortName(members.get(o.opened_by)),
    });
  }

  return {
    tenantId: tenant.id,
    station,
    serverTime: serverNow.toISOString(),
    timeZone: tenant.timezone,
    // Only the ticket fields leave the server: not `opened_by` (a user id) nor the order status.
    tickets: groupTickets(
      [...rows.values()].map((r) => ({
        id: r.id,
        order_id: r.order_id,
        send_batch: r.send_batch,
        station: r.station,
        name: r.name,
        quantity: r.quantity,
        note: r.note,
        status: r.status,
        sent_at: r.sent_at,
        ready_at: r.ready_at,
        bumped_at: r.bumped_at,
        void_reason: r.void_reason,
      })),
      orders,
    ),
  };
}
