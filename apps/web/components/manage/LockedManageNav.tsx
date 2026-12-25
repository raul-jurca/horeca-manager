import { MANAGE_COPY } from "@/lib/copy/manage";
import { MANAGE_NAV } from "@/lib/domain/manage-nav";
import { LockIcon } from "@/components/ui";
import { MANAGE_NAV_ICONS } from "./manage-icons";

/**
 * The blurred Admin sidebar behind the password form (design screen 11). UI ONLY, no authority: it holds no
 * links, is hidden from assistive tech and `inert`, and the server checks every request (spec 006 AC 4).
 * Lists every entry on purpose (it is a picture of the area, not a plan check). Shown from `lg`; on a phone the form stands alone (screen M13).
 */
export function LockedManageNav() {
  return (
    <div
      aria-hidden="true"
      inert
      className="hidden w-64 shrink-0 select-none space-y-1 blur-[3px] lg:block"
      data-testid="locked-nav"
    >
      {MANAGE_NAV.map((e) => (
        <div
          key={e.path}
          className="flex min-h-11 items-center gap-3 rounded-lg px-4 text-body font-medium text-ink-muted"
        >
          {MANAGE_NAV_ICONS[e.key]}
          <span className="flex-1">{MANAGE_COPY.shell.nav[e.key]}</span>
          <LockIcon size={16} />
        </div>
      ))}
    </div>
  );
}
