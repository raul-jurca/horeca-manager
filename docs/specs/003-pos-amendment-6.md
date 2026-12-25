# Spec 003, amendment 6: archived items and tables, the kitchen role, turned-off members (spec 006)

Author: product owner (spec 006 review, 2026-12-25), drafted by the tech lead · Status: approved (product owner + tech reviewer agents, 2026-12-25) · Amends `docs/specs/003-pos.md` and amendments 1–5, delivered in 006a, 006k, 006b and 006c

## Problem

Spec 006 lets owners and managers archive menu items and tables, adds a `kitchen` role and
lets members be turned off. The POS must respect all three.

## Acceptance criteria

1. **Archived items** (`menu_items.archived_at` set) never appear in the POS menu or the
   public and QR menus. `pos_add_line` refuses one with POS08 (detail `archived`). Lines
   already on an order keep their snapshot and are unaffected.
2. **Archived tables** (`dining_tables.archived_at` set) never appear on the table map or in
   table lists. `pos_open_order` refuses one with POS10 (`not_found`, detail `archived`).
   Past orders on them stay readable.
3. **Kitchen role.**
   - `kitchen` opens only `/pos/kitchen` and `/pos/bar` (feature `kds`) and `/account`; `/pos`
     redirects it to `/pos/kitchen`; the table map, orders and bills give 403.
   - `kitchen` is added to the role lists of `pos_set_ticket_status`, `pos_bump_ticket`,
     `pos_unbump_ticket` and `pos_set_line_status` (station transitions). Every other POS
     writer, and `set_menu_item_available`, refuses it (42501).
   - `orders`, `order_lines` and `tenant:<id>:orders` stay readable by every active member.
     The `payments` and `payment_lines` read policies exclude `kitchen`; host keeps its access.
   - Amendment 1's `kitchen@` account becomes role `kitchen`.
4. **Sold-out switch.** `set_menu_item_available` stays a definer for owner, manager, host
   and waiter, not kitchen. The direct update grant on `menu_items.available` is revoked with
   the other direct grants (spec 006 AC 21).
5. **Turned-off members** (`tenant_members.active = false`) fail `is_member` and `has_role`,
   so every POS read, write and Realtime topic refuses them.
6. **Tables in use.** A table seated without an order is still in use: a `seated`
   reservation whose `ends_at` is in the future, or a queue entry seated on it in the current
   open period, blocks deleting it or moving it to another area (spec 006 MG006), like an open
   order. pgTAP.
7. **Live map.** Table changes from `/manage` reach open table maps through the new private
   topic `tenant:<id>:tables` (ids only).
8. **Tests.** pgTAP for each refusal above and the kitchen catalog test; Playwright: kitchen
   lands on `/pos/kitchen` and can bump; an archived table is not on the map.
