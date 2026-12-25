-- Spec 005 (queue), task Q1, part 3 of 3: the demo data and the demo reset.
--
--   * private.seed_demo_queue(tenant_id): the queue settings (defaults) and a realistic queue relative to now:
--     five groups, online and at the door, one of them called. Idempotent; refuses a tenant that is not a demo.
--     The seeded entries stay until the end of the current opening-hours row (or 8 hours when the demo is
--     outside its hours), not the 30 minutes of a visitor's entry: the nightly reset refreshes them.
--   * private.reset_demo_tenant: the 20270103000200 version plus the queue deletes (events, secrets, entries,
--     settings; the notifications are already deleted for the whole tenant) and the re-seed at the end.

create function private.seed_demo_queue(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_expires timestamptz;
  v_staff uuid;
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;
  insert into public.queue_settings (tenant_id) values (p_tenant_id) on conflict do nothing;

  -- already seeded, or a demo tenant without a floor (a test fixture): nothing more to add
  if exists (select 1 from public.queue_entries where tenant_id = p_tenant_id
             and id = private.demo_id(p_tenant_id, 'queue:called'))
     or not exists (select 1 from public.dining_tables where tenant_id = p_tenant_id) then
    return;
  end if;
  select m.user_id into v_staff from public.tenant_members m
  where m.tenant_id = p_tenant_id and m.role in ('host', 'waiter') order by m.role, m.user_id limit 1;
  v_expires := greatest(coalesce(private.qu_service_end(p_tenant_id, now()), now() + interval '8 hours'),
                        now() + interval '2 hours');

  -- joined_min: minutes ago; position is the order of arrival. The called group intends table S3.
  insert into public.queue_entries (id, tenant_id, name, party, phone, area_id, source, status, position, table_id,
    joined_at, called_at, expires_at, created_by)
  select private.demo_id(p_tenant_id, 'queue:' || v.key), p_tenant_id, v.name, v.party, v.phone, a.id, v.source,
    v.status, v.pos, t.id, now() - make_interval(mins => v.joined_min),
    case when v.status = 'called' then now() - interval '3 minutes' end, v_expires,
    case when v.source = 'door' then v_staff end
  from (values
    ('called', 'Radu Ilie',    2, '+40721000201', null,     'door',   'called',  1, 'S3', 26),
    ('w2',     'Andreea Pop',  4, '+40721000202', null,     'online', 'waiting', 2, null, 19),
    ('w3',     'Cristian Toma', 3, null,          'Terasă', 'door',   'waiting', 3, null, 13),
    ('w4',     'Bianca Neagu', 2, '+40721000204', null,     'online', 'waiting', 4, null, 8),
    ('w5',     'Matei Rusu',   5, null,           null,     'door',   'waiting', 5, null, 4)
  ) as v(key, name, party, phone, area, source, status, pos, label, joined_min)
  left join public.areas a on a.tenant_id = p_tenant_id and a.name = v.area
  left join public.dining_tables t on t.tenant_id = p_tenant_id and t.label = v.label
  where v.label is null or t.id is not null
  on conflict do nothing;

  insert into public.queue_entry_secrets (entry_id, tenant_id, access_token_hash)
  select q.id, q.tenant_id, extensions.digest(extensions.gen_random_bytes(16), 'sha256')
  from public.queue_entries q where q.tenant_id = p_tenant_id
  on conflict do nothing;

  insert into public.queue_events (tenant_id, entry_id, actor, action, details, at)
  select q.tenant_id, q.id, case when q.source = 'door' then coalesce(q.created_by::text, 'system') else 'guest' end,
         'joined', jsonb_build_object('source', q.source, 'party', q.party), q.joined_at
  from public.queue_entries q where q.tenant_id = p_tenant_id;
  insert into public.queue_events (tenant_id, entry_id, actor, action, details, at)
  select q.tenant_id, q.id, coalesce(v_staff::text, 'system'), 'called', jsonb_build_object('table_id', q.table_id), q.called_at
  from public.queue_entries q where q.tenant_id = p_tenant_id and q.status = 'called';
end $$;
revoke all on function private.seed_demo_queue(uuid) from public, anon, authenticated;
grant execute on function private.seed_demo_queue(uuid) to service_role;

create or replace function private.reset_demo_tenant(p_tenant_id uuid) returns void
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
  end if;
  update public.menu_items set currency = 'RON' where tenant_id = p_tenant_id and currency <> 'RON';
  if p_tenant_id <> '10000000-0000-0000-0000-000000000001' then
    -- the demo restaurant keeps its seeded availability (two items are unavailable on purpose)
    update public.menu_items set available = true where tenant_id = p_tenant_id and not available;
  end if;

  -- Members' display names: back to the names in supabase/seed.sql (keyed by the fixed demo user ids).
  -- Same guard as the passwords: a user who also belongs to a real tenant is left alone.
  update public.tenant_members m
  set display_name = d.display_name
  from (values
    ('11111111-0000-0000-0000-000000000001'::uuid, 'Andrei Popa'),
    ('11111111-0000-0000-0000-000000000002'::uuid, 'Ioana Marin'),
    ('11111111-0000-0000-0000-000000000003'::uuid, 'Elena Dumitrescu'),
    ('11111111-0000-0000-0000-000000000004'::uuid, 'Mihai Stan'),
    ('11111111-0000-0000-0000-000000000005'::uuid, 'Corina Radu'),
    ('11111111-0000-0000-0000-000000000006'::uuid, 'Vlad Constantin'),
    ('11111111-0000-0000-0000-000000000007'::uuid, 'Radu Ionescu'),
    ('11111111-0000-0000-0000-000000000008'::uuid, 'Daria Neagu'),
    ('11111111-0000-0000-0000-000000000009'::uuid, 'Sorin Matei')
  ) as d(user_id, display_name)
  where m.tenant_id = p_tenant_id and m.user_id = d.user_id and m.display_name <> d.display_name
    and not exists (
      select 1 from public.tenant_members m2
      join public.tenants t2 on t2.id = m2.tenant_id
      where m2.user_id = m.user_id and not t2.is_demo);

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
