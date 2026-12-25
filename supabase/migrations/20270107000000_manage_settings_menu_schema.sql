-- Spec 006 (manage), part 006b, task B1, part 1 of 3: schema and grants for settings and menu.
--
--   * menu_items.archived_at (Q-W: an item with history is archived, never restorable in this phase) and
--     menu_items.featured (the "House recommendation" star, AC 10), and the price ceiling of AC 10 (1.000.000,00).
--   * Archived items are invisible to every client read: the select policy of menu_items now hides them from anon
--     and authenticated alike (AC 11), so the public menu, the QR menu, the POS menu and the 13b add list cannot show
--     one even if a loader forgets to filter. Definers (pos_add_line, the manage writers, stats) bypass RLS and
--     decide for themselves.
--   * Q-X (AC 21), the part that belongs to 006b: insert, update (column-level grants included) and delete on
--     menu_categories, menu_items and opening_hours are revoked from `authenticated`, and so are their write
--     policies. Every write is a definer function (migration 20270107000100). areas, dining_tables and map_elements
--     stay as they are until 006c.
--   * tenants.update(name, timezone) is revoked too, with its owner policy. It is not in the AC 21 list, but it
--     would let an owner skip manage_update_profile: the owner-only timezone rule, MG008 and the read-only demo
--     profile (Q-Y). tenants had no other client write.

-- ============================================================ menu_items
alter table public.menu_items
  add column archived_at timestamptz,
  add column featured boolean not null default false,
  -- AC 10: 0 is allowed, the maximum is 1.000.000,00 (in minor units)
  add constraint menu_items_price_max check (price_minor <= 100000000);

-- the manage list and every writer read the active items of a category in order
create index menu_items_active_idx on public.menu_items (tenant_id, category_id, sort_order) where archived_at is null;

-- ============================================================ RLS: archived items are hidden, writes are definers only
drop policy menu_items_select on public.menu_items;
create policy menu_items_select on public.menu_items for select to anon, authenticated using (archived_at is null);

drop policy menu_items_insert on public.menu_items;
drop policy menu_items_update on public.menu_items;
drop policy menu_items_delete on public.menu_items;
drop policy menu_categories_insert on public.menu_categories;
drop policy menu_categories_update on public.menu_categories;
drop policy menu_categories_delete on public.menu_categories;
drop policy opening_hours_insert on public.opening_hours;
drop policy opening_hours_update on public.opening_hours;
drop policy opening_hours_delete on public.opening_hours;
drop policy tenants_update_owner on public.tenants;

-- Revoking the table privilege also removes every column-level grant of the same kind (hardening's
-- update (name, sort_order ...), the 003 labels, the 004 station, the opening_hours columns, tenants.name/timezone).
revoke insert, update, delete on public.menu_categories, public.menu_items, public.opening_hours from authenticated;
revoke update on public.tenants from authenticated;
