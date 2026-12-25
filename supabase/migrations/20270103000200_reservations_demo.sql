-- Spec 004 (reservations), task E1, part 3 of 3: the demo data and the demo reset.
--
--   * private.seed_demo_reservations(tenant_id): the reservation settings (defaults) and a realistic set of
--     bookings relative to now in the tenant's time zone: a seated one (on the table of the sample floor's
--     seated order), a no-show candidate, bookings later today and on the next days, a requested party of 8, a
--     cancelled one, and held outbox rows (a demo never sends). Idempotent; refuses a tenant that is not a demo.
--   * private.reset_demo_tenant: the 20261231000000 version plus the deletes (notifications, events,
--     reservations, settings; they go first because they reference the tables) and the re-seed at the end
--     (spec 013 AC 6 rule for later phases).

create function private.seed_demo_reservations(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tz text;
  v_q timestamptz := to_timestamp(ceil(extract(epoch from now()) / 900) * 900);  -- next quarter hour
  v_staff uuid;
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;
  select t.timezone into v_tz from public.tenants t where t.id = p_tenant_id;

  insert into public.reservation_settings (tenant_id) values (p_tenant_id) on conflict do nothing;

  -- already seeded, or a demo tenant without a floor (a test fixture): nothing more to add
  if exists (select 1 from public.reservations where tenant_id = p_tenant_id
             and id = private.demo_id(p_tenant_id, 'res:seated'))
     or not exists (select 1 from public.dining_tables where tenant_id = p_tenant_id) then
    return;
  end if;
  select m.user_id into v_staff from public.tenant_members m
  where m.tenant_id = p_tenant_id and m.role in ('host', 'waiter') order by m.role, m.user_id limit 1;

  -- abs_min: minutes from the next quarter hour (today); day_off + local_time: a later day. All 120 minutes.
  insert into public.reservations (id, tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel,
    note, status, table_id, source, manage_token_hash, created_by)
  select private.demo_id(p_tenant_id, 'res:' || v.key), p_tenant_id, s.starts_at, s.starts_at + interval '120 minutes',
    v.party, v.name, v.phone, v.email, v.channel, v.note, v.status, t.id, v.source,
    extensions.digest(extensions.gen_random_bytes(16), 'sha256'),
    case when v.source = 'staff' then v_staff end
  from (values
    ('seated',    -15,  null::int, null::time, 'S2',  2, 'Irina Voicu',      '+40721000101', 'irina.voicu@example.com',  'email', null,                      'seated',    'online'),
    ('noshow',    -45,  null,      null,       'T1',  2, 'Paul Mocanu',      '+40721000102', 'paul.mocanu@example.com',  'email', null,                      'booked',    'online'),
    ('soon',       60,  null,      null,       'S3',  4, 'Ana Barbu',        '+40721000103', 'ana.barbu@example.com',    'email', 'Window table if possible', 'booked',    'online'),
    ('later',     120,  null,      null,       'T3',  3, 'Cosmin Lazar',     '+40721000104', null,                       'phone', null,                      'booked',    'staff'),
    ('large',     180,  null,      null,       'S5',  6, 'Maria Enache',     '+40721000105', 'maria.enache@example.com', 'email', 'Two high chairs',         'booked',    'online'),
    ('tom-lunch', null, 1,         '13:00',    'T1',  2, 'Teodora Pavel',    '+40721000106', 'teodora.pavel@example.com','email', null,                      'booked',    'online'),
    ('tom-group', null, 1,         '19:00',    null,  8, 'Dan Munteanu',     '+40721000107', 'dan.munteanu@example.com', 'email', 'Birthday, a cake please', 'requested', 'online'),
    ('tom-two',   null, 1,         '19:30',    'T2',  4, 'Alina Stoica',     '+40721000108', 'alina.stoica@example.com', 'email', null,                      'booked',    'online'),
    ('tom-off',   null, 1,         '20:00',    'S4',  2, 'Victor Radu',      '+40721000109', 'victor.radu@example.com',  'email', null,                      'cancelled', 'online'),
    ('d2-dinner', null, 2,         '20:00',    'S5',  5, 'Sorina Dobre',     '+40721000110', null,                       'phone', 'Allergy: nuts',           'booked',    'staff'),
    ('d3-early',  null, 3,         '18:30',    'T1',  2, 'Radu Tudor',       '+40721000111', 'radu.tudor@example.com',   'email', null,                      'booked',    'online')
  ) as v(key, abs_min, day_off, local_time, label, party, name, phone, email, channel, note, status, source)
  cross join lateral (select case when v.day_off is null then v_q + make_interval(mins => v.abs_min)
      else private.res_local_to_utc(((now() at time zone v_tz)::date + v.day_off) + v.local_time, v_tz) end as starts_at) s
  left join public.dining_tables t on t.tenant_id = p_tenant_id and t.label = v.label
  where s.starts_at is not null and (v.label is null or t.id is not null)
  on conflict do nothing;

  insert into public.reservation_events (tenant_id, reservation_id, actor, action, details, at)
  select r.tenant_id, r.id, case when r.source = 'staff' then coalesce(r.created_by::text, 'guest') else 'guest' end,
         'created', jsonb_build_object('source', r.source, 'status', r.status, 'party', r.party), now() - interval '1 day'
  from public.reservations r where r.tenant_id = p_tenant_id;
  insert into public.reservation_events (tenant_id, reservation_id, actor, action, details)
  select r.tenant_id, r.id, coalesce(v_staff::text, 'guest'), 'arrived', '{"order_opened":true}'
  from public.reservations r where r.tenant_id = p_tenant_id and r.id = private.demo_id(p_tenant_id, 'res:seated')
    and v_staff is not null;

  -- Held outbox rows: a demo tenant never sends (spec AC 13).
  insert into public.notifications (id, tenant_id, reservation_id, channel, recipient, template, params, status)
  select private.demo_id(p_tenant_id, 'msg:' || v.key), r.tenant_id, r.id, r.notify_channel, r.email, v.template,
         v.params::jsonb, 'held'
  from (values
    ('tom-lunch', 'reservation_confirmed', '{}'),
    ('tom-group', 'reservation_requested', '{}'),
    ('tom-two',   'reservation_confirmed', '{}'),
    ('tom-off',   'reservation_cancelled', '{"reason": "The kitchen is closed for a private event"}')
  ) as v(key, template, params)
  join public.reservations r on r.tenant_id = p_tenant_id and r.id = private.demo_id(p_tenant_id, 'res:' || v.key)
  where r.email is not null
  on conflict do nothing;
end $$;
revoke all on function private.seed_demo_reservations(uuid) from public, anon, authenticated;
grant execute on function private.seed_demo_reservations(uuid) to service_role;

create or replace function private.reset_demo_tenant(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

  -- Reservations first: they reference dining_tables (restrict), and the notifications reference them.
  delete from public.notifications where tenant_id = p_tenant_id;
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
end $$;
revoke all on function private.reset_demo_tenant(uuid) from public, anon, authenticated;
grant execute on function private.reset_demo_tenant(uuid) to service_role;
