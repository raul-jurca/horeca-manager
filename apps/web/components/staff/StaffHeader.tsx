import type { TenantRole } from "@repo/shared";
import { signOut } from "@/app/r/[tenant]/login/actions";

/**
 * Top bar for every staff screen (/pos, /manage).
 *
 * Server Component. Props:
 * - `tenantName`: restaurant display name.
 * - `tenantSlug`: tenant slug, sent as hidden `tenant` to the sign-out action.
 * - `userEmail`: signed-in user's email, or `null` (shows "Signed in").
 * - `role`: the user's role at this tenant, shown as a text badge.
 *
 * Get all four from `requireMember(slug, roles)`:
 * `{ tenant, user, role }` -> `tenant.name`, `tenant.slug`, `user.email`, `role`.
 */
export function StaffHeader({
  tenantName,
  tenantSlug,
  userEmail,
  role,
}: {
  tenantName: string;
  tenantSlug: string;
  userEmail: string | null;
  role: TenantRole;
}) {
  return (
    <header className="border-b border-neutral-200 bg-white px-4 py-2">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-h-11 flex-1 content-center text-base font-semibold">{tenantName}</p>
        <p className="flex min-h-11 items-center gap-2 text-sm text-neutral-700">
          <span className="rounded-full border border-neutral-400 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide">
            {role}
          </span>
          <span className="max-w-[16rem] truncate">{userEmail ?? "Signed in"}</span>
        </p>
        <form action={signOut}>
          <input type="hidden" name="tenant" value={tenantSlug} />
          <button
            type="submit"
            className="min-h-11 min-w-11 rounded-lg border border-neutral-400 px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
          >
            Sign out
          </button>
        </form>
      </div>
    </header>
  );
}
