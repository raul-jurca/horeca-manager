# 0021. Rate limiting through a service-role counter, keyed by HMAC

- Status: Accepted
- Date: 2026-12-26

## Context

Spec 007 (AC 10 to 14) puts a limit on every public form and every sign-in. Until now only the database
had abuse caps (two bookings per phone or email, 60 queue joins an hour per restaurant, five wrong
passwords in 15 minutes for `verify_my_password`), and none of them stops one client from hammering a
form. Issue #89 added a specific gap: Supabase Auth sees the Vercel server's IP, so its own per-IP limit
is shared by every user, and `adminSignIn`, `adminReauth` and the tenant `signIn` had no app-level limit.

The platform is Vercel Hobby plus Supabase Free: no Redis, no KV, no edge config, and Server Actions run
in many short-lived instances, so a counter in memory counts nothing. The database is the one shared
store. Migration `20270114000000` (007a) added it: `private.rate_limits` and `public.rate_limit_take`.

## Decision

- **One counter, in the database.** `lib/rate-limit/take.ts` (`server-only`) calls
  `public.rate_limit_take(bucket, key_hash, limit, window_seconds)`. It is a fixed window: one upsert,
  `hits = hits + 1`, so concurrent calls count exactly. It returns `allowed` and the seconds until the
  window ends. The numbers live in one table, `RATE_LIMITS` in `packages/shared`; a change is one line.
- **A new service-role use, and the narrowest one.** `execute` on `rate_limit_take` is granted to the
  service role only. If `anon` could call it, a client could fill a victim's bucket and lock them out.
  `takeRateLimits` is the only caller. It uses the service client for this one call, and it takes
  `bucket`, `limit` and `window` from `RATE_LIMITS`, never from a request. This sits next to
  [ADR 0011](0011-service-role-for-admin-functions.md) and [ADR 0012](0012-notification-outbox-and-deliver.md),
  the other user-triggered service-role uses. CLAUDE.md lists it.
- **Keys are never stored raw.** The key is the HMAC-SHA-256 of the client IP, the lower-cased email, the
  user id, or the IP and the restaurant slug together, under `RATE_LIMIT_SECRET`. The table holds 32
  bytes, which are pseudonymous personal data; rows are pruned 24 hours after their window (spec 007 AC 15).
  Rotating the secret resets every counter, which is harmless.
- **Fail closed.** Without `RATE_LIMIT_SECRET` (or with fewer than 32 bytes), or when the call errors,
  throws or answers an unexpected row, `takeRateLimits` returns `unavailable`. The action then answers
  its own generic error (`unavailable` for sign-in, `internal` for booking and queue) and does nothing
  else. A broken limiter never turns into "no limit". The server logs the missing variable, never a key.
  CI and `.env.example` carry a value. The one in `.env.example` is public, so a production build
  (`NODE_ENV=production`) refuses exactly that value and fails closed too.
