"use server";

import {
  queueJoinInputSchema,
  queueJoinResultSchema,
  queueSubscribeInputSchema,
  queueTokenInputSchema,
  tenantSlugSchema,
} from "@repo/shared";
import { HONEYPOT_FIELD } from "@/lib/reservations/honeypot";
import { ipTenantKey } from "@/lib/rate-limit/key";
import { requestIp, takeRateLimits } from "@/lib/rate-limit/take";
import { mapQueueError, queueError, queueRefusal } from "@/lib/queue/errors";
import type { QueueActionResult } from "@/lib/queue/types";
import { guestRpc } from "@/lib/guest/guest-rpc";

/*
 * Server Actions of the public queue pages (spec 005, guests, no login). The tenant is the route slug; the
 * database re-checks the plan feature, the opening hours, `accepting`, the limits and the endpoint allowlist. The
 * join returns the private token for the redirect to `/queue/<token>` and never an entry id.
 *
 * The phone is validated here (digits, spaces and a leading +) and normalised to E.164 by `queue_join` itself with
 * the tenant's country: the country column has no client grant, so the app cannot read it (unlike the booking
 * page, whose config function returns it).
 *
 * The join, leave and subscribe functions are executable by the service role only (#255), so they are called through
 * `guestRpc`, and only after `takeRateLimits` allowed the request. The parsed slug feeds both the limiter key and
 * `p_slug`: the tenant that is counted is the tenant that is written.
 */

const NULL_TEXT = null as unknown as string;
const NULL_ID = null as unknown as string;

export type QueueJoinData = { token: string; status: "waiting"; joined_at: string };

/** Join the queue. A filled honeypot writes nothing and answers `invalid_input`, without saying why. */
export async function joinQueue(
  slug: string,
  input: unknown,
): Promise<QueueActionResult<QueueJoinData>> {
  const s = tenantSlugSchema.safeParse(slug);
  if (!s.success) return { ok: false, error: queueError("invalid_input") };
  // Before anything else, a filled honeypot included (spec 007 AC 10, 11). 30 per hour per IP and restaurant: guests
  // join at the door behind shared Wi-Fi; spec 005's 60 per hour per restaurant still bounds a bot.
  const ip = await requestIp();
  const limited = await takeRateLimits(
    { bucket: "queue-join.ip-tenant", value: ipTenantKey(ip, s.data) },
    { bucket: "queue-join.ip", value: ip },
  );
  if (!limited.ok) return { ok: false, error: queueRefusal(limited) };
  const filled = (input as Record<string, unknown> | null)?.[HONEYPOT_FIELD];
  if (typeof filled === "string" && filled.trim() !== "") {
    return { ok: false, error: queueError("invalid_input") };
  }
  const parsed = queueJoinInputSchema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return {
      ok: false,
      error: queueError("invalid_input", typeof field === "string" ? field : null),
    };
  }

  const { data, error } = await guestRpc("queue_join", {
    p_slug: s.data,
    p_name: parsed.data.name,
    p_party: parsed.data.party,
    // the generated types say `string`; the function takes null for "no phone" / "anywhere"
    p_phone: parsed.data.phone ?? NULL_TEXT,
    p_area_id: parsed.data.area_id ?? NULL_ID,
  });
  if (error) return { ok: false, error: mapQueueError(error) };
  const row = queueJoinResultSchema.safeParse(data?.[0]);
  if (!row.success) {
    console.error("queue_join returned an unexpected row");
    return { ok: false, error: queueError("internal") };
  }
  return {
    ok: true,
    data: { token: row.data.token, status: row.data.status, joined_at: row.data.joined_at },
  };
}

/** Leave by the private link. Idempotent (a left or expired entry answers again); a seated one cannot leave. */
export async function leaveQueue(
  slug: string,
  input: unknown,
): Promise<QueueActionResult<{ status: "left" | "expired" }>> {
  const limited = await takeRateLimits({ bucket: "queue-leave.ip", value: await requestIp() });
  if (!limited.ok) return { ok: false, error: queueRefusal(limited) };
  const s = tenantSlugSchema.safeParse(slug);
  const t = queueTokenInputSchema.safeParse(input);
  if (!s.success || !t.success) return { ok: false, error: queueError("invalid_input") };
  const { data, error } = await guestRpc("queue_leave", {
    p_slug: s.data,
    p_token: t.data.token,
  });
  if (error) return { ok: false, error: mapQueueError(error) };
  if (data !== "left" && data !== "expired") return { ok: false, error: queueError("internal") };
  return { ok: true, data: { status: data } };
}

const SUBSCRIPTION_FIELDS = new Set(["endpoint", "p256dh", "auth"]);

/**
 * Store the Web Push subscription of this entry (spec AC 9). The shared validators run first (the allowlist and
 * the key lengths), and `queue_subscribe_push` checks them again: a bad part is `invalid_subscription` with the
 * part as detail (QU009).
 */
export async function subscribePush(
  slug: string,
  input: unknown,
): Promise<QueueActionResult<{ subscribed: true }>> {
  const limited = await takeRateLimits({ bucket: "queue-push.ip", value: await requestIp() });
  if (!limited.ok) return { ok: false, error: queueRefusal(limited) };
  const s = tenantSlugSchema.safeParse(slug);
  if (!s.success) return { ok: false, error: queueError("invalid_input") };
  const parsed = queueSubscribeInputSchema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    if (typeof field === "string" && SUBSCRIPTION_FIELDS.has(field)) {
      return { ok: false, error: queueError("invalid_subscription", field) };
    }
    return { ok: false, error: queueError(field === "token" ? "not_found" : "invalid_input") };
  }
  const { error } = await guestRpc("queue_subscribe_push", {
    p_slug: s.data,
    p_token: parsed.data.token,
    p_endpoint: parsed.data.endpoint,
    p_p256dh: parsed.data.p256dh,
    p_auth: parsed.data.auth,
  });
  if (error) return { ok: false, error: mapQueueError(error) };
  return { ok: true, data: { subscribed: true } };
}
