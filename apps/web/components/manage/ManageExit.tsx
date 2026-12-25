"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { isManagePathname, manageUnlockHref } from "@/lib/domain/manage-area";

/** Where the `pagehide` beacon goes (a route handler: a Server Action cannot be called from a beacon). */
export const MANAGE_LEAVE_BEACON = "/api/manage/leave";
/** Where a mounted or re-shown page asks the server to slide the token (401: the token is gone). */
export const MANAGE_STAY_URL = "/api/manage/stay";
/** Where the client exit goes: clears the cookie (a route handler, found from any page; see the route). */
export const MANAGE_REVOKE_URL = "/api/manage/revoke";

/**
 * Keeps the manage token in step with what is on screen (spec 006 AC 3, decision U16). Renders nothing;
 * mounted once in the unlocked `/manage` layout, which persists while the user moves between `/manage` pages
 * and unmounts when they leave the area.
 *
 * - **Stay** (`MANAGE_STAY_URL`) on mount, on every move inside `/manage`, when a page is restored from the
 *   back/forward cache (`pageshow` with `persisted`) and when the tab becomes visible again (a route kept in a
 *   hidden `<Activity>` by Next 16 is re-shown without a request). The server slides a valid token and answers
 *   401 when there is none; then the page is replaced by the unlock page, so Back after a revoke never shows
 *   cached `/manage` content. While the page is being prerendered nothing is sent: it waits for
 *   `prerenderingchange`.
 * - **Unmount** (a client-side navigation to `/pos`, `/account` ...): after a tick, if the address is no longer
 *   under `/manage`, POST `MANAGE_REVOKE_URL`, but only once the last stay request has settled, so a slow stay
 *   cannot set the cookie again after the revoke. The tick matters twice: the URL is updated just after the
 *   unmount, and React Strict Mode unmounts and remounts once in development, where the address is still
 *   `/manage` and nothing is revoked.
 * - **`pagehide`** (tab closed, reload, full page load): send a beacon that shortens the token to a few
 *   seconds. It does not clear it, because a reload or a full load of another `/manage` page fires `pagehide`
 *   too; the page that replaces this one sends stay on mount. A closed tab has no replacement page and locks
 *   after the grace.
 *
 * Full document loads of other staff pages are revoked by the proxy; the 10-minute idle timeout is the
 * backstop for everything else.
 */
export function ManageExit({ tenantSlug }: { tenantSlug: string }) {
  const pathname = usePathname();
  const router = useRouter();
  /** The stay request in flight (module-wide across effects of this mount): revoke waits for it. */
  const pending = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    const stay = () => {
      if ((document as Document & { prerendering?: boolean }).prerendering) return; // sent on `prerenderingchange`
      const request = fetch(MANAGE_STAY_URL, { method: "POST", keepalive: true })
        .then((res) => {
          if (res.status !== 401) return;
          if (!isManagePathname(window.location.pathname, tenantSlug)) return;
          router.replace(
            manageUnlockHref(window.location.pathname, window.location.search, tenantSlug),
          );
        })
        .catch(() => {});
      pending.current = Promise.all([pending.current, request]);
    };
    stay();
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) stay();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") stay();
    };
    const onPrerendered = () => stay();
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("prerenderingchange", onPrerendered);
    return () => {
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("prerenderingchange", onPrerendered);
    };
    // `pathname`: every move inside /manage slides the token (the proxy slides only on page loads).
  }, [pathname, tenantSlug, router]);

  useEffect(() => {
    const onPageHide = () => {
      navigator.sendBeacon?.(MANAGE_LEAVE_BEACON);
    };
    window.addEventListener("pagehide", onPageHide);
    const settled = pending;
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      setTimeout(() => {
        if (isManagePathname(window.location.pathname, tenantSlug)) return;
        // The revoke is the LAST request: wait for a stay still in flight (its Set-Cookie could land after).
        void settled.current.then(() =>
          fetch(MANAGE_REVOKE_URL, { method: "POST", keepalive: true }).catch(() => {}),
        );
      }, 50);
    };
  }, [tenantSlug]);
  return null;
}
