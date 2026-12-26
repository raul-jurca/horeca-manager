import "server-only";
import { z } from "zod";
import {
  manageTableCodeSchema,
  replaceTableCodeInputSchema,
  replaceTableCodeResultSchema,
  type ManageTableCode,
} from "@repo/shared";
import { createClient } from "@/lib/supabase/server";
import { first, runManage } from "./run";
import {
  TABLES_ACTION_ERRORS,
  fieldOfTablesIssue,
  mapTablesRpcError,
  type TablesActionError,
  type TablesActionResult,
} from "./tables-errors";

/**
 * The table codes of `/manage/qr` (spec 008 AC 4, 5). Reads and writes go through the owner's or manager's own client
 * and the definers `manage_table_codes` and `manage_replace_table_code`, which check the role, the plan feature
 * `guest_requests` and the manage session themselves. The tenant is the route's, never the client's.
 */

/** Every table on the floor with its code, grouped by area then label. */
export async function listTableCodes(tenantId: string): Promise<ManageTableCode[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("manage_table_codes", { p_tenant_id: tenantId });
  if (error) throw new Error(`manage_table_codes failed (${error.code ?? "no code"})`);
  return z.array(manageTableCodeSchema).parse(data ?? []);
}

/**
 * Replace the code of one table: the old token stops existing at once (AC 5). Answers the table id only; the page
 * refreshes and shows the new code. The definer writes `table_code_replaced` to the activity log (label only).
 */
export async function replaceTableCode(
  slug: string,
  input: unknown,
): Promise<TablesActionResult<{ table_id: string }>> {
  const r = await runManage({
    slug,
    feature: "guest_requests",
    errors: { map: mapTablesRpcError, field: fieldOfTablesIssue },
    schema: replaceTableCodeInputSchema,
    input,
    call: ({ ctx, supabase }, a) =>
      supabase.rpc("manage_replace_table_code", {
        p_tenant_id: ctx.tenant.id,
        p_table_id: a.table_id,
      }),
    shape: (d) => {
      const row = replaceTableCodeResultSchema.safeParse(first(d));
      return row.success ? { table_id: row.data.table_id } : null;
    },
    tags: () => [],
  });
  if (r.ok) return r;
  // `runManage` types its failures loosely; a key this area does not know is `unavailable`.
  if (!(TABLES_ACTION_ERRORS as readonly string[]).includes(r.error)) {
    return { ok: false, error: "unavailable" };
  }
  const detail = (r as { detail?: unknown }).detail;
  return {
    ok: false,
    error: r.error as TablesActionError,
    ...(typeof detail === "string" ? { detail } : {}),
  };
}
