import "server-only";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * "Last active" (spec 006 AC 22): call `touch_member_seen` AFTER the response, from the staff layouts. The
 * database writes only when the stored value is more than 5 minutes old, and the call is a definer that
 * touches the caller's own active membership only. It never blocks the page and never fails it: the client is
 * Layouts do not re-render on soft navigation, so this runs once per page load or layout mount, which is
 * enough for "Last active". The client is made before `after` (cookies cannot be read inside it) and every failure is swallowed.
 */
export async function touchMemberSeen(tenantId: string): Promise<void> {
  try {
    const supabase = await createClient();
    after(async () => {
      try {
        await supabase.rpc("touch_member_seen", { p_tenant_id: tenantId });
      } catch {
        // best effort
      }
    });
  } catch {
    // best effort
  }
}
