-- Spec 006 (manage), part 006c, task C1 (demo): the demo restaurant keeps an archived table.
--
-- private.seed_demo_manage_state (latest: 20270109000000, with the 13b section) gains one archived table, S7.
-- supabase/seed.sql calls it after seed_demo_tenant and private.reset_demo_tenant calls it right after re-seeding
-- (unchanged), so the nightly reset restores the floor (areas, tables, map elements) AND the archived table (AC 37):
-- the reset deletes every table of the demo (orders, bookings and queue entries are gone first, so nothing
-- references them) and seeds them again.

create or replace function private.seed_demo_manage_state(p_tenant_id uuid) returns void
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
  -- the section on the public page (spec 006 AC 12)
  insert into public.public_page_menu (tenant_id, shown, title, item_ids, updated_by)
  values (p_tenant_id, true, 'Our recommendations', array[
      'e0000000-0000-0000-0001-000000000001',   -- Ciorbă de burtă
      'e0000000-0000-0000-0001-000000000007',   -- Sarmale cu mămăligă
      'e0000000-0000-0000-0001-000000000008',   -- Mici cu muștar
      'e0000000-0000-0000-0001-000000000017'    -- Papanași
    ]::uuid[], null)
  on conflict (tenant_id) do update
    set shown = excluded.shown, title = excluded.title, item_ids = excluded.item_ids, updated_by = null, updated_at = now();

  -- Spec 006 AC 37: a retired table, archived (a fixed time: a reset restores the same row). It is on no map, in no
  -- picker and in no availability, and its label S7 is free for a new table.
  insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y, archived_at)
  values ('d0000000-0000-0000-0001-000000000030', p_tenant_id, 'a0000000-0000-0000-0001-000000000001', 'S7', 4, 'square',
          2, 2, 11, 6, timestamptz '2026-11-25 09:00+00')
  on conflict (id) do update set archived_at = excluded.archived_at
  where public.dining_tables.tenant_id = p_tenant_id;
end $$;
revoke all on function private.seed_demo_manage_state(uuid) from public, anon, authenticated;
grant execute on function private.seed_demo_manage_state(uuid) to service_role;
