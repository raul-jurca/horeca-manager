import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { confirmNext } from "@/lib/auth/confirm-next";
import { requestOrigin } from "@/lib/routing/gate-tenant";
import { siteUrl } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";

/** The link types our templates send (supabase/templates). Anything else is not ours. */
const typeSchema = z.enum(["recovery", "invite", "magiclink"]);

/**
 * Landing route of every emailed auth link (spec 010 AC 9a), on any host: the proxy leaves `/auth/*`
 * alone. It trades the one-time `token_hash` for a session in THIS browser (`verifyOtp` with the cookie
 * client), then redirects to `next`, reduced to a same-origin path and checked against an allowlist
 * (`confirmNext`: `/auth/reset` or `/invite/<uuid>`; anything else is `/`).
 *
 * A bad, expired or already used link goes to `/auth/reset?error=expired`, which says so and offers to
 * ask again. The answer is never cached and never leaks the token (no `Referer`).
 */
export async function GET(request: NextRequest) {
  const origin = requestOrigin(request);
  const params = request.nextUrl.searchParams;
  const type = typeSchema.safeParse(params.get("type"));
  const tokenHash = params.get("token_hash");

  let target = "/auth/reset?error=expired";
  if (type.success && tokenHash && tokenHash.length <= 256) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: type.data });
    if (!error) {
      let configured: string | null = null;
      try {
        configured = siteUrl();
      } catch {
        // No usable site URL: only the request's own origin counts.
      }
      target = confirmNext(
        params.get("next"),
        configured
          ? [origin, request.nextUrl.origin, configured]
          : [origin, request.nextUrl.origin],
      );
    }
  }
  const response = NextResponse.redirect(new URL(target, origin), 303);
  response.headers.set("cache-control", "no-store");
  response.headers.set("referrer-policy", "no-referrer");
  return response;
}
