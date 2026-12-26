"use client";

import { useState, useSyncExternalStore } from "react";
import { subscribePush } from "@/app/r/[tenant]/queue/actions";
import { CheckIcon, PendingButton } from "@/components/ui";
import { queueCopy } from "@/lib/copy/queue";
import { storeEntry } from "@/lib/queue/guest-storage";
import { browserIphoneNeedsInstall } from "@/lib/pwa/install";
import { askPermission, browserPushSupported, subscribeBrowser } from "@/lib/queue/push-client";

const noSubscribe = () => () => {};

type State = "idle" | "working" | "on" | "denied" | "failed";

/**
 * "Notify me when it's my turn" (spec 005 AC 9). The button shows only when the server has VAPID keys
 * (`publicKey` is a prop) AND this browser has service workers and `PushManager`; otherwise the page says to keep
 * it open. A final answer of the browser (blocked) or of the server (a refused subscription) is said in words.
 */
export function NotifyMe({
  slug,
  token,
  publicKey,
  subscribed,
}: {
  slug: string;
  token: string;
  publicKey: string | null;
  /** The guest already turned it on at the join form. */
  subscribed: boolean;
}) {
  const supported = useSyncExternalStore(noSubscribe, browserPushSupported, () => false);
  const iphoneInstall = useSyncExternalStore(noSubscribe, browserIphoneNeedsInstall, () => false);
  const [state, setState] = useState<State>("idle");
  const copy = queueCopy.notify;

  // iPhone Safari allows Web Push only for an installed web app (spec 007 AC 27): say how, instead of the button.
  if (publicKey && iphoneInstall && !subscribed) {
    return (
      <p data-testid="iphone-install-hint" className="text-body text-ink-muted">
        {copy.iphoneInstall}
      </p>
    );
  }
  if (!publicKey || !supported) {
    return <p className="text-body text-ink-muted">{queueCopy.live.keepOpen}</p>;
  }
  // derived, not seeded: `subscribed` is false while hydrating and true once the browser storage is read
  if (subscribed || state === "on") {
    return (
      <p className="flex items-center gap-2 text-body font-medium text-ink">
        <CheckIcon size={18} />
        {copy.subscribed}
      </p>
    );
  }

  async function enable() {
    if (!publicKey) return;
    setState("working");
    const permission = await askPermission();
    if (permission !== "granted") {
      setState("denied");
      return;
    }
    const keys = await subscribeBrowser(publicKey);
    const saved = keys ? await subscribePush(slug, { token, ...keys }).catch(() => null) : null;
    if (saved?.ok) {
      storeEntry(slug, { token, push: true });
      setState("on");
    } else {
      setState("failed");
    }
  }

  return (
    <div className="space-y-2">
      <PendingButton
        variant="outline"
        size="lg"
        className="w-full"
        pending={state === "working"}
        pendingLabel={copy.working}
        onClick={() => void enable()}
      >
        {copy.enable}
      </PendingButton>
      <p role="status" className="text-body-sm text-ink-muted">
        {state === "denied"
          ? `${copy.denied}. ${queueCopy.live.keepOpen}`
          : state === "failed"
            ? copy.failed
            : queueCopy.live.keepOpen}
      </p>
    </div>
  );
}
