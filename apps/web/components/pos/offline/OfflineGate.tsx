"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Notice } from "@/components/ui";
import { pwaCopy } from "@/lib/copy/pwa";
import { useOffline } from "./OfflineProvider";

// The table map and an order screen can queue changes (spec 007 AC 31), on either host form (`/r/<slug>` prefix or none).
const OFFLINE_SCREENS = /^(?:\/r\/[^/]+)?\/pos(?:\/tables\/[^/]+)?\/?$/;

/** Whether a path is a screen that keeps working offline. Pure. */
export const worksOffline = (pathname: string): boolean => OFFLINE_SCREENS.test(pathname);

/**
 * Every POS screen but the map and the order screen needs a connection (spec 007 AC 31): the bill, payments, the
 * kitchen display, reservations, the queue and the order lists. While the device is offline they keep their content,
 * are made inert (nothing can be pressed) and a notice says "Needs a connection".
 *
 * It does not wrap the page (see `OfflineController`): it marks the element with `targetId` as inert from an effect.
 */
export function OfflineGate({ targetId }: { targetId: string }) {
  const { online, enabled } = useOffline();
  const pathname = usePathname();
  const blocked = enabled && !online && !worksOffline(pathname);
  useEffect(() => {
    const el = document.getElementById(targetId);
    if (!el || !blocked) return;
    el.setAttribute("inert", "");
    el.setAttribute("aria-disabled", "true");
    el.dataset.needsConnection = "true";
    return () => {
      el.removeAttribute("inert");
      el.removeAttribute("aria-disabled");
      delete el.dataset.needsConnection;
    };
  }, [blocked, targetId]);
  return blocked ? (
    <Notice tone="warning" className="mx-4 mt-3 sm:mx-6">
      {pwaCopy.offline.needsConnection}
    </Notice>
  ) : null;
}
