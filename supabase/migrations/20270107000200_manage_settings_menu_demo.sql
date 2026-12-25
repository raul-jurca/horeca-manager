-- Spec 006 (manage), part 006b, task B1, part 3 of 3: the demo.
--
-- seed_demo_tenant (20270106000100) still inserts the demo restaurant, its menu and its hours. What spec 006 adds
-- to it lives in private.seed_demo_manage_state, so that function is not copied again: the country, the Recommended
-- star on three dishes and one archived dish. supabase/seed.sql calls it after seed_demo_tenant and
-- private.reset_demo_tenant calls it right after re-seeding, so the nightly reset restores the profile (name,
-- description, address, phone, timezone and country), the money display, the opening hours and the menu with its star
-- and archived state (AC 37). An archived dish is invisible to every client read (see 20270107000000).

create function private.seed_demo_manage_state(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;
  update public.tenants set country = 'RO' where id = p_tenant_id;
  -- only the bistro has the seeded menu
  if p_tenant_id <> '10000000-0000-0000-0000-000000000001' then return; end if;
  update public.menu_items set featured = (id in (
      'e0000000-0000-0000-0001-000000000001',   -- Ciorbă de burtă
      'e0000000-0000-0000-0001-000000000007',   -- Sarmale cu mămăligă
      'e0000000-0000-0000-0001-000000000017'))  -- Papanași
  where tenant_id = p_tenant_id;
  -- a retired dish: archived, so it shows nowhere and cannot be added to an order (a fixed time: a reset restores the same row)
  insert into public.menu_items (id, tenant_id, category_id, name, description, price_minor, currency, available, sort_order,
                                 archived_at)
  values ('e0000000-0000-0000-0001-000000000029', p_tenant_id, 'c0000000-0000-0000-0001-000000000002',
          'Tocăniță de vițel', 'Scoasă din meniu', 4400, 'RON', false, 99, timestamptz '2026-11-25 09:00+00')
  on conflict (id) do update set archived_at = excluded.archived_at, featured = false
  where public.menu_items.tenant_id = p_tenant_id;
end $$;
revoke all on function private.seed_demo_manage_state(uuid) from public, anon, authenticated;
grant execute on function private.seed_demo_manage_state(uuid) to service_role;

-- ============================================================ demo reset
-- The 20270106000100 version with one change: the call to private.seed_demo_manage_state after seed_demo_tenant.
create or replace function private.reset_demo_tenant(p_tenant_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

  -- Reservations and the queue first: they reference dining_tables (restrict), and the notifications (reservation
  -- and queue rows alike) reference them. The queue's secrets (token hashes, subscriptions) go with its entries.
  delete from public.notifications where tenant_id = p_tenant_id;
  delete from public.queue_events where tenant_id = p_tenant_id;
  delete from public.queue_entry_secrets where tenant_id = p_tenant_id;
  delete from public.queue_entries where tenant_id = p_tenant_id;
  delete from public.queue_settings where tenant_id = p_tenant_id;  -- back to the defaults, re-seeded below
  delete from public.reservation_events where tenant_id = p_tenant_id;
  delete from public.reservations where tenant_id = p_tenant_id;
  delete from public.reservation_settings where tenant_id = p_tenant_id;  -- back to the defaults, re-seeded below

  -- Spec 006 AC 37: staff invites are cleared (invites are off on the demo, so any row is a leftover).
  delete from public.tenant_invites where tenant_id = p_tenant_id;

  delete from public.payment_lines where tenant_id = p_tenant_id;
  delete from public.payments where tenant_id = p_tenant_id;
  delete from public.order_lines where tenant_id = p_tenant_id;
  delete from public.orders where tenant_id = p_tenant_id;
  -- Every order is gone, so order numbers start again at 1 (pos_open_order recreates a missing row).
  update private.order_counters set last_number = 0 where tenant_id = p_tenant_id;
  delete from private.demo_plan_changes where tenant_id = p_tenant_id;

  if p_tenant_id = '10000000-0000-0000-0000-000000000001' then
    -- children before parents; areas last (dining_tables and map_elements cascade from it, but be explicit)
    delete from public.map_elements where tenant_id = p_tenant_id;
    delete from public.dining_tables where tenant_id = p_tenant_id;
    delete from public.areas where tenant_id = p_tenant_id;
    delete from public.menu_items where tenant_id = p_tenant_id;
    delete from public.menu_categories where tenant_id = p_tenant_id;
    delete from public.opening_hours where tenant_id = p_tenant_id;
  end if;

  update public.tenants
  set plan_code = 'full', currency = 'RON', currency_symbol = 'lei', symbol_position = 'suffix',
      symbol_space = true, decimal_separator = ',', thousands_separator = '.'
  where id = p_tenant_id;
  if p_tenant_id = '10000000-0000-0000-0000-000000000001' then
    perform private.seed_demo_tenant();  -- re-inserts the rows deleted above and the profile (name, public fields)
    -- Spec 006 AC 37: the rest of the profile (country), the star and the archived dish
    perform private.seed_demo_manage_state(p_tenant_id);
  end if;
  update public.menu_items set currency = 'RON' where tenant_id = p_tenant_id and currency <> 'RON';
  if p_tenant_id <> '10000000-0000-0000-0000-000000000001' then
    -- the demo restaurant keeps its seeded availability (two items are unavailable on purpose)
    update public.menu_items set available = true where tenant_id = p_tenant_id and not available;
  end if;

  -- Members (spec 006 AC 37): role, display name and active back to the seeded values (supabase/seed.sql
  -- and seed-fixtures.sql, keyed by the fixed demo user ids). A deleted membership of the demo restaurant is
  -- re-inserted by seed_demo_tenant above. Same guard as the passwords: a user who also belongs to a real tenant
  -- is left alone.
  update public.tenant_members m
  set display_name = d.display_name, role = d.role::public.tenant_role, active = true
  from (values
    ('11111111-0000-0000-0000-000000000001'::uuid, 'Andrei Popa', 'manager'),
    ('11111111-0000-0000-0000-000000000002'::uuid, 'Ioana Marin', 'waiter'),
    ('11111111-0000-0000-0000-000000000003'::uuid, 'Elena Dumitrescu', 'manager'),
    ('11111111-0000-0000-0000-000000000004'::uuid, 'Mihai Stan', 'waiter'),
    ('11111111-0000-0000-0000-000000000005'::uuid, 'Corina Radu', 'host'),
    ('11111111-0000-0000-0000-000000000006'::uuid, 'Vlad Constantin', 'kitchen'),
    ('11111111-0000-0000-0000-000000000007'::uuid, 'Radu Ionescu', 'kitchen'),
    ('11111111-0000-0000-0000-000000000008'::uuid, 'Daria Neagu', 'host'),
    ('11111111-0000-0000-0000-000000000009'::uuid, 'Sorin Matei', 'host')
  ) as d(user_id, display_name, role)
  where m.tenant_id = p_tenant_id and m.user_id = d.user_id
    and (m.display_name <> d.display_name or m.role::text <> d.role or not m.active)
    and not exists (
      select 1 from public.tenant_members m2
      join public.tenants t2 on t2.id = m2.tenant_id
      where m2.user_id = m.user_id and not t2.is_demo);

  perform private.demo_last_seen(p_tenant_id);  -- "Last active" back to the seeded, staggered values

  -- Demo accounts' passwords: the demo seed password (see supabase/seed.sql), for the fixed seeded demo
  -- accounts only. Never add a real person to a demo tenant; the real-tenant guard below is a second safeguard.
  -- The stored hash (private.demo_password_hashes) is copied, never re-hashed. The transaction-local flag lets
  -- private.guard_demo_password allow this one update; it is switched off again right after.
  perform set_config('app.demo_reset', 'on', true);
  update auth.users u
  set encrypted_password = h.hash
  from private.demo_password_hashes h
  where h.user_id = u.id and u.encrypted_password is distinct from h.hash
    and u.id in (select m.user_id from public.tenant_members m where m.tenant_id = p_tenant_id)
    -- only the fixed seeded demo accounts (supabase/seed.sql): never a member added later
    -- (seeding a new demo user: its id must match this pattern, or its password is not restored)
    and u.id::text ~ '^11111111-0000-0000-0000-0000000000[0-9a-f]{2}$'
    -- never touch a user who also belongs to a real tenant (their password is not a demo password)
    and not exists (
      select 1 from public.tenant_members m2
      join public.tenants t2 on t2.id = m2.tenant_id
      where m2.user_id = u.id and not t2.is_demo);
  perform set_config('app.demo_reset', 'off', true);

  -- The sample floor (spec AC 6): last, because it needs the restored counter, plan and menu.
  perform private.seed_demo_orders(p_tenant_id);
  -- Spec 004 AC 16: settings, bookings, events and held messages.
  perform private.seed_demo_reservations(p_tenant_id);
  -- Spec 005 AC 13: settings and a realistic queue.
  perform private.seed_demo_queue(p_tenant_id);
end $$;
revoke all on function private.reset_demo_tenant(uuid) from public, anon, authenticated;
grant execute on function private.reset_demo_tenant(uuid) to service_role;
