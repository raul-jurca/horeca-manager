import "server-only";
import { sendNotification, WebPushError } from "web-push";
import type { AdapterResult } from "./types";
import type { VapidDetails } from "../vapid";
import type { PushPayload } from "../push-payload";

/** Web Push gets 5 s to answer (spec AC 9). A call that waits longer is a failure, not a hang in `after()`. */
export const PUSH_TIMEOUT_MS = 5_000;
/** How long the push service may hold the message for an offline device: a call is stale after ten minutes. */
export const PUSH_TTL_SECONDS = 600;

export type PushSubscriptionKeys = { endpoint: string; p256dh: string; auth: string };

/** `gone`: the endpoint answered 404 or 410, so the subscription must be deleted. */
export type PushResult = AdapterResult & { gone?: boolean };

/**
 * Send one Web Push (VAPID signing and payload encryption by `web-push`). The caller has already checked the
 * endpoint against the allowlist (`isAllowedPushEndpoint`); `web-push` uses `https.request`, which does not follow
 * redirects, so a 3xx is a failure and the request never leaves the allowed host. Never logs or returns the
 * endpoint or the keys. Never throws.
 */
export async function pushAdapter(
  subscription: PushSubscriptionKeys,
  payload: PushPayload,
  vapid: VapidDetails,
): Promise<PushResult> {
  try {
    // `timeout` of web-push is a socket idle timeout: a hard total limit bounds a slow-drip host too
    let timer: ReturnType<typeof setTimeout> | undefined;
    const total = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Socket timeout")), PUSH_TIMEOUT_MS);
    });
    await Promise.race([
      sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        JSON.stringify(payload),
        {
          vapidDetails: {
            subject: vapid.subject,
            publicKey: vapid.publicKey,
            privateKey: vapid.privateKey,
          },
          timeout: PUSH_TIMEOUT_MS,
          TTL: PUSH_TTL_SECONDS,
          urgency: "high",
        },
      ),
      total,
    ]).finally(() => clearTimeout(timer));
    return { outcome: "sent" };
  } catch (e) {
    if (e instanceof WebPushError || (typeof e === "object" && e !== null && "statusCode" in e)) {
      const status = Number((e as { statusCode: unknown }).statusCode);
      if (status === 404 || status === 410) {
        return {
          outcome: "failed",
          error: `push service answered ${status} (subscription gone)`,
          gone: true,
        };
      }
      return { outcome: "failed", error: `push service answered ${status}` };
    }
    const message = e instanceof Error ? e.message : "";
    // web-push rejects bad VAPID details before any request; that text names no secret
    if (/^vapid/i.test(message)) return { outcome: "failed", error: message.slice(0, 200) };
    return {
      outcome: "failed",
      error: /timeout/i.test(message) ? "push timed out" : "push request failed",
    };
  }
}
