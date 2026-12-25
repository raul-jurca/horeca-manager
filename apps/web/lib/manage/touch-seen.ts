import "server-only";
import { createAfterResponseClient } from "@/lib/supabase/server";

/**
 * "Last active" (spec 006 AC 22): call `touch_member_seen` from the staff layouts without making the page wait.
 * The database writes only when the stored value is more than 5 minutes old, and the call is a definer that
 * touches the caller's own active membership only. It never fails the page: every failure is swallowed.
 * Layouts do not re-render on soft navigation, so this runs once per page load or layout mount, which is
 * enough for "Last active".
 *
 * Why not `after()`: Next flips the phase of EVERY request store in which `after()` was called to `after` the
 * moment the response closes, and a layout and its page share one store. When a request closes early (the client
 * aborts a navigation or a prefetch) while the page is still rendering, the page's `cookies()` then throws "used
 * `cookies()` inside `after()` while rendering" (seen in `requireManagePage`). So no `after()` here: the client is a
 * snapshot one (cookies read now, nothing written back), the call is started and not awaited, and its promise
 * never rejects.
 */
export async function touchMemberSeen(tenantId: string): Promise<void> {
  try {
    const supabase = await createAfterResponseClient();
    void Promise.resolve(supabase.rpc("touch_member_seen", { p_tenant_id: tenantId })).catch(() => {
      // best effort
    });
  } catch {
    // best effort
  }
}
