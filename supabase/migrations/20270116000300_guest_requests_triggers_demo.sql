-- Spec 008 (guest requests, part 008a), migration 4 of 4: the order and member triggers, the nightly prune, the demo.
--
--   A. AC 13a: an AFTER UPDATE OF status trigger on orders closes the table's live requests as done (resolved_by null)
--      when the order leaves `open`. It covers pos_close_order, pos_cancel_order, the 007d offline replays and any
--      other writer, so no action has to remember it.
--   B. AC 13: pos_set_bill_requested(false) also closes the table's open bill request (resolved_by: the waiter). The
--      body is the one of 20261224000000 plus that call.
--   C. AC 19: when a member is switched off, removed or no longer an owner, manager or waiter, the requests they took or
--      were handed go back to open. A trigger on tenant_members, so every path of spec 006 is covered (deactivate, role
--      change, remove) and the 009 deactivation too.
--   D. AC 30: private.prune_expired_data persists the stale requests first, then deletes the ones resolved, cancelled or
--      expired more than 30 days ago, and reports `guest_requests` in its counts.
--   E. AC 31: private.seed_demo_guest_requests (two open requests and three resolved today), the demo reset from its
--      latest body (20270113000000) with the codes and the requests, and the demo code reader for the "Try it as a guest"
--      link of the demo login page: private.demo_guest_table_code, behind the service-role door public.demo_guest_table.

-- ============================================================ A. the order ends
create function private.gr_order_ended() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.gr_close_table(new.tenant_id, new.table_id, null, null);
  return null;
end $$;
revoke all on function private.gr_order_ended() from public, anon, authenticated;
create trigger gr_order_ended after update of status on public.orders
  for each row when (old.status = 'open' and new.status <> 'open')
  execute function private.gr_order_ended();

-- ============================================================ B. pos_set_bill_requested
create or replace function public.pos_set_bill_requested(p_tenant_id uuid, p_order_id uuid, p_requested boolean, p_expected_version int)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  if p_requested is null then perform private.pos_raise('invalid_input', 'requested'); end if;
  v_order := private.pos_lock_open_order(p_tenant_id, p_order_id);
  if p_expected_version is distinct from v_order.version then perform private.pos_raise('stale_version'); end if;
  update public.orders
  set bill_requested_at = case when p_requested then coalesce(bill_requested_at, now()) else null end,
      version = version + 1
  where id = v_order.id returning * into v_order;
  -- Spec 008 AC 13: clearing Bill closes the guest's bill request, as done by the waiter
  if not p_requested then
    perform private.gr_close_table(p_tenant_id, v_order.table_id, array['bill'], (select auth.uid()));
  end if;
  return v_order;
end $$;

-- ============================================================ C. a member leaves the floor
create function private.gr_member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_leaves boolean;
begin
  if tg_op = 'DELETE' then
    v_leaves := true;
  else
    v_leaves := not new.active or new.role not in ('owner', 'manager', 'waiter');
  end if;
  if v_leaves then
    update public.guest_requests r
    set status = 'open', taken_by = null, taken_at = null, assigned_to = null, version = r.version + 1
    where r.tenant_id = old.tenant_id and r.status in ('open', 'taken')
      and (r.taken_by = old.user_id or r.assigned_to = old.user_id);
  end if;
  return null;
end $$;
revoke all on function private.gr_member_left() from public, anon, authenticated;
create trigger gr_member_left after update of role, active or delete on public.tenant_members
  for each row execute function private.gr_member_left();

-- ============================================================ D. the nightly prune
-- 20270114000100 with the requests added. The stale ones are persisted first, so a request that expired 31 days ago
-- is deleted the same night (its resolved_at is the moment it logically ended).
create or replace function private.prune_expired_data() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_started timestamptz := clock_timestamp();
  v_now timestamptz := now();
  v_rl int;
  v_ms int;
  v_dp int;
  v_pc int;
  v_gr int;
  v_counts jsonb;
