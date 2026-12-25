import "server-only";
import { z } from "zod";
import {
  availabilityQuerySchema,
  availabilitySlotSchema,
  manageTokenSchema,
  publicConfigSchema,
  reservationLookupSchema,
  tenantSlugSchema,
} from "@repo/shared";
import { createPublicClient } from "@/lib/supabase/public";
import { mapReservationError, reservationError } from "./errors";
import type {
  Availability,
  PublicBookingConfig,
  PublicLookup,
  ReservationActionResult,
} from "./types";

/*
 * Guest reads (no login). They call the public security definer functions with the cookie-less anon
 * client; the functions return only what a guest may see (no table ids, no counts, no contact details).
 * The tenant is the route slug.
 */

/** Settings the booking page needs. `feature_not_in_plan` when the plan lacks reservations. */
export async function getPublicConfig(
  slug: string,
): Promise<ReservationActionResult<PublicBookingConfig>> {
  const s = tenantSlugSchema.safeParse(slug);
  if (!s.success) return { ok: false, error: reservationError("not_found") };
  const { data, error } = await createPublicClient().rpc("reservation_public_config", {
    p_slug: s.data,
  });
  if (error) return { ok: false, error: mapReservationError(error) };
  const row = publicConfigSchema.safeParse(data?.[0]);
  return row.success
    ? { ok: true, data: row.data }
    : { ok: false, error: reservationError("internal") };
}

/** Times of a day for a party, with the reason of each unavailable one. */
export async function getAvailability(
  slug: string,
  query: unknown,
): Promise<ReservationActionResult<Availability>> {
  const s = tenantSlugSchema.safeParse(slug);
  const q = availabilityQuerySchema.safeParse(query);
  if (!s.success || !q.success) return { ok: false, error: reservationError("invalid_input") };
  const { data, error } = await createPublicClient().rpc("reservation_availability", {
    p_slug: s.data,
    p_day: q.data.day,
    p_party: q.data.party,
  });
  if (error) return { ok: false, error: mapReservationError(error) };
  const rows = z.array(availabilitySlotSchema).safeParse(data ?? []);
  return rows.success
    ? { ok: true, data: rows.data }
    : { ok: false, error: reservationError("internal") };
}

/**
 * The booking behind a private link, or null. An unknown slug, a malformed token, an unknown token and
 * another tenant's token are all null. No plan check: the link outlives a downgrade (spec AC 7).
 */
export async function lookupReservation(slug: string, token: string): Promise<PublicLookup | null> {
  const s = tenantSlugSchema.safeParse(slug);
  const t = manageTokenSchema.safeParse(token);
  if (!s.success || !t.success) return null;
  const { data, error } = await createPublicClient().rpc("reservation_lookup", {
    p_slug: s.data,
    p_token: t.data,
  });
  if (error) {
    if (mapReservationError(error).code === "not_found") return null;
    throw new Error("Failed to load the booking");
  }
  const row = reservationLookupSchema.safeParse(data?.[0]);
  return row.success ? row.data : null;
}
