"use server";

import { revalidatePath } from "next/cache";
import type { Theme } from "@repo/shared";
import { changePassword, saveTheme } from "@/lib/account/core";
import { isDemoOnlyAccount, loadMyTenants } from "@/lib/account/memberships";
import type { AccountError, AccountResult } from "@/lib/account/types";
import type { AdminActionError } from "@/lib/auth/admin-types";
import { requireAdminResult } from "@/lib/auth/require-admin";
import { createClient } from "@/lib/supabase/server";

type ThemeResult = AccountResult<{ theme: Theme; persisted: boolean }>;

function text(formData: FormData, name: string): string | undefined {
  const v = formData.get(name);
  return typeof v === "string" ? v : undefined;
}

/** The admin guard's error as an account error. */
function gateError(error: AdminActionError): AccountError {
  switch (error) {
    case "signed_out":
    case "forbidden":
    case "reauth_required":
    case "unavailable":
      return error;
    default:
      return "forbidden";
  }
}

/** Change the platform admin's password (AC 3). The admin guard includes the re-auth token. */
export async function changeAdminPassword(
  _prev: AccountResult | null,
  formData: FormData,
): Promise<AccountResult> {
  const gate = await requireAdminResult();
  if (!gate.ok) return { ok: false, error: gateError(gate.error) };
  const supabase = await createClient();
  const tenants = await loadMyTenants(supabase, gate.data.userId);
  if (!tenants) return { ok: false, error: "unavailable" };
  return changePassword(
    { supabase, userId: gate.data.userId, locked: isDemoOnlyAccount(tenants) },
    {
      current_password: text(formData, "current_password"),
      new_password: text(formData, "new_password"),
      confirm_password: text(formData, "confirm_password"),
    },
  );
}

/** Save the platform admin's theme (AC 4). An admin that only belongs to demo restaurants saves nothing. */
export async function updateAdminTheme(
  _prev: ThemeResult | null,
  formData: FormData,
): Promise<ThemeResult> {
  const gate = await requireAdminResult();
  if (!gate.ok) return { ok: false, error: gateError(gate.error) };
  const supabase = await createClient();
  const tenants = await loadMyTenants(supabase, gate.data.userId);
  if (!tenants) return { ok: false, error: "unavailable" };
  const saved = await saveTheme(
    { supabase, userId: gate.data.userId, locked: isDemoOnlyAccount(tenants) },
    { theme: text(formData, "theme") },
  );
  // Saving sets no cookie, so Next would not re-render the page: refresh it so the layout applies the new theme now.
  if (saved.ok && saved.data.persisted) revalidatePath("/admin", "layout");
  return saved;
}