begin
  delete from private.rate_limits where window_end < v_now - interval '24 hours';
  get diagnostics v_rl = row_count;
  delete from private.manage_sessions
  where last_seen_at < v_now - interval '24 hours' or revoked_at < v_now - interval '24 hours';
  get diagnostics v_ms = row_count;
  delete from private.demo_plan_changes where changed_at < v_now - interval '1 day';
  get diagnostics v_dp = row_count;
  delete from private.password_checks where at < v_now - interval '30 days';
  get diagnostics v_pc = row_count;
  perform private.gr_persist_stale(null, null);
  delete from public.guest_requests where resolved_at < v_now - interval '30 days';
  get diagnostics v_gr = row_count;

  v_counts := jsonb_build_object('rate_limits', v_rl, 'manage_sessions', v_ms, 'demo_plan_changes', v_dp,
                                 'password_checks', v_pc, 'guest_requests', v_gr);
  insert into private.maintenance_runs (job, started_at, finished_at, counts)
  values ('prune_expired_data', v_started, clock_timestamp(), v_counts);
  return v_counts;
end $$;

-- ============================================================ E. the demo
-- Two open requests (a call, a bill request on a seated table) and three resolved today. Times of the resolved ones lie
-- between the start of today (the restaurant's zone) or three hours ago, whichever is later, and now, so a reset just after
-- midnight still shows them under "Resolved today". The seated table with no request (the one a visitor tries) is the
-- table of the 'seated' sample order. Idempotent; refuses a tenant that is not the demo.
create function private.seed_demo_guest_requests(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_waiter uuid;
  v_tz text;
  v_from timestamptz;
  v_span interval;
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;
  if exists (select 1 from public.guest_requests where tenant_id = p_tenant_id and id = private.demo_id(p_tenant_id, 'request:call-open')) then
    return;
  end if;
  select user_id into v_waiter from public.tenant_members
  where tenant_id = p_tenant_id and role = 'waiter' order by user_id limit 1;
  if v_waiter is null then return; end if;
  select timezone into v_tz from public.tenants where id = p_tenant_id;
  v_from := greatest(now() - interval '3 hours', date_trunc('day', now() at time zone v_tz) at time zone v_tz);
  v_span := now() - v_from;

  -- open: a call on S1 (no order needed), a card bill request on T2 whose order already shows Bill (so the request did
  -- not set the flag)
  insert into public.guest_requests (id, tenant_id, table_id, order_id, kind, payment, separate, set_bill_flag, status, created_at)
  select private.demo_id(p_tenant_id, 'request:' || v.key), p_tenant_id, t.id,
         case when v.kind = 'bill' then private.demo_id(p_tenant_id, 'order:bill') end,
         v.kind, case when v.kind = 'bill' then 'card' end, case when v.kind = 'bill' then true end, false, 'open',
         now() - make_interval(mins => v.mins_ago)
  from (values ('call-open', 'call', 'S1', 6), ('bill-open', 'bill', 'T2', 4)) as v(key, kind, label, mins_ago)
  join public.dining_tables t on t.tenant_id = p_tenant_id and t.label = v.label
  where v.kind <> 'bill' or exists (select 1 from public.orders o where o.tenant_id = p_tenant_id and o.id = private.demo_id(p_tenant_id, 'order:bill'))
  on conflict do nothing;

  -- resolved today: a call, an extras request and a bill request that closed with its order (closed by the system)
  insert into public.guest_requests (id, tenant_id, table_id, order_id, kind, extras, payment, separate, set_bill_flag, status,
                                     taken_by, resolved_by, created_at, taken_at, resolved_at)
  select private.demo_id(p_tenant_id, 'request:' || v.key), p_tenant_id, t.id,
         case when v.kind = 'bill' then private.demo_id(p_tenant_id, 'order:closed-2') end,
         v.kind, v.extras, case when v.kind = 'bill' then 'cash' end, case when v.kind = 'bill' then false end,
         v.kind = 'bill', 'done', v_waiter, case when v.by_system then null else v_waiter end,
         v_from + v_span * v.f_created, v_from + v_span * v.f_taken, v_from + v_span * v.f_resolved
  from (values
    ('call-done', 'call', 'S1', '{}'::text[], 0.10, 0.12, 0.14, false),
    ('extras-done', 'extras', 'T1', array['water', 'napkins'], 0.30, 0.31, 0.34, false),
    ('bill-done', 'bill', 'S3', '{}'::text[], 0.50, 0.52, 0.60, true)
  ) as v(key, kind, label, extras, f_created, f_taken, f_resolved, by_system)
  join public.dining_tables t on t.tenant_id = p_tenant_id and t.label = v.label
  where v.kind <> 'bill' or exists (select 1 from public.orders o where o.tenant_id = p_tenant_id and o.id = private.demo_id(p_tenant_id, 'order:closed-2'))
  on conflict do nothing;
end $$;
revoke all on function private.seed_demo_guest_requests(uuid) from public, anon, authenticated;
grant execute on function private.seed_demo_guest_requests(uuid) to service_role;

-- The reset, from its latest body (20270113000000), with the requests and the codes (AC 31).
create or replace function private.reset_demo_tenant(p_tenant_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

  -- Spec 006 amendment 1 (AC 4, 10): the flag mutes the activity log's triggers for this whole reset (it is only honoured
  -- for a trusted role, never anon or authenticated), so the deletes and the seeding below write no log rows. The old
  -- log goes first; the demo log is inserted at the end, after the seeded orders and tables, and the flag goes off.
  perform set_config('app.seeding', 'on', true);
  delete from public.tenant_activity where tenant_id = p_tenant_id;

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

  -- Spec 008 AC 31: the guest requests go first (their order_id is set to null by the order deletes below anyway).
  -- The table codes go with the tables (cascade) or are regenerated below.
  delete from public.guest_requests where tenant_id = p_tenant_id;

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

  if p_tenant_id <> '10000000-0000-0000-0000-000000000001' then
    -- Spec 008 AC 31: this demo tenant keeps its tables, so its codes are regenerated explicitly: a printed demo code
    -- stops working the next night. (The restaurant above is deleted and re-inserted, and its codes come with the tables.)
    update public.table_codes set token = private.gr_new_token(), replaced_at = null where tenant_id = p_tenant_id;
  end if;

  update public.tenants
  set plan_code = 'full', complimentary = true, billing_period = null, next_billing_on = null, billing_anchor_day = null,
      currency = 'RON', currency_symbol = 'lei', symbol_position = 'suffix',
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
  -- The stored hash (private.demo_password_hashes) is copied, never re-hashed. The transaction-local flag (on for the whole reset, see the top)
  -- lets private.guard_demo_password allow this one update.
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
  -- Spec 006 amendment 1 AC 10: a believable log of today, with the ids of the orders and tables seeded above.
  perform private.seed_demo_activity(p_tenant_id);
  -- Spec 008 AC 31: a code for every table of the sample floor (the trigger made them; this is the safety net) and the
  -- guest requests.
  insert into public.table_codes (table_id, tenant_id)
  select t.id, t.tenant_id from public.dining_tables t where t.tenant_id = p_tenant_id on conflict do nothing;
  perform private.seed_demo_guest_requests(p_tenant_id);
  perform set_config('app.seeding', 'off', true);
end $$;

-- The table code of the demo's guest table, for "Try it as a guest at the table" on the demo login page (AC 31). It answers
-- only for a restaurant flagged is_demo (there is no demo environment flag: the demo is the tenant), and only for the table
-- of the 'seated' sample order. Anything else is no row. Read by a server-only module with the service role.
create function private.demo_guest_table_code(p_slug text) returns table (table_label text, token text)
language sql stable security definer set search_path = '' as $$
  select d.label, c.token
  from public.tenants t
  join public.orders o on o.tenant_id = t.id and o.id = private.demo_id(t.id, 'order:seated') and o.status = 'open'
  join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id and d.archived_at is null
  join public.table_codes c on c.tenant_id = d.tenant_id and c.table_id = d.id
  where t.slug = p_slug and t.is_demo;
$$;
revoke all on function private.demo_guest_table_code(text) from public, anon, authenticated;

-- PostgREST exposes only public: the service-role door, like public.demo_create_or_reset.
create function public.demo_guest_table(p_slug text) returns table (table_label text, token text)
language sql stable security definer set search_path = '' as $$
  select c.table_label, c.token from private.demo_guest_table_code(p_slug) c;
$$;
revoke all on function public.demo_guest_table(text) from public, anon, authenticated, service_role;
grant execute on function public.demo_guest_table(text) to service_role;
