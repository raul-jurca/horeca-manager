"use server";

import { cookies } from "next/headers";
import {
  guestRequestCancelInputSchema,
  guestRequestCancelRowSchema,
  guestRequestCreateInputSchema,
  guestRequestCreateRowSchema,
  tenantSlugSchema,
} from "@repo/shared";
import { guestRpc } from "@/lib/guest/guest-rpc";
import {
  GUEST_REQUEST_COOKIE_OPTIONS,
  guestRequestCookieName,
  guestRequestCookieValue,
  parseGuestRequestCookie,
} from "@/lib/guest-request/cookie";
import {
  guestRequestError,
  guestRequestRefusal,
  mapGuestRequestError,
} from "@/lib/guest-request/errors";
import type { GuestRequestActionResult, GuestRequestCreated } from "@/lib/guest-request/types";
import { ipTenantKey } from "@/lib/rate-limit/key";
import { requestIp, takeRateLimits } from "@/lib/rate-limit/take";

/*
 * Server Actions of the guest page at the table (spec 008, guests, no login). The restaurant is the route slug and the
 * table is the code; the database re-checks the code against the slug, the plan, the opening hours and the caps. In
 * every action the order is the same: parse with Zod (the slug and the code pattern), take the rate limits, then
 * `guestRpc` (ADR 0021). The parsed slug feeds both the limiter key and `p_slug`.
 *
 * The request secret that `guest_request_create` returns goes into an httpOnly cookie (AC 11) and is never sent to the
 * browser's JavaScript; cancel reads it back from the cookie, so the browser sends only the code and the kind.
 */

/** Make a request, or return the table's open one (AC 12). */
export async function createGuestRequest(
  slug: string,
  input: unknown,
): Promise<GuestRequestActionResult<GuestRequestCreated>> {
  const s = tenantSlugSchema.safeParse(slug);
  if (!s.success) return { ok: false, error: guestRequestError("invalid_input") };
  const parsed = guestRequestCreateInputSchema.safeParse(input);
  if (!parsed.success) {
    // A malformed code is an unknown code (AC 1): the answer does not tell them apart.
    const field = parsed.error.issues[0]?.path[0];
    return {
      ok: false,
      error: guestRequestError(field === "token" ? "not_found" : "invalid_input"),
    };
  }
  const ip = await requestIp();
  const limited = await takeRateLimits(
    { bucket: "guest-request.ip-tenant", value: ipTenantKey(ip, s.data) },
    { bucket: "guest-request.ip", value: ip },
  );
  if (!limited.ok) return { ok: false, error: guestRequestRefusal(limited) };

  const req = parsed.data;
  const { data, error } = await guestRpc("guest_request_create", {
    p_slug: s.data,
    p_token: req.token,
    p_kind: req.kind,
    ...(req.kind === "extras" ? { p_extras: req.extras } : {}),
    ...(req.kind === "bill" ? { p_payment: req.payment, p_separate: req.separate } : {}),
  });
  if (error) return { ok: false, error: mapGuestRequestError(error) };
  const row = guestRequestCreateRowSchema.safeParse(data?.[0]);
  if (!row.success) {
    console.error("guest_request_create returned an unexpected row");
    return { ok: false, error: guestRequestError("internal") };
  }

  const jar = await cookies();
  const name = guestRequestCookieName(row.data.kind, req.token);
  if (row.data.secret) {
    jar.set(
      name,
      guestRequestCookieValue(row.data.request_id, row.data.secret),
      GUEST_REQUEST_COOKIE_OPTIONS,
    );
  }
  const mine =
    row.data.secret !== null ||
    parseGuestRequestCookie(jar.get(name)?.value)?.id === row.data.request_id;
  return {
    ok: true,
    data: { request_id: row.data.request_id, kind: row.data.kind, status: row.data.status, mine },
  };
}

/** Cancel the request this device sent, while it is not taken (AC 11). A taken, unknown or foreign one is `not_cancellable`. */
export async function cancelGuestRequest(
  slug: string,
  input: unknown,
): Promise<GuestRequestActionResult<{ status: "cancelled" }>> {
  const s = tenantSlugSchema.safeParse(slug);
  if (!s.success) return { ok: false, error: guestRequestError("invalid_input") };
  const parsed = guestRequestCancelInputSchema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return {
      ok: false,
      error: guestRequestError(field === "token" ? "not_found" : "invalid_input"),
    };
  }
  const limited = await takeRateLimits({
    bucket: "guest-request-cancel.ip",
    value: await requestIp(),
  });
  if (!limited.ok) return { ok: false, error: guestRequestRefusal(limited) };

  const { token, kind } = parsed.data;
  const jar = await cookies();
  const name = guestRequestCookieName(kind, token);
  const proof = parseGuestRequestCookie(jar.get(name)?.value);
  // No proof from this device: nothing to cancel. The same answer as a wrong secret.
  if (!proof) return { ok: false, error: guestRequestError("not_cancellable") };

  const { data, error } = await guestRpc("guest_request_cancel", {
    p_slug: s.data,
    p_token: token,
    p_request_id: proof.id,
    p_secret: proof.secret,
  });
  if (error) {
    const mapped = mapGuestRequestError(error);
    // The secret is only good while the request is open: after a refusal it is dead weight.
    if (mapped.code === "not_cancellable")
      jar.delete({ name, path: GUEST_REQUEST_COOKIE_OPTIONS.path });
    return { ok: false, error: mapped };
  }
  if (!guestRequestCancelRowSchema.safeParse(data?.[0]).success) {
    return { ok: false, error: guestRequestError("internal") };
  }
  jar.delete({ name, path: GUEST_REQUEST_COOKIE_OPTIONS.path });
  return { ok: true, data: { status: "cancelled" } };
}
