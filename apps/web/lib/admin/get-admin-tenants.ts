import "server-only";
import { cache } from "react";
import { forbidden, notFound } from "next/navigation";
import {
  ADMIN_ERROR_CODES,
  adminTenantRowSchema,
  idSchema,
  type AdminTenantRow,
} from "@repo/shared";
import { createClient } from "@/lib/supabase/server";

/**
 * Every restaurant with its plan and money format (`admin_list_tenants()`, platform admin only: the
 * function raises 42501 for anyone else). Never cached across requests: the answer depends on the
 * caller, and the page must show a currency change at once. Deduplicated within one request.
 * Call `requireAdmin()` first; this is the data read, not the guard.
 */
export const getAdminTenants = cache(async (): Promise<AdminTenantRow[]> => {
  const { data, error } = await (await createClient()).rpc("admin_list_tenants");
  if (error) {
    if (error.code === ADMIN_ERROR_CODES.forbidden) forbidden();
    throw new Error(`Failed to load tenants: ${error.message}`);
  }
  return adminTenantRowSchema.array().parse(data);
});

/** One restaurant by id (a malformed or unknown id is a 404). */
export async function getAdminTenant(id: string): Promise<AdminTenantRow> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) notFound();
  const row = (await getAdminTenants()).find((t) => t.id === parsed.data);
  if (!row) notFound();
  return row;
}
