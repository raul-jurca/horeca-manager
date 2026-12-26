"use server";

import { clearReauthToken } from "@/lib/auth/reauth-token";
import { redirect } from "next/navigation";
import { acceptInviteInputSchema, acceptInviteResultSchema } from "@repo/shared";
import { setNewPassword } from "@/lib/account/core";
import { homePathForRole } from "@/lib/auth/roles";
import { mapInviteRpcError, type InviteResult } from "@/lib/invite/errors";
import { currentInvitee } from "@/lib/invite/load";
import { tenantHref } from "@/lib/routing/tenant-path.server";
import { refusal } from "@/lib/rate-limit/result";
import { requestIp, takeRateLimits } from "@/lib/rate-limit/take";
import { signOutEndingManageSessions } from "@/lib/auth/sign-out";
import { createClient } from "@/lib/supabase/server";

function text(formData: FormData, name: string): string | undefined {
  const v = formData.get(name);
  return typeof v === "string" && v !== "" ? v : undefined;
}

/**
 * Accept an owner invite (spec 010 AC 10). Everything but the invite id and the typed name comes from the
 * session: who is calling, and whether this is a new invitee.
 *
 * 1. Zod parse of the id and display name (trimmed, 1 to 40 characters).
 * 2. The session (`getUser`). Signed out: `signed_out`.
 * 3. Someone with no password yet (`my_has_password()` is false: a new invitee) must first choose a password with
 *    the AC 3 rules, typed twice (`setNewPassword`). It runs before `accept_invite` on purpose: if accepting
 *    is then refused, nothing was granted and the user only has a password for their own verified address.
 * 4. `accept_invite` runs as the user (the authenticated client, not the service role). It checks the verified
 *    email, the invite's state and the demo rule, takes the row lock, inserts or promotes the member and
 *    writes the audit rows in one transaction. Its error codes are mapped to `InviteError`.
 * 5. Redirect to the restaurant's manage area on the current host's URL form (`/manage` re-asks the password).
 *
 * Returns only on an error. Use with useActionState.
 */
export async function acceptInvite(
  _prev: InviteResult | null,
  formData: FormData,
): Promise<InviteResult> {
  const parsed = acceptInviteInputSchema.safeParse({
    invite_id: text(formData, "invite_id"),
    display_name: text(formData, "display_name"),
  });
  if (!parsed.success) {
    return { ok: false, error: "invalid_input", detail: parsed.error.issues[0]?.message };
  }

  // Before the session lookup, the password and the definer call (spec 007 AC 10, 11).
  const limited = await takeRateLimits({ bucket: "invite-accept.ip", value: await requestIp() });
  if (!limited.ok) return refusal(limited, { ok: false, error: "unavailable" });

  const supabase = await createClient();
  const me = await currentInvitee(supabase);
  if (!me) return { ok: false, error: "signed_out" };

  if (me.needsPassword) {
    const done = await setNewPassword(
      { supabase, userId: me.userId, locked: false },
      {
        new_password: text(formData, "new_password"),
        confirm_password: text(formData, "confirm_password"),
      },
    );
    if (!done.ok) return done;
  }

  const { data, error } = await supabase.rpc("accept_invite", {
    p_invite_id: parsed.data.invite_id,
    p_display_name: parsed.data.display_name,
  });
  if (error) return { ok: false, error: mapInviteRpcError(error.code) };
  const row = acceptInviteResultSchema.safeParse(data?.[0]);
  if (!row.success) return { ok: false, error: "unavailable" };

  redirect(await tenantHref(row.data.tenant_slug, homePathForRole(row.data.member_role)));
}

/** Sign this browser out and come back to the invite page (the "signed in as another email" way out). */
export async function signOutOfInvite(formData: FormData): Promise<void> {
  const id = acceptInviteInputSchema.shape.invite_id.safeParse(text(formData, "invite_id"));
  await clearReauthToken("manage");
  await signOutEndingManageSessions(await createClient());
  redirect(id.success ? `/invite/${id.data.toLowerCase()}` : "/");
}
