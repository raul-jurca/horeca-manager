"use server";

import { revalidatePath } from "next/cache";
import {
  ACCOUNT_ERROR_CODES,
  tenantSlugSchema,
  updateDisplayNameInputSchema,
  type Theme,
} from "@repo/shared";
import { changePassword, saveTheme } from "@/lib/account/core";
import { tenantActor } from "@/lib/account/tenant-actor";
import type { AccountResult } from "@/lib/account/types";
import { guardDemoAccount } from "@/lib/auth/demo";
import { requireMember } from "@/lib/auth/require-member";
import { createClient } from "@/lib/supabase/server";

type ThemeResult = AccountResult<{ theme: Theme; persisted: boolean }>;

function text(formData: FormData, name: string): string | undefined {
  const v = formData.get(name);
  return typeof v === "string" ? v : undefined;
}

/** The slug of the page, from the hidden `tenant` field. It is only a slug: the server resolves the tenant. */
function slugOf(formData: FormData): string | null {
  const slug = tenantSlugSchema.safeParse(text(formData, "tenant"));
  return slug.success ? slug.data : null;
}

/**
 * Change the display name for THIS restaurant (AC 2). The demo guard runs first; `update_my_display_name`
 * refuses demo accounts again, and only the current tenant's row changes. Use with useActionState.
 */
export async function updateDisplayName(
  _prev: AccountResult<{ name: string }> | null,
  formData: FormData,
): Promise<AccountResult<{ name: string }>> {
  const parsed = updateDisplayNameInputSchema.safeParse({
    tenant: text(formData, "tenant"),
    name: text(formData, "name"),
  });
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const member = await requireMember(parsed.data.tenant, undefined, { next: "/account" });
  const locked = guardDemoAccount(member.tenant);
  if (locked) return locked;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("update_my_display_name", {
    p_tenant_id: member.tenant.id,
    p_name: parsed.data.name,
  });
  if (error) {
    switch (error.code) {
      case ACCOUNT_ERROR_CODES.demo_account_locked:
        return { ok: false, error: "demo_account_locked" };
      case ACCOUNT_ERROR_CODES.invalid_input:
        return { ok: false, error: "invalid_input" };
      case ACCOUNT_ERROR_CODES.forbidden:
        return { ok: false, error: "forbidden" };
      default:
        return { ok: false, error: "unavailable" };
    }
  }
  return { ok: true, data: { name: typeof data === "string" ? data : parsed.data.name } };
}

/** Change the password (AC 3): demo guard, current password, new password, other sessions signed out. */
export async function changeMyPassword(
  _prev: AccountResult | null,
  formData: FormData,
): Promise<AccountResult> {
  const slug = slugOf(formData);
  if (!slug) return { ok: false, error: "invalid_input" };
  const who = await tenantActor(slug);
  if (!who.ok) return who;
  return changePassword(who.actor, {
    current_password: text(formData, "current_password"),
    new_password: text(formData, "new_password"),
    confirm_password: text(formData, "confirm_password"),
  });
}

/**
 * Save the theme (AC 4). A demo account shares one row with every visitor, so nothing is written for it
 * (`persisted: false`) and the page keeps the choice in the browser.
 */
export async function updateTheme(
  _prev: ThemeResult | null,
  formData: FormData,
): Promise<ThemeResult> {
  const slug = slugOf(formData);
  if (!slug) return { ok: false, error: "invalid_input" };
  const who = await tenantActor(slug);
  if (!who.ok) return who;
  const saved = await saveTheme(who.actor, { theme: text(formData, "theme") });
  // Saving sets no cookie, so Next would not re-render the page: refresh it so the layout applies the new theme now.
  if (saved.ok && saved.data.persisted) revalidatePath("/r/[tenant]/account", "layout");
  return saved;
}
