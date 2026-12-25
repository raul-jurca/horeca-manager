"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { isManagePathname } from "@/lib/domain/manage-area";

/** Where the `pagehide` beacon goes (a route handler: a Server Action cannot be called from a beacon). */
export const MANAGE_LEAVE_BEACON = "/api/manage/leave";
/** Where a mounted page tells the server it is on screen (undoes the previous page's beacon on a reload). */
export const MANAGE_STAY_URL = "/api/manage/stay";
/** Where the client exit goes: clears the cookie (a route handler, found from any page; see the route). */
export const MANAGE_REVOKE_URL = "/api/manage/revoke";

/**
 * Revokes the manage token when the user leaves `/manage` in ways the proxy cannot see (spec 006 AC 3,
 * decision U16). Renders nothing; mounted once in the unlocked `/manage` layout, which persists while the user
 * moves between `/manage` pages and unmounts when they leave the area.
 *
 * - **Unmount** (a client-side navigation to `/pos`, `/account` ...): after a tick, if the address is no longer
 *   under `/manage`, POST `MANAGE_REVOKE_URL`. The tick matters twice: the URL is updated just after the unmount,
 *   and React Strict Mode unmounts and remounts once in development, where the address is still `/manage`
 *   and nothing is revoked.
 * - **`pagehide`** (tab closed, reload, full page load): send a beacon that shortens the token to a few
 *   seconds. It does not clear it, because a reload or a full load of another `/manage` page fires `pagehide`
 *   too; the page that replaces this one calls `MANAGE_STAY_URL` on mount to slide the token back. A closed tab
 *   has no replacement page and locks after the grace.
 *
 * Full document loads of other staff pages are revoked by the proxy; the 10-minute idle timeout is the
 * backstop for everything else.
 */
export function ManageExit({ tenantSlug }: { tenantSlug: string }) {
  const pathname = usePathname();
  // On mount and on every move inside /manage: the user is here, slide the token. The proxy slides only on page
  // loads (it cannot tell a production prefetch from a client navigation), so this is what keeps a session of
  // client-side clicks open. It also undoes the previous page's beacon after a reload.
  useEffect(() => {
    void fetch(MANAGE_STAY_URL, { method: "POST", keepalive: true }).catch(() => {});
  }, [pathname]);
  useEffect(() => {
    const onPageHide = () => {
      navigator.sendBeacon?.(MANAGE_LEAVE_BEACON);
    };
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      setTimeout(() => {
        if (!isManagePathname(window.location.pathname, tenantSlug)) {
          void fetch(MANAGE_REVOKE_URL, { method: "POST", keepalive: true }).catch(() => {});
        }
      }, 50);
    };
  }, [tenantSlug]);
  return null;
}
