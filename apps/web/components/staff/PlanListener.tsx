"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { useTenantChannel } from "@/lib/realtime/use-tenant-channel";

/**
 * Re-renders the staff layout when the tenant's plan changes (spec 013 AC 17): listens on the
 * private channel `tenant:<id>:plan` and calls `router.refresh()`, so the nav, the locked pages and
 * the buttons follow the new plan on every signed-in device. Renders nothing.
 *
 * The first SUBSCRIBED is skipped (the server just rendered fresh data); a later one means the
 * socket or token lapsed, so a switch may have been missed and the page refreshes once.
 */
export function PlanListener({ tenantId }: { tenantId: string }) {
  const router = useRouter();
  const subscribedBefore = useRef(false);
  useTenantChannel({
    tenantId,
    topic: "plan",
    onChange: () => router.refresh(),
    onSubscribed: () => {
      if (subscribedBefore.current) router.refresh();
      subscribedBefore.current = true;
    },
  });
  return null;
}
