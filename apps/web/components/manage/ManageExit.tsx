"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { SpinnerIcon } from "@/components/ui/icons";
import { MANAGE_COPY } from "@/lib/copy/manage";
import { isManagePathname, manageUnlockHref } from "@/lib/domain/manage-area";

/** Where the `pagehide` beacon goes (a route handler: a Server Action cannot be called from a beacon). */
export const MANAGE_LEAVE_BEACON = "/api/manage/leave";
/** Where a mounted or re-shown page asks the server to slide the token (401: the token is gone). */
export const MANAGE_STAY_URL = "/api/manage/stay";
/** Where the client exit goes: clears the cookie (a route handler, found from any page; see the route). */
export const MANAGE_REVOKE_URL = "/api/manage/revoke";
/** How long a stay request may take before the page counts as unverified. */
export const MANAGE_STAY_TIMEOUT_MS = 5_000;

/**
 * Keeps the manage token in step with what is on screen (spec 006 AC 3, decision U16), and hides `/manage`
 * content that was restored from a cache until the server confirms the token. Wraps the unlocked `/manage`
 * layout, which persists while the user moves between `/manage` pages and unmounts when they leave the area.
 *
 * - **Stay** (`MANAGE_STAY_URL`) on mount, on every move inside `/manage`, when a page is restored from the
 *   back/forward cache (`pageshow` with `persisted`), when the tab becomes visible again, and when a route kept
 *   in a hidden `<Activity>` by Next 16 is shown again. The server slides a valid token and answers 204; anything
 *   else means the token cannot be trusted. While the page is being prerendered nothing is sent: it waits for
 *   `prerenderingchange`.
 * - **Cover** (re-show and restore only, never the first load, which the server already checked): the content is
 *   made `inert` and an opaque, focus-holding cover with `aria-busy` is put over it until stay answers 204. A 401,
 *   any other status, a network error or no answer within `MANAGE_STAY_TIMEOUT_MS` replaces the page with the
 *   unlock page (the cover stays up meanwhile, also when that navigation cannot complete, e.g. offline). So Back
 *   after a revoke never shows cached `/manage` content, even for the length of a request. A normal slide (mount,
 *   a move inside `/manage`) replaces the page only on a 401.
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
export function ManageExit({ tenantSlug, children }: { tenantSlug: string; children?: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [covered, setCovered] = useState(false);
  const cover = useRef<HTMLDivElement>(null);
  /** The stay requests in flight (all of them): revoke waits for them. */
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  /** Set when the next stay follows a re-show; consumed by that stay. */
  const reshown = useRef(false);
  const mounted = useRef(false);

  // A route kept in a hidden `<Activity>` has its effects cleaned up and re-run when shown again, with its
  // state kept: a run after the first one is a re-show. (Declared first: it runs before the stay effect.)
  useEffect(() => {
    if (mounted.current) {
      reshown.current = true;
      setCovered(true);
    }
    mounted.current = true;
  }, []);

  useEffect(() => {
    const stay = (withCover: boolean) => {
      if ((document as Document & { prerendering?: boolean }).prerendering) return; // sent on `prerenderingchange`
      const covering = withCover || reshown.current;
      reshown.current = false;
      if (covering) setCovered(true);
      const unlock = () => {
        if (!isManagePathname(window.location.pathname, tenantSlug)) return; // already on its way out
        router.replace(
          manageUnlockHref(window.location.pathname, window.location.search, tenantSlug),
        );
      };
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), MANAGE_STAY_TIMEOUT_MS);
      const request = fetch(`${MANAGE_STAY_URL}?tenant=${encodeURIComponent(tenantSlug)}`, {
        method: "POST",
        keepalive: true,
        signal: abort.signal,
      })
        .then((res) => {
          if (res.status === 204) {
            if (covering) setCovered(false);
          } else if (covering || res.status === 401) unlock();
        })
        .catch(() => {
          if (covering) unlock(); // network error or timeout: the page cannot be trusted
        })
        .finally(() => clearTimeout(timer));
      pending.current = Promise.all([pending.current, request]);
    };
    stay(false);
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) stay(true);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") stay(true);
    };
    const onPrerendered = () => stay(false);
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

  // Hold the focus on the cover while it is up (the content below is inert, so Tab has nowhere else to go).
  useEffect(() => {
    if (covered) cover.current?.focus();
  }, [covered]);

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

  return (
    <>
      {/* `display: contents`: the wrapper adds no box, so the layout of the children is unchanged. */}
      <div style={{ display: "contents" }} inert={covered} aria-hidden={covered || undefined}>
        {children}
      </div>
      {covered ? (
        <div
          ref={cover}
          role="status"
          aria-busy="true"
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === "Tab") e.preventDefault(); // the focus stays on the cover
          }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-canvas text-ink outline-none"
        >
          <SpinnerIcon className="size-6 text-ink-muted" aria-hidden="true" />
          <p className="text-body font-semibold">{MANAGE_COPY.shell.checking}</p>
        </div>
      ) : null}
    </>
  );
}
