# 0014. Turned-off members are enforced in `is_member` and `has_role`

- Status: Accepted
- Date: 2026-12-25

## Context

Spec 006 (AC 26) lets an owner or manager turn an account off without removing it. A turned-off
member keeps the membership and can be turned on again. Removing the membership is a separate
action.

Every RLS policy, every definer function and the Realtime policy on `realtime.messages` decide
access through `private.is_member` and `private.has_role`. A turned-off member must lose access
everywhere at once, not policy by policy.

Staff seats count toward `max_staff` (AC 24). Two writers can race for the last seat, and two
writers can race on the last active owner.

## Decision

- **A flag on the membership.** `tenant_members.active boolean not null default true`. Turning
  off sets it to false and keeps the row. "Remove" deletes the row.
- **One place.** `private.is_member` and `private.has_role` return false for an inactive member.
  These two are the only places that check the flag. The policies, the definer functions
  (`pos_require_role` included) and the `realtime.messages` policy follow from them.
- **The gate.** `public.member_context` returns no row for an inactive member, so the gate treats
  them as a non-member. `public.my_membership_off(tenant)` tells the gate that the caller's own
  row is off, so it can show "Your access to <restaurant> is off". It reveals nothing about any
  other member.
- **Accepting never turns a member on.** `accept_invite` for an inactive member fails with IV010
  (`member_turned_off`). A manager turns the member on.
- **Seats.** `max_staff` counts active members (owners included) and open invites (not accepted,
  not revoked, not expired). An invite, an acceptance and a turn-on are refused when the count
  would pass the limit (PL002, detail `max_staff`).
  - Each of the three takes the per-tenant lock `private.staff_lock(tenant)` before it counts.
    The lock is `pg_advisory_xact_lock` on `hashtextextended('staff:' || tenant)`.
  - After the lock, each one runs its gate again. A caller who waited for another writer is
    checked against what that writer committed.
  - Lock order: the tenant row (only `accept_invite`), then the staff lock, then the invite or
    member row.
- **Turned-off members do not count** toward `max_staff`. The plan usage shown to the platform
  admin counts active members too.
- **The demo.** The demo tenant refuses a turn-off, a removal and a role change (MG014).

## Alternatives considered

- **Check `active` in each policy and each definer.** Rejected. Each new policy could forget the
  check. One helper cannot forget it.
- **Delete the membership on turn-off.** Rejected. Turning on would need a new invite, and the
  role and the name would be lost. Spec 006 AC 26 keeps the membership.
- **Count the seats without a lock.** Rejected. Two invites, or an invite and a turn-on, could
  each pass the last seat.
- **Take the staff lock in the platform admin's invite functions too.** Not done. An open owner
  invite already holds a seat in the count. Only `accept_invite` adds an active member, and it
  checks the limit under the lock, so active seats cannot pass the limit.

## Consequences

- One place answers "may this person act here". Anything built on `is_member` or `has_role`
  follows the flag without a change.
- Known limits:
  - An already-joined Realtime channel keeps receiving until the page is refreshed. The spec 013
    note covers plan changes the same way. The channel carries ids and statuses only
    ([ADR 0006](0006-pos-data-model-and-writes.md)).
  - Remove keeps the Auth account and the person's history (orders, payments, voids), because
    they reference the user id.
- A turned-off member cannot rename themselves either. `update_my_display_name` checks the flag.
- Any new staff writer must take the staff lock in the order above. Otherwise it can deadlock or
  race the last-owner rule.
- Spec 006 AC 39 lists the pgTAP cases for this rule: a turned-off waiter reads no orders, gets
  42501 on `pos_open_order`, is refused on the orders topic, and `accept_invite` does not turn
  them on.
