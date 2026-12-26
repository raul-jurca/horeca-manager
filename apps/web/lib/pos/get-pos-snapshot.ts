import "server-only";
import {
  LINE_STATUSES,
  areaSchema,
  diningTableSchema,
  lineStatusSchema,
  mapElementSchema,
  orderSchema,
  type LineStatus,
} from "@repo/shared";
import { z } from "zod";
import { requireFeature } from "@/lib/plans/require-feature";
import { POS_READ_ROLES } from "./run-pos-action";
import { createClient } from "@/lib/supabase/server";
import type { LineCounts, PosMapArea, PosSnapshot } from "./types";

const areaRow = areaSchema.pick({ id: true, name: true, grid_width: true, grid_height: true });
const tableRow = diningTableSchema.pick({
  id: true,
  area_id: true,
  label: true,
  seats: true,
  shape: true,
  width: true,
  height: true,
  pos_x: true,
  pos_y: true,
});
const elementRow = mapElementSchema.pick({
  id: true,
  area_id: true,
  kind: true,
  pos_x: true,
  pos_y: true,
  width: true,
  height: true,
  label: true,
});
const orderRow = orderSchema
  .pick({
    id: true,
    table_id: true,
    status: true,
    guest_count: true,
    bill_requested_at: true,
    opened_at: true,
    version: true,
  })
  .extend({ order_lines: z.array(z.object({ status: lineStatusSchema })) });

export function emptyLineCounts(): LineCounts {
  return Object.fromEntries(LINE_STATUSES.map((s) => [s, 0])) as LineCounts;
}

export function countLines(lines: readonly { status: LineStatus }[]): LineCounts {
  const counts = emptyLineCounts();
  for (const line of lines) counts[line.status] += 1;
  return counts;
}

/**
 * Everything the table map needs: areas with their canvas size, tables (shape, size, position),
 * map elements, each table's open order (if any)
 * with line counts by status, and the server time for clock correction (spec AC 15).
 *
 * Request-time, with the signed-in user's client (RLS applies). Never cached. The tenant comes
 * from the route `slug`; any member, host included, may read. Call it behind <Suspense>.
 */
export async function getPosSnapshot(slug: string): Promise<PosSnapshot> {
  const { tenant } = await requireFeature(slug, "pos", POS_READ_ROLES);
  return loadPosSnapshot(tenant.id);
}

/**
 * The same snapshot for a caller that has already passed the gate (`getPosSnapshotAction`). It must not gate
 * again: a second plan read can see a plan that changed in between, and its `forbidden()` would replace the
 * whole page with the 403 view instead of returning "Not in your plan" as a value.
 */
export async function loadPosSnapshot(tenantId: string): Promise<PosSnapshot> {
  const supabase = await createClient();

  const [areas, tables, elements, orders] = await Promise.all([
    supabase
      .from("areas")
      .select("id,name,grid_width,grid_height")
      .eq("tenant_id", tenantId)
      .order("sort_order")
      .order("name"),
    supabase
      .from("dining_tables")
      .select("id,area_id,label,seats,shape,width,height,pos_x,pos_y")
      .eq("tenant_id", tenantId)
      // spec 003 amendment 6 AC 2: an archived table is on no map (it stays readable for history elsewhere)
      .is("archived_at", null)
      .order("label"),
    supabase
      .from("map_elements")
      .select("id,area_id,kind,pos_x,pos_y,width,height,label")
      .eq("tenant_id", tenantId)
      .order("id"),
    supabase
      .from("orders")
      .select(
        "id,table_id,status,guest_count,bill_requested_at,opened_at,version,order_lines(status)",
      )
      .eq("tenant_id", tenantId)
      .eq("status", "open"),
  ]);
  for (const r of [areas, tables, elements, orders]) {
    if (r.error) throw new Error(`Failed to load the POS snapshot: ${r.error.message}`);
  }

  const openByTable = new Map(
    orderRow
      .array()
      .parse(orders.data)
      .map((o) => [o.table_id, o] as const),
  );
  const tablesByArea = new Map<string, PosMapArea["tables"]>();
  for (const t of tableRow.array().parse(tables.data)) {
    if (t.area_id === null) continue; // only an archived table has no area; the query already excludes those
    const open = openByTable.get(t.id);
    const list = tablesByArea.get(t.area_id) ?? [];
    list.push({
      id: t.id,
      label: t.label,
      seats: t.seats,
      shape: t.shape,
      width: t.width,
      height: t.height,
      pos_x: t.pos_x,
      pos_y: t.pos_y,
      order: open
        ? {
            id: open.id,
            status: open.status,
            guest_count: open.guest_count,
            bill_requested_at: open.bill_requested_at,
            opened_at: open.opened_at,
            version: open.version,
            lineCounts: countLines(open.order_lines),
          }
        : null,
    });
    tablesByArea.set(t.area_id, list);
  }

  const elementsByArea = new Map<string, PosMapArea["elements"]>();
  for (const { area_id, ...el } of elementRow.array().parse(elements.data)) {
    elementsByArea.set(area_id, [...(elementsByArea.get(area_id) ?? []), el]);
  }

  return {
    tenantId: tenantId,
    serverTime: new Date().toISOString(),
    areas: areaRow
      .array()
      .parse(areas.data)
      .map((a) => ({
        id: a.id,
        name: a.name,
        grid_width: a.grid_width,
        grid_height: a.grid_height,
        tables: tablesByArea.get(a.id) ?? [],
        elements: elementsByArea.get(a.id) ?? [],
      })),
  };
}
