import "server-only";
import type { Database } from "@repo/shared";
import { createServiceClient } from "@/lib/supabase/service";

type Functions = Database["public"]["Functions"];

/**
 * The seven guest write functions, and nothing else. Since migration 20270115000000 (issue #255) only the service
 * role can execute them, so the rate limits the Server Actions take first (ADR 0021) cannot be skipped by calling
 * PostgREST with the public anon key. The test pins this list; widening it widens what the service role may be used
 * for from a guest request, so it needs a review and an amendment to specs 004 and 005.
 */
export const GUEST_WRITE_FUNCTIONS = [
  "reservation_create_guest",
  "reservation_cancel_guest",
  "queue_join",
  "queue_leave",
  "queue_subscribe_push",
  // Spec 008 AC 15 (issue #261): the review and amendment this comment asks for. Table-code requests and their cancel.
  "guest_request_create",
  "guest_request_cancel",
] as const;

export type GuestWriteName = (typeof GUEST_WRITE_FUNCTIONS)[number];

/**
 * The only way to call a guest write function. Call it from a Server Action, and only after
 * `takeRateLimits` allowed the request: parse the input, take the limits, then call. The slug in `args.p_slug` must
 * be the parsed `tenantSlugSchema` value that the limiter key (`ipTenantKey`) used, so the tenant that is counted is
 * the tenant that is written. Never pass `tenant_id`, prices or totals from a client: the functions derive them.
 *
 * It reuses the service client of `lib/supabase/service.ts`; the function name is a union of the seven names, so it
 * cannot serve as a general service-role escape hatch. The guest token checks stay inside the functions, and the
 * event actor stays `guest`: the role plays no part in them.
 */
export function guestRpc<N extends GuestWriteName>(name: N, args: Functions[N]["Args"]) {
  // The type already limits the name; this is the run-time belt for a cast or an `any` that got past it.
  if (!(GUEST_WRITE_FUNCTIONS as readonly string[]).includes(name)) {
    throw new Error("guestRpc: not a guest write function");
  }
  // The generated overloads cannot follow a generic name; the argument types are enforced by the signature.
  return createServiceClient().rpc(name as never, args as never) as unknown as PromiseLike<{
    data: Functions[N]["Returns"] | null;
    error: { code?: string; message: string } | null;
  }>;
}
