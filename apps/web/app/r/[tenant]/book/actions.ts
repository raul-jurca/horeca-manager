"use server";

import { after } from "next/server";
import {
  guestBookingInputSchema,
  guestCreateResultSchema,
  guestTokenInputSchema,
  normalizePhone,
  tenantSlugSchema,
} from "@repo/shared";
import { deliver } from "@/lib/notifications/deliver";
import { canonicalUrl } from "@/lib/seo/canonical";
import { HONEYPOT_FIELD } from "@/lib/reservations/honeypot";
import { ipTenantKey } from "@/lib/rate-limit/key";
import { requestIp, takeRateLimits } from "@/lib/rate-limit/take";
import {
  mapReservationError,
  reservationError,
  reservationRefusal,
} from "@/lib/reservations/errors";
import { getAvailability, getPublicConfig } from "@/lib/reservations/public-loaders";
import type {
  Availability,
  GuestCreateData,
  PublicBookingConfig,
  ReservationActionResult,
} from "@/lib/reservations/types";
import { guestRpc } from "@/lib/guest/guest-rpc";

/*
 * Server Actions of the public booking page (spec 004, guests, no login). The tenant is the route slug;
 * the database re-checks the plan feature, the window, capacity and the abuse limits. The create action
 * returns the private token for the redirect to `/book/<token>` and never a reservation or table id.
 *
 * The create and cancel functions are executable by the service role only (#255), so they are called through
 * `guestRpc`, and only after `takeRateLimits` allowed the request. The parsed slug feeds both the limiter key and
 * `p_slug`: the tenant that is counted is the tenant that is written.
 */

const NULL_TEXT = null as unknown as string;

export async function getPublicConfigAction(
  slug: string,
): Promise<ReservationActionResult<PublicBookingConfig>> {
  return getPublicConfig(slug);
}

export async function getAvailabilityAction(
  slug: string,
  query: unknown,
): Promise<ReservationActionResult<Availability>> {
  return getAvailability(slug, query);
}

export async function createGuestBooking(
  slug: string,
  input: unknown,
): Promise<ReservationActionResult<GuestCreateData>> {
  const s = tenantSlugSchema.safeParse(slug);
  if (!s.success) return { ok: false, error: reservationError("invalid_input") };
  // Before anything else, a filled honeypot included: it counts as an attempt (spec 007 AC 10, 11).
  const ip = await requestIp();
  const limited = await takeRateLimits(
    { bucket: "booking.ip-tenant", value: ipTenantKey(ip, s.data) },
    { bucket: "booking.ip", value: ip },
  );
  if (!limited.ok) return { ok: false, error: reservationRefusal(limited) };
  const filled = (input as Record<string, unknown> | null)?.[HONEYPOT_FIELD];
  if (typeof filled === "string" && filled.trim() !== "") {
    // a bot: nothing is written, and the answer does not say why
    return { ok: false, error: reservationError("invalid_input") };
  }
  const parsed = guestBookingInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: reservationError("invalid_input") };

  const config = await getPublicConfig(s.data);
  if (!config.ok) return config;
  const phone = normalizePhone(parsed.data.phone, config.data.country);
  if (!phone.ok) return { ok: false, error: reservationError("invalid_input", "phone") };

  const { data, error } = await guestRpc("reservation_create_guest", {
    p_slug: s.data,
    p_starts_at: parsed.data.starts_at,
    p_party: parsed.data.party,
    p_name: parsed.data.name,
    p_phone: phone.data,
    // the generated types say `string`; the function takes null for "no email" / "no note"
    p_email: parsed.data.email ?? NULL_TEXT,
    p_channel: parsed.data.channel,
    p_note: parsed.data.note || NULL_TEXT,
  });
  if (error) return { ok: false, error: mapReservationError(error) };
  const row = guestCreateResultSchema.safeParse(data?.[0]);
  if (!row.success) {
    console.error("reservation_create_guest returned an unexpected row");
    return { ok: false, error: reservationError("internal") };
  }

  // The raw token exists only now: it goes to `deliver` in memory (the private link of the message) and
  // back to the browser for the redirect. The notification ids stay on the server.
  const link = linkFor(s.data, row.data.token);
  const links = link ? Object.fromEntries(row.data.notification_ids.map((id) => [id, link])) : {};
  if (row.data.notification_ids.length > 0) {
    const ids = row.data.notification_ids;
    after(() => deliver(ids, { links }));
  }
  return {
    ok: true,
    data: { token: row.data.token, status: row.data.status, starts_at: row.data.starts_at },
  };
}

function linkFor(slug: string, token: string): string | null {
  try {
    return canonicalUrl(slug, `/book/${token}`);
  } catch {
    return null; // NEXT_PUBLIC_SITE_URL missing in production: the message goes without a link
  }
}

/** Cancel by the private link. Idempotent; refused after the start time (`already_started`). */
export async function cancelGuestBooking(
  slug: string,
  input: unknown,
): Promise<ReservationActionResult<{ status: "cancelled" }>> {
  const limited = await takeRateLimits({ bucket: "guest-cancel.ip", value: await requestIp() });
  if (!limited.ok) return { ok: false, error: reservationRefusal(limited) };
  const s = tenantSlugSchema.safeParse(slug);
  const t = guestTokenInputSchema.safeParse(input);
  if (!s.success || !t.success) return { ok: false, error: reservationError("invalid_input") };
  const { error } = await guestRpc("reservation_cancel_guest", {
    p_slug: s.data,
    p_token: t.data.token,
  });
  if (error) return { ok: false, error: mapReservationError(error) };
  return { ok: true, data: { status: "cancelled" } };
}
