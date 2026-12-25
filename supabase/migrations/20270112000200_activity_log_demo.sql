-- Spec 006 amendment 1 (part 006f), task F1, migration 3 of 3: the demo's activity log (AC 10).
--
--   A. private.seed_activity_log(tenant) and its demo wrapper private.seed_demo_activity: the log of today's sample floor, built from the seeded orders, lines and payments
--      themselves (their ids, times, staff and amounts), plus a table move. Idempotent (it replaces the tenant's log).
--   B. private.reset_demo_tenant: the 20270107000200 body with the activity log added. The flag app.seeding is now on for
--      the whole reset (it mutes the log's triggers, only for a trusted role), the demo log is deleted first and
--      private.seed_demo_activity runs last.
--
-- The seeding writes the log directly (the triggers are muted), so the rows carry the actor snapshots of the demo staff.

-- ============================================================ A. the demo log
create function private.seed_activity_log(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_kitchen uuid;
  v_manager uuid;
begin
  delete from public.tenant_activity where tenant_id = p_tenant_id;

  select m.user_id into v_kitchen from public.tenant_members m
  where m.tenant_id = p_tenant_id and m.role = 'kitchen' and m.active order by m.user_id limit 1;
  select m.user_id into v_manager from public.tenant_members m
  where m.tenant_id = p_tenant_id and m.role in ('owner', 'manager') and m.active order by m.role, m.user_id limit 1;

  insert into public.tenant_activity (tenant_id, occurred_at, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    order_id, table_id, entity_id, table_label, summary)
  select p_tenant_id, e.at, e.uid, case when e.uid is null then 'system' else 'member' end, m.role::text, m.display_name,
         e.action, e.entity, e.order_id, coalesce(o.table_id, case e.entity when 'table' then e.entity_id end), e.entity_id, d.label,
         e.summary
  from (
    -- orders opened, bills requested
    select o.opened_at as at, o.opened_by as uid, 'order_opened'::text as action, 'order'::text as entity, o.id as order_id,
           o.id as entity_id,
           jsonb_build_object('table', (select t.label from public.dining_tables t where t.tenant_id = o.tenant_id and t.id = o.table_id),
                              'guests', o.guest_count) as summary
    from public.orders o where o.tenant_id = p_tenant_id
    union all
    select o.bill_requested_at, o.opened_by, 'bill_requested', 'order', o.id, o.id, '{}'::jsonb
    from public.orders o where o.tenant_id = p_tenant_id and o.bill_requested_at is not null
    union all
    -- the lines of each order, added half a minute after it opened
    select o.opened_at + interval '30 seconds', o.opened_by, 'lines_added', 'order_line', o.id, null::uuid,
           jsonb_build_object('count', count(*), 'currency', min(l.currency),
             'items', jsonb_agg(jsonb_build_object('name', l.name, 'quantity', l.quantity, 'unit_price_minor', l.unit_price_minor)
                                order by l.name))
    from public.orders o join public.order_lines l on l.tenant_id = o.tenant_id and l.order_id = o.id
    where o.tenant_id = p_tenant_id group by o.id, o.opened_at, o.opened_by
    union all
    -- sent, per order, station and batch
    select min(l.sent_at), o.opened_by, 'lines_sent', 'order_line', o.id, null::uuid,
           jsonb_build_object('station', l.station, 'batch', l.send_batch, 'count', count(*))
    from public.orders o join public.order_lines l on l.tenant_id = o.tenant_id and l.order_id = o.id and l.sent_at is not null
    where o.tenant_id = p_tenant_id group by o.id, o.opened_by, l.station, l.send_batch
    union all
    -- ready, by the kitchen (or the waiter when the demo has no kitchen user)
    select max(l.ready_at), coalesce(v_kitchen, o.opened_by), 'lines_status', 'order_line', o.id, null::uuid,
           jsonb_build_object('station', l.station, 'from', 'preparing', 'to', 'ready', 'count', count(*))
    from public.orders o join public.order_lines l on l.tenant_id = o.tenant_id and l.order_id = o.id and l.ready_at is not null
    where o.tenant_id = p_tenant_id group by o.id, o.opened_by, l.station
    union all
    -- the void
    select l.voided_at, l.voided_by, 'line_voided', 'order_line', o.id, l.id,
           jsonb_build_object('name', l.name, 'quantity', l.quantity, 'amount_minor', l.quantity::bigint * l.unit_price_minor,
                              'currency', l.currency, 'reason', l.void_reason)
    from public.orders o join public.order_lines l on l.tenant_id = o.tenant_id and l.order_id = o.id and l.status = 'voided'
    where o.tenant_id = p_tenant_id
    union all
    -- payments with their tips
    select pm.created_at, pm.created_by, 'payment_recorded', 'payment', pm.order_id, pm.id,
           jsonb_build_object('amount_minor', pm.amount_minor, 'tip_minor', pm.tip_minor,
                              'currency', private.activity_currency(pm.tenant_id, pm.order_id), 'method', pm.method, 'kind', pm.kind)
             || case when pm.kind = 'items'
                     then jsonb_build_object('items', (select coalesce(sum(pl.quantity), 0)::int from public.payment_lines pl
                                                       where pl.tenant_id = pm.tenant_id and pl.payment_id = pm.id))
                     else '{}'::jsonb end
    from public.payments pm where pm.tenant_id = p_tenant_id
    union all
    -- closed orders: closed by whoever took the payment
    select o.closed_at, coalesce((select pm.created_by from public.payments pm
                                  where pm.tenant_id = o.tenant_id and pm.order_id = o.id order by pm.created_at limit 1), o.opened_by),
           'order_closed', 'order', o.id, o.id,
           jsonb_build_object('total_minor', private.order_total_minor(o.id), 'paid_minor', private.order_paid_minor(o.id),
             'tips_minor', (select coalesce(sum(pm.tip_minor), 0) from public.payments pm
                            where pm.tenant_id = o.tenant_id and pm.order_id = o.id and pm.voided_at is null),
             'currency', private.activity_currency(o.tenant_id, o.id))
    from public.orders o where o.tenant_id = p_tenant_id and o.status = 'closed'
    union all
    -- a table moved by the manager
    select now() - interval '100 minutes', v_manager, 'table_moved', 'table', null::uuid, d.id,
           jsonb_build_object('x', jsonb_build_object('from', d.pos_x + 1, 'to', d.pos_x))
    from public.dining_tables d where d.tenant_id = p_tenant_id and d.label = 'T1' and d.archived_at is null
  ) e(at, uid, action, entity, order_id, entity_id, summary)
  left join public.orders o on o.tenant_id = p_tenant_id and o.id = e.order_id
  left join public.dining_tables d on d.tenant_id = p_tenant_id and d.id = case e.entity when 'table' then e.entity_id else o.table_id end
  left join public.tenant_members m on m.tenant_id = p_tenant_id and m.user_id = e.uid
  where e.at is not null and e.at <= now();
end $$;
revoke all on function private.seed_activity_log(uuid) from public, anon, authenticated, service_role;

-- The demo tenant's log (reset and seed). Refuses a tenant that is not the demo (PL004).
create function private.seed_demo_activity(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;
  perform private.seed_activity_log(p_tenant_id);
end $$;
revoke all on function private.seed_demo_activity(uuid) from public, anon, authenticated, service_role;

-- ============================================================ B. demo reset
create or replace function private.reset_demo_tenant(p_tenant_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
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
  perform set_config('app.seeding', 'off', true);
end $$;
revoke all on function private.reset_demo_tenant(uuid) from public, anon, authenticated;
grant execute on function private.reset_demo_tenant(uuid) to service_role;
