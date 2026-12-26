# Spec 008, amendment 1: "Something else", a short free-text request from the table

Author: product owner (changes Q2, 2026-12-26), drafted by the tech lead · Status: draft, in review · Amends `docs/specs/008-guest-requests.md` (built: 008a #266, 008b #269, 008c #270). Replaces AC 8, changes AC 9, 12, 14, 16, 18, 19, 23, 26 and 30, and the line "Free-text requests (Q2)" under "Out of scope".

## Why

Q2 was "no free text": the four fixed items only. The product owner has changed it: a guest may also write a short message ("Could we have the dessert menu?", "Can you turn the music down?"). The risks that led to Q2 (abuse from a printed code, personal data, moderation) stay, so this amendment keeps the text short, plain, never public, short-lived, and gives staff a way to close an abusive one.

## Decisions in one place

| Point | Decision | Why |
| --- | --- | --- |
| Kind | new `kind` value `message`, column `message text` | One request kind per block on the page, as today; the inbox, cookie and expiry code already branch on `kind`. |
| Text shape | 1–140 characters (code points) after whitespace is collapsed and trimmed | A phone-sized note; long enough for the design's examples. |
| Links, e-mail addresses | **refused**, `GR008`, with a message | Stripping would send a text the guest did not write, and a guest who pasted a link would not know it was cut. Refusing tells them, and keeps the inbox free of anything a waiter could tap. |
| Control and invisible characters | **refused** (`invalid_input`) | A phone keyboard cannot type them; they only arrive in crafted requests. Newlines and tabs are whitespace and are collapsed, not refused. |
| Second message at the table | **appended** to the open one, `" · "` between, within 140 in total; over 140 is `GR009` | Replacing would let the next guest at the table silently wipe the first guest's message. Appending keeps both, and the cap bounds it. |
| Rate limit | the two existing create buckets **plus** a new `guest-request-message.ip-tenant` | Free text is the abuse channel; it gets a tighter limit of its own without lowering the limits on calls and bills. |
| Text after close | **blanked** as soon as the request leaves `open`/`taken` | Staff need it only while they act on it; it may hold personal data despite the warning. |
| "Not appropriate" | new status `dismissed`, owner, manager and waiter, `message` requests only | A status, not a reason column: every reader already filters on status, so it drops out of the inbox, the guest page and "Recently resolved" with no further rule. |

## Acceptance criteria

Numbers below are this amendment's; "spec AC n" means an acceptance criterion of spec 008.

### A. The guest page (replaces spec AC 8)

1. The guest page gains a fourth block, **Something else**, under **We also need**: a labelled text box ("Write to the staff"), a live counter ("0 / 140"), the hint "Please don't write your name, phone number or links." and a **Send** button. It follows the **Something else** part of `LaMasa.dc.html` (screen 19).
2. The text is plain text. Before it is sent, `guestMessageSchema` (new, `packages/shared/src/schemas/guest-request.ts`):
   - replaces every run of whitespace (spaces, tabs, newlines, Unicode spaces) with one space and trims both ends;
   - counts **code points** (`[...s].length`, the same as Postgres `char_length`), not UTF-16 units, and refuses 0 or more than `GUEST_MESSAGE_MAX_LENGTH = 140`;
   - refuses C0 and C1 control characters and the invisible format characters U+200B–U+200F, U+202A–U+202E, U+2060–U+2069 and U+FEFF (`invalid_input`, detail `message`);
   - refuses anything that looks like a link with `GR008 message_has_link`: a scheme (`[a-z][a-z0-9+.-]*://`), `www.`, an e-mail address (`\S+@\S+\.\S+`), or a bare host ending in one of the TLDs of `GUEST_MESSAGE_LINK_TLDS` (`com`, `net`, `org`, `io`, `es`, `ro`, `eu`, `info`, `me`, `app`, `ly`, `link`) followed by a word boundary. The page says "Please leave out links and e-mail addresses."
   - The database runs the same rules again (see Data model); the schema exports the pattern and the TLD list from `packages/shared/src/constants.ts` so the two stay one list.
3. **Send** calls `createGuestRequest(slug, { token, kind: "message", message })`. On success the text box is emptied and the block shows "Your message was sent." with **Cancel** (this device only, while open, spec AC 11 unchanged; the cookie is `gr_message_<hash>`). Taken: "A waiter is coming." Done: back to the empty box with "Done at 20:41" for 10 minutes. Expired or dismissed: back to the empty box, no message.
4. **The text is never shown back.** Not on the guest page, not in the action's result, not after a reload: `guest_request_create` returns no message column, `guest_request_status` (anon) returns none (AC 10), and the page renders the state from `kind` and `status` only. A second phone at the table sees "Your table sent a message." without the text.
5. **Closed**, **Not available** and **This code no longer works** (spec AC 9) apply to the block as to the other three.

### B. Limits (changes spec AC 12 and 14)

6. A message takes the existing create buckets `guest-request.ip-tenant` (30/h) and `guest-request.ip` (60/h), then a new bucket `guest-request-message.ip-tenant`: **10 per hour per IP and restaurant**, in `RATE_LIMITS`. Order in the action: parse, the two shared buckets, the message bucket, then `guestRpc`. Over any of them: `RATE_LIMITED`, the existing message.
7. A new message request counts toward the 300-per-hour tenant cap (`GR006`); an append does not (the cap counts inserts, as for extras).
8. **One open message request per table.** A second **Send** while one is `open`:
   - identical text (after normalising) is a no-op and returns the open request;
   - other text is appended as `<old> · <new>` and bumps `version`; if the result is over 140 code points it is refused with `GR009 message_full` and the page says "Your table already sent a message. Call the waiter if it can't wait.";
   - once the open one is taken, a new **Send** creates a new request (as extras).

### C. Who sees the text

9. Staff see the text **only in the To resolve inbox** (`/r/<tenant>/pos/requests`), through `requests_inbox`, which gains `message` on each live request. It is not in the Realtime payload (`private.gr_notify` keeps `id`, `status`, `table_id`), not in `public.guest_request_view` (so not returned by `requests_take`, `requests_assign`, `requests_done`), not in `tenant_activity`, not in server logs, and not on the table map or the order list.
10. `guest_request_status` keeps its explicit `jsonb_build_object` key list (`id, kind, status, extras, payment, separate, created_at, done_at`); `message` is not added. pgTAP pins the key set.
11. **Column grants.** `message` is **not** added to the `authenticated` column grant on `public.guest_requests` (as `secret_hash` and `reopened_at`): a member cannot `select message` with the anon key and their JWT; only the role-checked definer `requests_inbox` reads it. `anon` has no grant on the table, as today.

### D. Deletion and privacy (changes spec AC 16 and 30)

12. The text is **blanked** (`message = null`) when the request leaves `open` and `taken` for any reason: done, cancelled, expired, dismissed, or closed by the order-end trigger. One `BEFORE UPDATE OF status` trigger, `private.gr_blank_message`, does it, so every writer is covered (`requests_done`, `requests_dismiss`, `guest_request_cancel`, `private.gr_persist_stale`, `private.gr_close_table`, `private.gr_order_ended`). An expired request not yet persisted keeps its text until the next write at its table or the nightly `private.prune_expired_data`, whose `gr_persist_stale(null, null)` blanks it: no text outlives the next night. The row itself is deleted by the existing 30-day prune; the prune's counts JSON does not change.
13. Guest requests stay out of `private.erase_guest_data`: there is no key (phone, e-mail) to find a message by, and the text is gone within a day.
14. The privacy page sentence in `apps/web/lib/copy/legal.ts` becomes: "Requests from the table code store only the table, the time and what was asked. A message you write there is seen only by the staff, removed when the request is closed (at the latest the next night), and should not include your name, phone number or other personal details."

### E. "Not appropriate"

15. On a message row, owner, manager and waiter get **Not appropriate** (open or taken), with a confirmation ("Close this message without replying?"). It calls a new definer `requests_dismiss(p_tenant_id, p_request_id, p_expected_version)`: `pos_require_role` (owner, manager, waiter, `guest_requests`), `stale_version` as `requests_done`, `invalid_transition` unless the effective state is `open` or `taken`, refuses other kinds with `invalid_input` (detail `kind`). It sets `status = 'dismissed'`, `resolved_at = now()`, `resolved_by = auth.uid()`, `secret_hash = null`; the trigger of AC 12 blanks the text at once. Dismissing twice returns the same row.
16. The guest sees a dismissed request like an expired one: the block goes back to the empty box with no message, so an abuser learns nothing.
17. A dismissed request is **not** in "Recently resolved" and not in "Resolved today" (both count `done` only, unchanged).

### F. The inbox row (changes spec AC 18, 19, 23, 26)

18. A message row's title is "Table 8 writes", and the text is shown below it as a quotation. It is rendered as a React text child only, never with `dangerouslySetInnerHTML` or a Markdown or linkify step; `<b>hi</b>` shows literally. The text element has `dir="auto"`, `whitespace-normal` and `[overflow-wrap:anywhere]`, so a 140-character word wraps on a phone without horizontal scroll.
19. Row actions: open: **I'll take it**, **Hand to a colleague**, **Not appropriate**; taken: **Done**, **Hand to a colleague**, **Not appropriate**.
20. A message request lights the **Calling** marker on the map (`isCalling` in `lib/domain/requests/inbox.ts` gains `message`).
21. "Recently resolved" shows a done message as "Table 8's message" without the text (it is blanked).
22. Live updates are unchanged: the `:requests` broadcast carries no text, and the client refetches `requests_inbox`.

## Data model (one migration, `20270117000000_guest_request_messages.sql`)

- `alter table public.guest_requests add column message text;`
- `kind` check: drop `guest_requests_kind_check`, add it with `'message'`. `status` check: drop `guest_requests_status_check`, add it with `'dismissed'`. `guest_requests_resolved_matches_status`: `status in ('done', 'cancelled', 'expired', 'dismissed')`.
- `guest_requests_message_shape check ((kind = 'message' and status in ('open', 'taken')) = (message is not null))` and `guest_requests_message_valid check (message is null or private.gr_message_ok(message))`.
- `private.gr_message_ok(text)` (immutable, like `gr_extras_ok`): `char_length` 1–140, already normalised (`btrim(regexp_replace(m, '\s+', ' ', 'g')) = m`), no `[[:cntrl:]]`, no format character of AC 2, no link (`~*`, the same pattern and TLD list as AC 2).
- `private.gr_message_normalise(text)`: the whitespace collapse and trim; the create function normalises, then checks, and raises `22023 invalid_input` (detail `message`) or `GR008`.
- Index: `create unique index guest_requests_one_message_idx on public.guest_requests (tenant_id, table_id) where kind = 'message' and status = 'open';` The other two partial indexes are unchanged.
- `private.gr_raise`: `message_has_link` → `GR008` ("Please leave out links and e-mail addresses"), `message_full` → `GR009` ("Your table already sent a message"). Added to `GUEST_REQUEST_ERROR_CODES` and mapped in `apps/web/lib/guest-request/errors.ts`.
- `guest_request_create` gains `p_message text default null`. Because the signature changes, the migration **drops** `guest_request_create(text, text, text, text[], text, boolean)` and creates the new one (a `create or replace` would leave the old one as an overload), then revokes from `public, anon, authenticated` and grants `service_role` only. A non-message kind with a message, or a message kind with extras or payment, is `invalid_input`. The message branch locks as the call branch, merges per AC 8, and returns the same columns as today (no `message`).
- `private.gr_blank_message()` and its `BEFORE UPDATE OF status` trigger (AC 12).
- `requests_dismiss` (AC 15), executable by `authenticated`.
- `requests_inbox`: `message` in each live request; "Recently resolved" and "Resolved today" unchanged (they read `done`).
- Constants and types: `GUEST_REQUEST_KINDS` and `GUEST_REQUEST_STATUSES` gain `message` and `dismissed`; `GUEST_MESSAGE_MAX_LENGTH`, `GUEST_MESSAGE_LINK_TLDS`; `pnpm db:types`.
- Catalog guards: **031** moves (the `guest_request_create` signature in its writes table); the anon list stays ten and `guest_request_status` stays stable. **018** needs no edit: its kitchen probe finds `requests_dismiss` by name and expects `42501`, which `pos_require_role` gives. **001** (table count), **017** and **030** (prune counts JSON) are not affected.

## Tests

- **pgTAP 032**: `gr_message_ok` and the create function accept 1 and 140 code points (with an emoji) and refuse 0 and 141; collapse `"a \n\t b"` to `"a b"`; refuse a control and a bidi character (`22023`); refuse `http://x.y`, `www.x`, `a@b.co`, `bistro.com` (`GR008`) and accept `2.5 l of water` and `table 7.Thanks`; a direct `insert` of an un-normalised text fails the check; identical send is a no-op; append and `version` bump; append over 140 is `GR009`; a taken message lets a new one be created; the cap counts the insert, not the append; `guest_request_status` keys contain no `message` for a message request; `requests_dismiss` by owner, manager and waiter, refused for host and kitchen (`42501`), for a call (`22023`), on `stale_version`; dismissed is hidden from the guest status, the live list, "Recently resolved" and "Resolved today"; the text is null after done, cancel, dismiss, order end and a persisted expiry; the prune blanks a stale one and deletes it after 30 days. Its grant guards grow: the staff-function list gains `requests_dismiss` (eight, `authenticated` only) and the private-helper list gains `gr_message_ok`, `gr_message_normalise` and `gr_blank_message`.
- **pgTAP 031**: the new `guest_request_create` signature in the writes table (anon and authenticated `42501`, service_role runs); the old signature no longer exists; `has_column_privilege('authenticated', 'public.guest_requests', 'message', 'select')` and the same for `anon` are false; the anon definer list is still the ten reads.
- **Vitest**: `guestMessageSchema` with the same cases as pgTAP (one case list in `packages/shared`); the action takes the three buckets in order and calls `guestRpc` with `p_message` only after them; `GR008`, `GR009` mapping; `isCalling` for `message`; `RATE_LIMITS` pin gains the new bucket; `GuestRequestPage` never renders the sent text; `RequestRow` renders `<img src=x onerror=alert(1)>` as text and has no `dangerouslySetInnerHTML`; `constants.test.ts` maps GR001 to GR009.
- **Playwright**: `e2e/guest-requests.spec.ts` (phone): send a message, the page shows "Your message was sent." and its body does not contain the text after a reload; a link is refused with the message; cancel. `e2e/requests.staff.spec.ts`: the row shows the text live; a 140-character unbroken word causes no horizontal scroll on the phone viewport; **Not appropriate** removes the row, it is not in "Recently resolved", and the guest page goes back to the empty box.

## Delivery

One follow-up PR in phase 12, `feat/<issue>-guest-messages`, about 30 files (one migration, pgTAP 031 and 032, shared constants, schemas and types, the guest action and copy, the inbox action, components and copy, `legal.ts`, two e2e specs, README). Agents: db-architect first, then backend and frontend on the same branch, qa last; `security-reviewer` is required (SQL, a public form, rate limits). No split unless it passes 50 files.

## Open questions (recommended default applies after 24 hours)

- **QA1. "Not appropriate" for calls and extras too?** Default: **no**, messages only; a call carries nothing to judge, and **Done** already closes it.
- **QA2. The message bucket's size.** Default: **10 per hour per IP and restaurant**. Guests on the restaurant Wi-Fi share one IP, so a busy room may hit it; the alternative is 20.
- **QA3. A demo message.** Default: **yes**, `private.seed_demo_guest_requests` adds one open message ("Could we have the dessert menu, please?") on a table other than the guest table, so the inbox shows the feature after each reset. It touches `private.seed_demo_guest_requests` and the demo assertion in pgTAP 032 (`bill:done,bill:open,call:done,call:open,extras:done` gains `message:open`).