- **Before any work, in a fixed order.** A refused request checks no password, calls no definer function
  and sends no email. The IP bucket is taken first and the target bucket second, and the first refusal
  stops the chain, so a refused IP does not burn the target's counter. A filled honeypot is counted.
  Where the key is only the IP (guest cancel, queue leave and push, invite accept, demo login, forgot
  password's first bucket) or the IP and the slug (booking, queue join), the count comes before the body
  is parsed. Where the key is in the body (the email of a sign-in or a forgot-password request), the form is
  parsed first and a malformed one is refused uncounted, because it does nothing. `manageUnlock` and
  `adminReauth` need the signed-in user for their per-user bucket, so their IP bucket comes first, then the
  session lookup (`getUser`, which is the one Auth call a refusal can still make), then the user bucket,
  and the password after that.
- **Every attempt counts, the successful ones too.** So a limit says nothing about whether an account
  exists or a password was right.
- **The client IP** is `x-real-ip`, then the first value of `x-forwarded-for`, then one shared bucket
  `unknown` (`clientIp`). A value that is not an IP address is skipped. An IPv6 address is cut to its
  /64, because one subscriber holds a whole /64 and could otherwise take a fresh bucket for every request;
  an IPv4-mapped address is the IPv4 address (a client with a /48 still holds 65,536 /64 buckets; that is
  accepted). This is only as trustworthy as the platform in front: it
  must overwrite both headers (phase 15 checks this, issue #117). In e2e every test sends its own
  `x-real-ip` from 198.51.100.0/24 (`e2e/support/test.ts`).
- **The refusal is a value.** A Server Action returns `{ ok: false, error: { code: "RATE_LIMITED",
  retryAfterSeconds } }`, never an HTML 429, and the form shows "Too many attempts. Try again in N
  minutes." in its error notice. Forms whose results carry a string error (`SignInResult`,
  `AdminFormResult`, `ManageUnlockResult`, `InviteResult`, the forgot-password result) take this object
  as one more member of the union and tell it apart with `isRateLimited`. The booking and queue results
  already carry `{ code, message }`, so `RATE_LIMITED` is one more code there, with the minutes in
  `message`.
- **The admin re-auth token is bound to the Supabase session** (the rest of #89). It carries `sid` like
  the `manage` token, and it verifies only against the caller's current `session_id`. Signing out or
  signing in again (a new session) invalidates it. A missing `sid`, on the token or on the session,
  never verifies. Tokens issued before this change have no `sid`, so each admin types the password once
  more after the deploy.

## Known limit: a per-email counter can lock an owner out

A per-email bucket that counts successful attempts lets anyone who knows an address send 10 attempts
every 15 minutes (5 for an admin) and keep its owner out. Spec 007 AC 12 accepts this for now:

- It is bounded: the owner is out for at most the rest of the window, and the IP bucket is checked first,
  so an attacker needs many addresses to keep it up.
- It is the price of "every attempt counts", which keeps the limit from revealing whether an account
  exists.
- **The later fix** is to count failures only: take the bucket after a wrong password, and only check
  it before. That reveals no more about whether an account exists, since a wrong password for an unknown
  email and for a real one are already the same answer. It needs the check and the count to be separate
  calls (a `peek` in `rate_limit_take`, or a second function), so it is a migration and is left for
  when it matters. Demo logins have no email bucket, so the demo cannot be locked out this way.

- **A sign-in lockout also reaches `adminReauth`.** It shares `admin-signin.email` with `adminSignIn`, so
  anyone who knows an admin's address can keep both out for the same 5-in-15-minute window.

## Closed: the five guest write functions are server-only (issue #255)

Until #255, `reservation_create_guest`, `reservation_cancel_guest`, `queue_join`, `queue_leave` and
`queue_subscribe_push` were granted to `anon`, and the anon key is public. A bot that posted to the Supabase
API directly skipped every limit in this record, the honeypots too. That is closed:

- Migration `20270115000000` revokes `execute` on the five from `public`, `anon` and `authenticated` and grants
  it to `service_role` only. The function bodies, arguments and error codes are unchanged.
- The Server Actions call them through `lib/guest/guest-rpc.ts`: it imports `server-only`, reuses
  `lib/supabase/service.ts` (no second client), and takes a function name that is a union of exactly these five
  names, so it is no general service-role escape hatch. A Vitest test pins the list.
- Each action parses the slug with `tenantSlugSchema`, takes the limits, and only then calls. The one parsed
  slug feeds both the limiter key (`ipTenantKey`) and `p_slug`, so the tenant that is counted is the tenant that
  is written. A refused or unavailable limiter never reaches the call.
- This is one more service-role use, listed in CLAUDE.md, next to ADR 0011 and ADR 0012. It carries no new
  power for a guest: the guest token checks, the per-phone caps and the actor (`guest`) stay inside the
  functions, which already bypass RLS as their owner, and the role plays no part in them.
- pgTAP `031` is a catalog guard: the public SECURITY DEFINER functions that `anon` can execute are exactly the
  nine reads below, and the five writes refuse `anon` and `authenticated` (42501) and accept `service_role`.
  A later migration that re-grants one of them fails it. An e2e test proves that a direct PostgREST call with the
  anon key gets 42501.

Specs 004 and 005 each got an amendment 1 for this (`docs/specs/004-reservations-amendment-1.md`,
`docs/specs/005-queue-amendment-1.md`).

## Two more guest writes: guest requests (spec 008, issue #261)

`guest_request_create` and `guest_request_cancel` join the list, so `GUEST_WRITE_FUNCTIONS` holds seven names and
pgTAP `031` counts seven writes. Spec 008 is the review and amendment the comment in `lib/guest/guest-rpc.ts` asks for.
The Server Actions in `app/r/[tenant]/t/actions.ts` parse the slug and the table code with their Zod schemas, take
the limits, and only then call `guestRpc`. Three buckets: `guest-request.ip-tenant` (30 per hour per IP and
restaurant, since guests share the Wi-Fi), `guest-request.ip` (60 per hour) and `guest-request-cancel.ip` (30 per hour).

Past the per-IP limits, `guest_request_create` refuses a restaurant's 301st new request within an hour
(`GR006 limit_reached`). That cap is shared by every table of the restaurant, so one photographed code can use it
up and lock the other tables out for the rest of the hour. The remedy is **Replace code** in `/manage/qr`: the
abused table's old code stops working at once, and the cap frees as the hour passes. The requests the abuser made are
cheap to close from the inbox.

## Known gaps

- **The ten public reads are still callable with the anon key at any rate.** They stay on `anon` so the cached
  public pages and the live queue and table pages need no server hop: `guest_request_status`,
  `public_page_menu_section`, `queue_areas`, `queue_eta_inputs`, `queue_live`, `queue_screen`, `queue_status`,
  `reservation_availability`, `reservation_lookup` and `reservation_public_config`. They are all STABLE and write
  nothing, so the harm is load and enumeration, not data. `guest_request_status` (spec 008) takes a table code of
  128 random bits, so it cannot be enumerated; an unknown code and another restaurant's code give the same answer. `reservation_availability` is the heaviest of them. Revisit with the phase 15 CAPTCHA
  and edge limits.
- **Supabase Auth's sign-in endpoint** skips the per-email buckets when called directly (Auth's own per-IP limit
  does see the caller's real address there). It relies on Supabase's built-in limits, plus the CAPTCHA that phase
  15 adds (issue #117).

## Alternatives considered

- **Upstash Redis or Vercel KV.** The natural fit, and cheaper per call. Rejected: a second vendor, a
  second secret and a free-tier quota for a portfolio project whose database already sits one call away.
- **Supabase Auth's own limits.** They count the server's IP, not the user's, and only cover Auth calls,
  not the booking and queue forms.
- **In-memory counters or `proxy.ts`.** Instances are short-lived and many; a counter in one of them is
  not a limit. `proxy.ts` also cannot see a Server Action's parsed input (the email).
- **A hash with no secret.** An IPv4 address has 2^32 values, so a plain SHA-256 of an IP is reversible
  by a table. The HMAC key makes the stored value useless without the server.
- **Limit by email only, or by IP only.** IP alone lets one attacker try a password against many accounts
  from many addresses; email alone lets one address try many accounts. Both are kept.

## Consequences

- Every rate-limited action makes one to three extra database round trips before its work. That is
  one `rpc` per bucket, on the service client, which is built per call (no state in a module).
- A new public form or sign-in needs a bucket in `RATE_LIMITS`, a `takeRateLimits` call before its
  work, and a test that the refusal does nothing else. `buckets-used.test.ts` fails if a bucket in the
  table is taken by no action, or an action takes a bucket that is not in the table.
- The `unknown` bucket is shared by every request without a usable address. If the platform ever strips
  both headers, every guest shares it. The queue join limit is 30, not 6, because guests join at the door
  behind one Wi-Fi or one mobile network address; spec 005's 60 per hour per restaurant still bounds a bot.
- The IP is only as good as the header. Until phase 15 has checked that Vercel overwrites
  `x-real-ip` and `x-forwarded-for`, a client that sets them can pick its own bucket. The per-email and
  per-user buckets do not depend on it.
- e2e specs must import `test` from `e2e/support/test.ts`, not from `@playwright/test`, or they share
  the `unknown` bucket with every other test.
