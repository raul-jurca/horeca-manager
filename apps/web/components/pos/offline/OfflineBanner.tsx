"use client";

import { useState } from "react";
import { AlertIcon, Badge, Button, ClockIcon, Modal, cn } from "@/components/ui";
import { pwaCopy } from "@/lib/copy/pwa";
import { NeedsAttention } from "./NeedsAttention";
import { useOffline } from "./OfflineProvider";

/**
 * The POS header's offline banner (spec 007 AC 30): "Offline: N changes not sent", "Back online, sending…" while the
 * replay runs, "Sign in again to send N changes" when the session is gone, and "N changes need attention" with a
 * "Review" button when the server refused something. Hidden when the queue is empty. The wrapper is always in the
 * page, so a screen reader announces the text when it appears. State is an icon and a word, never colour alone.
 */
export function OfflineBanner() {
  const offline = useOffline();
  const [reviewing, setReviewing] = useState(false);
  const total = offline.items.length;
  const attention = offline.items.filter((i) => i.state === "attention").length;
  const waiting = total - attention;

  let text: string | null = null;
  let icon = <ClockIcon size={16} />;
  if (offline.enabled && total > 0) {
    if (offline.signedOut) {
      text = pwaCopy.offline.signedOut(total);
      icon = <AlertIcon size={16} />;
    } else if (offline.replaying && waiting > 0) {
      text = pwaCopy.offline.replaying;
    } else if (!offline.online && waiting > 0) {
      text = pwaCopy.offline.banner(total);
      icon = <AlertIcon size={16} />;
    } else if (attention > 0) {
      text = pwaCopy.offline.attention(attention);
      icon = <AlertIcon size={16} />;
    } else {
      // online with items waiting for the next tick
      text = pwaCopy.offline.replaying;
    }
  }

  return (
    <div role="status" data-testid="offline-banner">
      {text ? (
        <div
          className={cn(
            "flex flex-wrap items-center gap-3 border-b border-line bg-warning-soft px-4 py-2 sm:px-6",
          )}
        >
          <Badge tone="warning" icon={icon}>
            {text}
          </Badge>
          {offline.signedOut ? (
            <a
              href={offline.loginHref}
              className="inline-flex min-h-11 items-center rounded-pill px-3 text-body-sm font-medium text-ink underline focus-ring"
            >
              {pwaCopy.offline.signIn}
            </a>
          ) : null}
          {attention > 0 ? (
            <Button variant="outline" size="sm" onClick={() => setReviewing(true)}>
              {pwaCopy.offline.review}
            </Button>
          ) : null}
        </div>
      ) : null}
      <Modal
        open={reviewing && attention > 0}
        onClose={() => setReviewing(false)}
        title={pwaCopy.attention.title}
      >
        <NeedsAttention onClose={() => setReviewing(false)} />
      </Modal>
    </div>
  );
}
