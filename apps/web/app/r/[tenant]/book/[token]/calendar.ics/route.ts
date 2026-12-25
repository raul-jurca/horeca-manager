import { createHash } from "node:crypto";
import { lookupReservation } from "@/lib/reservations/public-loaders";
import { buildIcs } from "@/lib/reservations/ics";
import { PRIVATE_LINK_HEADERS } from "@/lib/routing/private-link";

/**
 * "Add to calendar" for a booking, by its private token (spec 004 AC 6, plan R9). The same lookup as the
 * link page: an unknown token and another tenant's token are the same 404. A cancelled, declined or
 * no-show booking has no calendar file. No plan check (the link outlives a downgrade).
 */
export async function GET(
  _request: Request,
  ctx: { params: Promise<{ tenant: string; token: string }> },
): Promise<Response> {
  const { tenant, token } = await ctx.params;
  const booking = await lookupReservation(tenant, token);
  if (!booking || !["booked", "seated", "requested"].includes(booking.status)) {
    return new Response("Not found", { status: 404, headers: PRIVATE_LINK_HEADERS });
  }
  const body = buildIcs({
    // derived from the token, never the token itself: the file may be shared
    uid: createHash("sha256").update(`ics-uid:${token}`).digest("hex").slice(0, 32),
    startsAt: booking.starts_at,
    endsAt: booking.ends_at,
    restaurantName: booking.restaurant_name,
    restaurantPhone: booking.restaurant_phone,
    party: booking.party,
  });
  return new Response(body, {
    headers: {
      ...PRIVATE_LINK_HEADERS,
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'attachment; filename="booking.ics"',
    },
  });
}
