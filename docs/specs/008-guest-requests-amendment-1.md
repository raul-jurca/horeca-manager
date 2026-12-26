# Spec 008, amendment 1: "Something else", a short free-text request from the table

Author: product owner (changes Q2, 2026-12-26), drafted by the tech lead · Status: approved 2026-12-26 with review edits applied (product owner and tech) · Amends `docs/specs/008-guest-requests.md` (built: 008a #266, 008b #269, 008c #270). Replaces AC 8, changes AC 9, 12, 14, 16, 18, 19, 23, 26 and 30, and the line "Free-text requests (Q2)" under "Out of scope".

## Why

Q2 was "no free text": the four fixed items only. The product owner has changed it: a guest may also write a short message ("Could we have the dessert menu?", "Can you turn the music down?"). The risks that led to Q2 (abuse from a printed code, personal data, moderation) stay, so this amendment keeps the text short, plain, never public, short-lived, and gives staff a way to close an abusive one.

## Decisions in one place

| Point | Decision | Why |
| --- | --- | --- |
| Kind | new `kind` value `message`, column `message text` | One request kind per block on the page, as today; the inbox, cookie and expiry code already branch on `kind`. |
| Text shape | 1–140 characters (code points) after whitespace is collapsed and trimmed | A phone-sized note; long enough for the design's examples. |
| Links, e-mail addresses | **refused**, `GR008`, with a message | Stripping would send a text the guest did not write, and a guest who pasted a link would not know it was cut. Refusing tells them, and keeps the inbox free of anything a waiter could tap. |
| Control and invisible characters | **refused** (`invalid_input`), from explicit code-point lists | A phone keyboard cannot type them; they only arrive in crafted requests. Newlines and tabs are whitespace and are collapsed, not refused. The emoji joiners U+200C and U+200D are allowed. |
| Second message at the table | **appended** to the open one, `" · "` between, within 140 in total; over 140 is `GR009` | Replacing would let the next guest at the table silently wipe the first guest's message. Appending keeps both, and the cap bounds it. |
| Rate limit | the two existing create buckets **plus** a new `guest-request-message.ip-tenant`, 20 per hour | Free text is the abuse channel; it gets a limit of its own without lowering the limits on calls and bills. One open message per table, the 140 cap and the tenant cap bound the rest. |
| Demo tenant | a fixed text is stored instead of the guest's | The demo's one-click staff logins are public: a typed text would be readable by every visitor. |
| Text after close | **blanked** as soon as the request leaves `open`/`taken` | Staff need it only while they act on it; it may hold personal data despite the warning. |
| "Not appropriate" | new status `dismissed`, owner, manager and waiter, `message` requests only | A status, not a reason column: every reader already filters on status, so it drops out of the inbox, the guest page and "Recently resolved" with no further rule. |

## Acceptance criteria

Numbers below are this amendment's; "spec AC n" means an acceptance criterion of spec 008.

### A. The guest page (replaces spec AC 8)

1. The guest page gains a fourth block, **Something else**, under **We also need**: a labelled text box ("Write to the staff"), a live counter ("0 / 140"), the hint "Please don't write your name, phone number or links." and a **Send** button. It follows the **Something else** part of `LaMasa.dc.html` (screen 19).
2. The text is plain text. Before it is sent, `guestMessageSchema` (new, `packages/shared/src/schemas/guest-request.ts`):
   - replaces every run of characters of `GUEST_MESSAGE_WHITESPACE` with one space (U+0020) and trims spaces at both ends;
   - counts **code points** (`[...s].length`, the same as Postgres `char_length`), not UTF-16 units, and refuses 0 or more than `GUEST_MESSAGE_MAX_LENGTH = 140`; the live counter uses the same count after normalising;
   - refuses any character of `GUEST_MESSAGE_REFUSED_CONTROL` or `GUEST_MESSAGE_REFUSED_FORMAT` (`invalid_input`, detail `message`);
   - refuses anything that looks like a link with `GR008 message_has_link`: a scheme (`[a-z][a-z0-9+.-]*://`), `www.`, an e-mail address (one or more characters that are neither whitespace nor `@`, then `@`, then the same, a `.`, and the same), or a bare host `[a-z0-9-]+\.<tld>` where `<tld>` is one of `GUEST_MESSAGE_LINK_TLDS` (`com`, `net`, `org`, `io`, `es`, `ro`, `eu`, `info`, `me`, `app`, `ly`, `link`), with the start or end of the text or a character other than `[a-z0-9-]` on each side. Case-insensitive, ASCII letters only. The page says "Please leave out links and e-mail addresses."
   - **Parity.** `packages/shared/src/constants.ts` exports the three code-point lists, and each engine builds its own patterns from them:
     - `GUEST_MESSAGE_WHITESPACE`: U+0009, U+000A, U+000D, U+0020, U+00A0, U+1680, U+2000–U+200A, U+2028, U+2029, U+202F, U+205F, U+3000;
     - `GUEST_MESSAGE_REFUSED_CONTROL`: U+0000–U+0008, U+000B, U+000C, U+000E–U+001F, U+007F–U+009F (so U+0085 is refused, not collapsed);
     - `GUEST_MESSAGE_REFUSED_FORMAT`: U+200B, U+200E, U+200F, U+202A–U+202E, U+2060–U+2069, U+FEFF. U+200C and U+200D (the joiners in emoji such as 👩‍🍳) are **allowed**.
     - Neither engine uses `\s`, `\S`, `\b`, `[[:space:]]` or `[[:cntrl:]]`: they differ between JS and Postgres (U+0085, U+FEFF), depend on the database locale, and `\b` is backspace in Postgres. Every class is an explicit bracket of `\uXXXX` escapes (JS with the `u` flag; Postgres ARE escapes).
     - The database runs the same rules again (see Data model). Its lists live in `private.gr_message_charsets()`, which returns them as `jsonb`.
3. **Send** calls `createGuestRequest(slug, { token, kind: "message", message })`. On success the text box is emptied and the block shows "Your message was sent." with **Cancel** (this device only, while open, spec AC 11 unchanged; the cookie is `gr_message_<hash>`). Taken: "A waiter is coming." Done: back to the empty box with "Done at 20:41" for 10 minutes. Expired or dismissed: back to the empty box, no message.
4. **The text is never shown back.** Not on the guest page, not in the action's result, not after a reload: `guest_request_create` returns no message column, `guest_request_status` (anon) returns none (AC 10), and the page renders the state from `kind` and `status` only. A second phone at the table sees "Your table sent a message." without the text.
5. **Closed**, **Not available** and **This code no longer works** (spec AC 9) apply to the block as to the other three.

5a. **Demo tenant.** On a tenant with `is_demo`, `guest_request_create` validates the guest's real text first (length, characters, links: the guest flow is the same, refusals included), then stores the fixed text `GUEST_MESSAGE_DEMO_TEXT` = "Demo message: text you type is not shown in the public demo." instead of it. The substitution is in the database function, never in the Server Action, so no caller can skip it. A second send on the demo is then an identical text and a no-op (AC 8). Reason: the demo's one-click waiter and manager logins are public, and a typed text would be shown to every visitor until the nightly reset.

### B. Limits (changes spec AC 12 and 14)

6. A message takes the existing create buckets `guest-request.ip-tenant` (30/h) and `guest-request.ip` (60/h), then a new bucket `guest-request-message.ip-tenant`: **20 per hour per IP and restaurant**, in `RATE_LIMITS`. Order in the action: parse, the two shared buckets, the message bucket, then `guestRpc`. Over any of them: `RATE_LIMITED`, the existing message.
7. A new message request counts toward the 300-per-hour tenant cap (`GR006`); an append does not (the cap counts inserts, as for extras).
8. **One open message request per table.** A second **Send** while one is `open`:
   - identical text (after normalising) is a no-op and returns the open request;
   - other text is appended as `<old> · <new>` and bumps `version`; if the result is over 140 code points it is refused with `GR009 message_full` and the page says "Your table already sent a message. Call the waiter if it can't wait.";
   - once the open one is taken, a new **Send** creates a new request (as extras).

### C. Who sees the text

9. Staff see the text **only in the To resolve inbox** (`/r/<tenant>/pos/requests`), through `requests_inbox`, which gains `message` on each live request. It is not in the Realtime payload (`private.gr_notify` keeps `id`, `status`, `table_id`), not in `public.guest_request_view` (so not returned by `requests_take`, `requests_assign`, `requests_done`), not in `tenant_activity`, not in server logs, and not on the table map or the order list.

9a. `requests_inbox` reads `message` only for rows whose computed state (`private.guest_request_state`, with the open clock `coalesce(reopened_at, created_at)`) is `open` or `taken`. "Recently resolved" never selects the column, so a taken message past its 60 minutes that is not yet persisted shows there without its text.

10. `guest_request_status` keeps its explicit `jsonb_build_object` key list (`id, kind, status, extras, payment, separate, created_at, done_at`); `message` is not added. pgTAP pins the key set.
11. **Column grants.** `message` is **not** added to the `authenticated` column grant on `public.guest_requests` (as `secret_hash` and `reopened_at`): a member cannot `select message` with the anon key and their JWT; only the role-checked definer `requests_inbox` reads it. `anon` has no grant on the table, as today.

### D. Deletion and privacy (changes spec AC 16 and 30)

12. The text is **blanked** (`message = null`) when the request leaves `open` and `taken` for any reason: done, cancelled, expired, dismissed, or closed by the order-end trigger. One `BEFORE UPDATE OF status` trigger, `private.gr_blank_message`, does it only when `new.status` is not `open` or `taken`, so every closing writer is covered (`requests_done`, `requests_dismiss`, `guest_request_cancel`, `private.gr_persist_stale`, `private.gr_close_table`, `private.gr_order_ended`), and a request that `private.gr_member_left` (008a) sends back to `open` when its taker leaves keeps its text. An expired or timed-out request not yet persisted keeps its text in the row (never shown: AC 9a) until the next write at its table or the nightly `private.prune_expired_data`, whose `gr_persist_stale(null, null)` blanks it: no text outlives the next night. The row itself is deleted by the existing 30-day prune; the prune's counts JSON does not change.
13. Guest requests stay out of `private.erase_guest_data`: there is no key (phone, e-mail) to find a message by, and the text is gone within a day.
14. The privacy page sentence in `apps/web/lib/copy/legal.ts` becomes: "Requests from the table code store only the table, the time and what was asked. A message you write there is seen only by the staff, removed when the request is closed (at the latest the next night), and should not include your name, phone number or other personal details."

### E. "Not appropriate"

15. On a message row, owner, manager and waiter get **Not appropriate** (open or taken), with a confirmation: "Close this message as not appropriate? The guest won't be told.", buttons **Close it** and **Keep**. **Close it** calls a new definer `requests_dismiss(p_tenant_id, p_request_id, p_expected_version)`, in the order of `requests_done`:
    1. `pos_require_role` (owner, manager, waiter, `guest_requests`);
    2. lock the row `for update`; not found is `POS10 not_found`;
    3. already `dismissed`: return the row, before any version check;
    4. `kind <> 'message'`: `invalid_input` (detail `kind`);
    5. `stale_version` against `p_expected_version`;
    6. `invalid_transition` unless the computed state is `open` or `taken`.

    It then sets `status = 'dismissed'`, `resolved_at = now()`, `resolved_by = auth.uid()`, `secret_hash = null`; the trigger of AC 12 blanks the text at once. A second dismiss, even with the old version, returns the same row.
16. The guest sees a dismissed request like an expired one: the block goes back to the empty box with no message, so an abuser learns nothing.
17. A dismissed request is **not** in "Recently resolved" and not in "Resolved today" (both count `done` only, unchanged).

### F. The inbox row (changes spec AC 18, 19, 23, 26)

18. A message row's title is "Message from table 8" (with the table label), and the text is shown below it as a quotation. It is rendered as a React text child only, never with `dangerouslySetInnerHTML` or a Markdown or linkify step; `<b>hi</b>` shows literally. The text element has `dir="auto"`, `whitespace-normal` and `[overflow-wrap:anywhere]`, so a 140-character word wraps on a phone without horizontal scroll.
19. Row actions: open: **I'll take it**, **Hand to a colleague**, **Not appropriate**; taken: **Done**, **Hand to a colleague**, **Not appropriate**.
20. A message request lights the **Calling** marker on the map (`isCalling` in `lib/domain/requests/inbox.ts` gains `message`).
21. "Recently resolved" shows a done message as "Table 8's message" without the text (it is blanked).
22. Live updates are unchanged: the `:requests` broadcast carries no text, and the client refetches `requests_inbox`.

## Data model (one migration, `20270117000000_guest_request_messages.sql`)

- `alter table public.guest_requests add column message text;`
- `kind` check: drop `guest_requests_kind_check`, add it with `'message'`. `status` check: drop `guest_requests_status_check`, add it with `'dismissed'`. `guest_requests_resolved_matches_status`: `status in ('done', 'cancelled', 'expired', 'dismissed')`.
- `guest_requests_message_shape check ((kind = 'message' and status in ('open', 'taken')) = (message is not null))` and `guest_requests_message_valid check (message is null or private.gr_message_ok(message))`.
- `private.gr_message_charsets()` (immutable): `jsonb` with the three code-point lists and the TLD list of AC 2, written out in the migration as constants.
- `private.gr_message_normalise(text)`: every run of the whitespace list becomes one U+0020, then `btrim(x, ' ')`; the bracket is built from the explicit list, never `\s`.
- `private.gr_message_ok(text)` (immutable, like `gr_extras_ok`): `char_length` 1–140, already normalised (`gr_message_normalise(m) = m`), no character of the control or format lists, no link (`~*`, the patterns of AC 2 with explicit brackets and explicit boundaries, never `\b`).
- The create function normalises, then checks, and raises `22023 invalid_input` (detail `message`) or `GR008`; on an `is_demo` tenant it then replaces the text with the demo constant (AC 5a), which itself passes `gr_message_ok`.
- Index: `create unique index guest_requests_one_message_idx on public.guest_requests (tenant_id, table_id) where kind = 'message' and status = 'open';` The other two partial indexes are unchanged.
- `private.gr_raise`: `message_has_link` → `GR008` ("Please leave out links and e-mail addresses"), `message_full` → `GR009` ("Your table already sent a message"). Added to `GUEST_REQUEST_ERROR_CODES` and mapped in `apps/web/lib/guest-request/errors.ts`.
- `guest_request_create` gains `p_message text default null`. Because the signature changes, the migration **drops** `guest_request_create(text, text, text, text[], text, boolean)` and creates the new one (a `create or replace` would leave the old one as an overload), then revokes from `public, anon, authenticated` and grants `service_role` only. A non-message kind with a message, or a message kind with extras or payment, is `invalid_input`. The message branch locks as the call branch, merges per AC 8, and returns the same columns as today (no `message`).
- `private.gr_blank_message()` and its `BEFORE UPDATE OF status` trigger (AC 12): `if new.status not in ('open', 'taken') then new.message := null; end if;`.
- `requests_dismiss` (AC 15), executable by `authenticated`.
- `requests_inbox`: `message` in each live request, read only when the computed state is `open` or `taken` (AC 9a); "Recently resolved" and "Resolved today" unchanged (they read `done`, never `message`).
- Demo: `private.seed_demo_guest_requests` adds one open message, "Could we have the dessert menu, please?" (already normalised, so it passes the check), on a table other than the guest table.
- Constants and types: `GUEST_REQUEST_KINDS` and `GUEST_REQUEST_STATUSES` gain `message` and `dismissed`; `GUEST_MESSAGE_MAX_LENGTH`, `GUEST_MESSAGE_WHITESPACE`, `GUEST_MESSAGE_REFUSED_CONTROL`, `GUEST_MESSAGE_REFUSED_FORMAT`, `GUEST_MESSAGE_LINK_TLDS`, `GUEST_MESSAGE_DEMO_TEXT`; `pnpm db:types`.
- Catalog guards: **031** moves (the `guest_request_create` signature in its writes table); the anon list stays ten and `guest_request_status` stays stable. **018** needs no edit: its kitchen probe finds `requests_dismiss` by name and expects `42501`, which `pos_require_role` gives. **001** (table count), **017** and **030** (prune counts JSON) are not affected.

## Tests

- **One case list, two runners.** `packages/shared/src/guest-message-cases.json` holds every validation case (input, expected normalised text or expected error): 1 and 140 code points with an emoji, 0 and 141; `"a \n\t b"` → `"a b"`; U+00A0 and U+3000 collapsed; U+0085 and a C0 control refused; U+FEFF and U+202E refused; `👩‍🍳` (with U+200D) accepted; `http://x.y`, `www.x`, `a@b.co`, `bistro.com` refused with `GR008`; `2.5 l of water` and `table 7.Thanks` accepted. Vitest reads the JSON. pgTAP cannot read files, so pgTAP 032 holds the same cases as a `values` list between `-- cases:begin` and `-- cases:end`, and the code-point lists as literals between `-- charsets:begin` and `-- charsets:end`. A Vitest parity test parses both blocks and compares them with the JSON and with the `constants.ts` lists; pgTAP compares its literals with `private.gr_message_charsets()`. Drift on either side fails a test.
- **pgTAP 032**: every case of the list through `gr_message_ok`, `gr_message_normalise` and the create function; a direct `insert` of an un-normalised text fails the check; identical send is a no-op; append and `version` bump; append over 140 is `GR009`; a taken message lets a new one be created; the cap counts the insert, not the append; `guest_request_status` keys contain no `message` for a message request; `requests_dismiss` by owner, manager and waiter, refused for host and kitchen (`42501`), for a call (`22023`), on `stale_version`; a second dismiss with the old version returns the row; dismissed is hidden from the guest status, the live list, "Recently resolved" and "Resolved today"; the text is null after done, cancel, dismiss, order end and a persisted expiry, and kept when `gr_member_left` reopens a taken message; an unpersisted, timed-out taken message is in "Recently resolved" with no `message` key; on the demo tenant the create stores `GUEST_MESSAGE_DEMO_TEXT` and still refuses a link; the demo seed assertion `bill:done,bill:open,call:done,call:open,extras:done` gains `message:open`; the prune blanks a stale one and deletes it after 30 days. Its grant guards grow: the staff-function list gains `requests_dismiss` (eight, `authenticated` only) and the private-helper list gains `gr_message_ok`, `gr_message_normalise` and `gr_blank_message`.
- **pgTAP 031**: the new `guest_request_create` signature in the writes table (anon and authenticated `42501`, service_role runs); the old signature no longer exists; `has_column_privilege('authenticated', 'public.guest_requests', 'message', 'select')` and the same for `anon` are false; the anon definer list is still the ten reads.
- **Vitest**: `guestMessageSchema` over the JSON case list, and the parity test above; the action takes the three buckets in order and calls `guestRpc` with `p_message` only after them; `GR008`, `GR009` mapping; `isCalling` for `message`; `RATE_LIMITS` pin gains the new bucket at 20 per hour; the counter counts code points after normalising; `GuestRequestPage` never renders the sent text; `RequestRow` renders `<img src=x onerror=alert(1)>` as text and has no `dangerouslySetInnerHTML`; `constants.test.ts` maps GR001 to GR009.
- **Playwright**: `e2e/guest-requests.spec.ts` (phone): send a message, the page shows "Your message was sent." and its body does not contain the text after a reload; a link is refused with the message; cancel. `e2e/requests.staff.spec.ts`: the row shows the text live; a 140-character unbroken word causes no horizontal scroll on the phone viewport; **Not appropriate** shows the confirmation, **Close it** removes the row, it is not in "Recently resolved", and the guest page goes back to the empty box.

## Delivery

One follow-up PR in phase 12, `feat/<issue>-guest-messages`, about 30 files (one migration, pgTAP 031 and 032, shared constants, schemas and types, the guest action and copy, the inbox action, components and copy, `legal.ts`, two e2e specs, README). Agents: db-architect first, then backend and frontend on the same branch, qa last; `security-reviewer` is required (SQL, a public form, rate limits). No split unless it passes 50 files.

## Decisions (2026-12-26)

- **QA1. "Not appropriate" for calls and extras too?** No: messages only. A call carries nothing to judge, and **Done** already closes it.
- **QA2. The message bucket's size.** **20 per hour per IP and restaurant**. Guests share the restaurant Wi-Fi, and abuse is already limited by one open message per table, the 140 cap and the 300-per-hour tenant cap.
- **QA3. A demo message.** Yes: one seeded open message on a table other than the guest table (Data model), and visitor-typed texts are replaced by the fixed demo text (AC 5a).
