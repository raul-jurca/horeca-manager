-- Spec 006 (manage), part 006d, task D1: the stats of the dashboard (AC 30-35).
--
--   A. private.service_day_local(tenant, local time): the service day of a wall-clock time. The time is bucketed into
--      the single opening-hours ROW it falls in (the row's own day, also after midnight); outside every row it is the
--      calendar day (spec AC 30, plan U15: the row, not the merged open period). A row with closes_at <= opens_at ends
--      the next day. Past days use the CURRENT hours (the known limit of AC 33).
--   B. private.stats_orders / private.stats_items: one row per closed, paid order (at least one non-voided payment)
--      and the sold items of those orders, for a range of service days. The currency is the one stored on the order
--      lines; money is never added across currencies.
--   C. public.stats_day(tenant, day) (feature stats_basic) and public.stats_range(tenant, from, to) (feature
--      stats_full, at most 31 days): owner and manager, through private.manage_require (so the manage session applies,
--      ADR 0016). Aggregates only: no names of staff or guests, no order or payment ids.
--   D. The payments index (tenant_id, created_at). The orders (tenant_id, closed_at) index already exists, as the
--      partial index orders_tenant_closed_idx (where status = 'closed'), which every stats query matches.
--   E. Demo: private.seed_demo_orders also seeds closed, paid orders (with tips) earlier in today's service day.
--
-- Money: payments.amount_minor is the bill part paid and tip_minor the tip on top of it (the bill is closed when the
-- amounts equal the total), so revenue = sum(amount_minor) and tips = sum(tip_minor) of non-voided payments.
-- A closed order belongs to the day and the hour of its closed_at.
--
-- ERRORS: 42501 forbidden (role, tenant), PL001 feature_not_in_plan (detail: the feature), MG017 reauth_required,
-- 22023 invalid_input (null date, from after to, a range over 31 days).

-- ============================================================ A. service day
create function private.service_day_local(p_tenant_id uuid, p_local timestamp) returns date
language sql stable set search_path = '' as $$
  select coalesce(
    (select max(d.d)
     from (values (p_local::date), (p_local::date - 1)) d(d)
     join public.opening_hours h
       on h.tenant_id = p_tenant_id and h.weekday = extract(isodow from d.d)::int - 1
     where d.d + h.opens_at <= p_local
       and p_local < case when h.closes_at <= h.opens_at then (d.d + 1) + h.closes_at else d.d + h.closes_at end),
    p_local::date);
$$;
revoke all on function private.service_day_local(uuid, timestamp) from public, anon, authenticated;

-- ============================================================ B. the rows
create function private.stats_orders(p_tenant_id uuid, p_from date, p_to date)
returns table (day date, hr int, currency text, guests int, revenue bigint, tips bigint)
language sql stable set search_path = '' as $$
  select s.day, extract(hour from loc.l)::int, coalesce(c.cur, t.currency), o.guest_count, p.rev, p.tip
  from public.tenants t
  join public.orders o on o.tenant_id = t.id and o.status = 'closed'
  cross join lateral (select o.closed_at at time zone t.timezone as l) loc
  cross join lateral (select private.service_day_local(o.tenant_id, loc.l) as day) s
  join lateral (
    select sum(pm.amount_minor)::bigint as rev, sum(pm.tip_minor)::bigint as tip
    from public.payments pm
    where pm.tenant_id = o.tenant_id and pm.order_id = o.id and pm.voided_at is null
    having count(*) > 0) p on true
  left join lateral (
    select min(l.currency) as cur from public.order_lines l where l.tenant_id = o.tenant_id and l.order_id = o.id) c on true
  where t.id = p_tenant_id
    -- a service day lies within [day 00:00, day + 2 days 00:00) local time (a row closes before 24:00 of the next day)
    and o.closed_at >= (p_from::timestamp at time zone t.timezone)
    and o.closed_at <  ((p_to + 2)::timestamp at time zone t.timezone)
    and s.day between p_from and p_to;
$$;
revoke all on function private.stats_orders(uuid, date, date) from public, anon, authenticated;

create function private.stats_items(p_tenant_id uuid, p_from date, p_to date)
returns table (day date, currency text, name text, quantity bigint)
language sql stable set search_path = '' as $$
  select s.day, coalesce(c.cur, t.currency), l.name, sum(l.quantity)::bigint
  from public.tenants t
  join public.orders o on o.tenant_id = t.id and o.status = 'closed'
  cross join lateral (select private.service_day_local(o.tenant_id, o.closed_at at time zone t.timezone) as day) s
  left join lateral (
    select min(x.currency) as cur from public.order_lines x where x.tenant_id = o.tenant_id and x.order_id = o.id) c on true
  join public.order_lines l on l.tenant_id = o.tenant_id and l.order_id = o.id
    and l.status in ('sent', 'preparing', 'ready', 'served')
  where t.id = p_tenant_id
    and o.closed_at >= (p_from::timestamp at time zone t.timezone)
    and o.closed_at <  ((p_to + 2)::timestamp at time zone t.timezone)
    and s.day between p_from and p_to
    and exists (select 1 from public.payments pm
                where pm.tenant_id = o.tenant_id and pm.order_id = o.id and pm.voided_at is null)
  group by s.day, coalesce(c.cur, t.currency), l.name;
$$;
revoke all on function private.stats_items(uuid, date, date) from public, anon, authenticated;

-- ============================================================ C. the definers
-- Today's (or any day's) numbers, one block per currency. Shape:
-- { day, computed_at, timezone, tables_occupied, tables_total,
--   currencies: [ { currency, revenue_minor, tips_minor, bills, covers, avg_bill_minor, avg_per_cover_minor,
--                   hours: [ { hour, revenue_minor, tips_minor, bills } ], top_items: [ { name, quantity } ] } ] }
-- tables_* describe the floor now, whatever the day.
create function public.stats_day(p_tenant_id uuid, p_day date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tz text;
  v_cur jsonb;
  v_total int;
  v_busy int;
begin
  perform private.manage_require(p_tenant_id, 'stats_basic');
  if p_day is null or p_day not between date '2000-01-01' and date '2999-12-31' then perform private.manage_raise('invalid_input', 'day'); end if;
  select t.timezone into v_tz from public.tenants t where t.id = p_tenant_id;

  with o as (select * from private.stats_orders(p_tenant_id, p_day, p_day)),
  cur as (
    select currency, sum(revenue)::bigint as rev, sum(tips)::bigint as tips, count(*)::int as bills, sum(guests)::int as covers
    from o group by currency),
  hrs as (
    select currency, jsonb_agg(jsonb_build_object('hour', hr, 'revenue_minor', rev, 'tips_minor', tips, 'bills', n) order by hr) as a
    from (select currency, hr, sum(revenue)::bigint as rev, sum(tips)::bigint as tips, count(*)::int as n from o group by currency, hr) x
    group by currency),
  top as (
    select currency, jsonb_agg(jsonb_build_object('name', name, 'quantity', qty) order by qty desc, name) as a
    from (select r.*, row_number() over (partition by r.currency order by r.qty desc, r.name) as rn
          from (select i.currency, i.name, sum(i.quantity)::bigint as qty
                from private.stats_items(p_tenant_id, p_day, p_day) i group by i.currency, i.name) r) q
    where rn <= 5 group by currency)
  select coalesce(jsonb_agg(jsonb_build_object(
      'currency', cur.currency, 'revenue_minor', cur.rev, 'tips_minor', cur.tips, 'bills', cur.bills, 'covers', cur.covers,
      'avg_bill_minor', round(cur.rev::numeric / cur.bills)::bigint,
      'avg_per_cover_minor', round(cur.rev::numeric / cur.covers)::bigint,
      'hours', coalesce(hrs.a, '[]'::jsonb), 'top_items', coalesce(top.a, '[]'::jsonb)) order by cur.currency), '[]'::jsonb)
  into v_cur
  from cur left join hrs using (currency) left join top using (currency);

  select count(*)::int into v_total from public.dining_tables d where d.tenant_id = p_tenant_id and d.archived_at is null;
  select count(distinct o.table_id)::int into v_busy
  from public.orders o join public.dining_tables d on d.tenant_id = o.tenant_id and d.id = o.table_id and d.archived_at is null
  where o.tenant_id = p_tenant_id and o.status = 'open';

  return jsonb_build_object('day', p_day, 'computed_at', now(), 'timezone', v_tz,
    'tables_occupied', v_busy, 'tables_total', v_total, 'currencies', v_cur);
end $$;
revoke all on function public.stats_day(uuid, date) from public, anon;
grant execute on function public.stats_day(uuid, date) to authenticated;

-- The last 7 or 30 service days (any range of up to 31 days), one block per currency, with the totals. Shape:
-- { from, to, computed_at, timezone,
--   currencies: [ { currency,
--                   totals: { revenue_minor, tips_minor, bills, covers, avg_bill_minor, avg_per_cover_minor },
--                   days: [ { day, revenue_minor, tips_minor, bills, covers, avg_bill_minor, avg_per_cover_minor } ],
--                   top_items: [ { name, quantity } ] } ] }
-- days lists only the days that have a closed bill in that currency (the client fills the empty ones).
create function public.stats_range(p_tenant_id uuid, p_from date, p_to date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tz text;
  v_cur jsonb;
begin
  perform private.manage_require(p_tenant_id, 'stats_full');
  if p_from is null or p_to is null then perform private.manage_raise('invalid_input', 'range'); end if;
  if p_from > p_to or p_to - p_from > 30 or p_from < date '2000-01-01' or p_to > date '2999-12-31' then
    perform private.manage_raise('invalid_input', 'range');
  end if;
  select t.timezone into v_tz from public.tenants t where t.id = p_tenant_id;

  with o as (select * from private.stats_orders(p_tenant_id, p_from, p_to)),
  dayrows as (
    select currency, day, sum(revenue)::bigint as rev, sum(tips)::bigint as tips, count(*)::int as bills, sum(guests)::int as covers
    from o group by currency, day),
  tot as (
    select currency, sum(rev)::bigint as rev, sum(tips)::bigint as tips, sum(bills)::int as bills, sum(covers)::int as covers
    from dayrows group by currency),
  days as (
    select currency, jsonb_agg(jsonb_build_object('day', day, 'revenue_minor', rev, 'tips_minor', tips, 'bills', bills,
      'covers', covers, 'avg_bill_minor', round(rev::numeric / bills)::bigint,
      'avg_per_cover_minor', round(rev::numeric / covers)::bigint) order by day) as a
    from dayrows group by currency),
  top as (
    select currency, jsonb_agg(jsonb_build_object('name', name, 'quantity', qty) order by qty desc, name) as a
    from (select r.*, row_number() over (partition by r.currency order by r.qty desc, r.name) as rn
          from (select i.currency, i.name, sum(i.quantity)::bigint as qty
                from private.stats_items(p_tenant_id, p_from, p_to) i group by i.currency, i.name) r) q
    where rn <= 5 group by currency)
  select coalesce(jsonb_agg(jsonb_build_object(
      'currency', tot.currency,
      'totals', jsonb_build_object('revenue_minor', tot.rev, 'tips_minor', tot.tips, 'bills', tot.bills, 'covers', tot.covers,
        'avg_bill_minor', round(tot.rev::numeric / tot.bills)::bigint,
        'avg_per_cover_minor', round(tot.rev::numeric / tot.covers)::bigint),
      'days', days.a, 'top_items', coalesce(top.a, '[]'::jsonb)) order by tot.currency), '[]'::jsonb)
  into v_cur
  from tot join days using (currency) left join top using (currency);

  return jsonb_build_object('from', p_from, 'to', p_to, 'computed_at', now(), 'timezone', v_tz, 'currencies', v_cur);
end $$;
revoke all on function public.stats_range(uuid, date, date) from public, anon;
grant execute on function public.stats_range(uuid, date, date) to authenticated;

-- ============================================================ D. index
create index payments_tenant_created_idx on public.payments (tenant_id, created_at);

-- ============================================================ E. demo: closed, paid orders for today
-- The open sample floor keeps its function under a new name; seed_demo_orders now seeds both parts.
alter function private.seed_demo_orders(uuid) rename to seed_demo_open_orders;
revoke all on function private.seed_demo_open_orders(uuid) from public, anon, authenticated, service_role;

-- Five closed orders on S1, S3, T1, T3 and S2, paid in cash or by card, three with a tip, closed 20 minutes apart
-- going back from now. If those times would fall into an earlier service day (just after an opening, or the demo is
-- closed and its last row still runs), the step shrinks (1 minute, then 1 second) so that every one of them is still
-- in the service day of now(): the dashboard is never empty after a reset. Idempotent; the open orders go first so
-- their numbers stay 1..4.
create function private.seed_demo_closed_orders(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_waiter uuid;
  v_tz text;
  v_step interval;
  v_today date;
  v_candidate interval;
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;
  if exists (select 1 from public.orders where tenant_id = p_tenant_id and id = private.demo_id(p_tenant_id, 'order:closed-1')) then
    return;
  end if;
  select user_id into v_waiter from public.tenant_members
  where tenant_id = p_tenant_id and role = 'waiter' order by user_id limit 1;
  if v_waiter is null then return; end if;
  select timezone into v_tz from public.tenants where id = p_tenant_id;

  v_today := private.service_day_local(p_tenant_id, now() at time zone v_tz);
  foreach v_candidate in array array[interval '20 minutes', interval '1 minute', interval '1 second'] loop
    v_step := v_candidate;
    -- the oldest order closes 5 steps back and opened 45 minutes before that: only its closing must be in today
    exit when private.service_day_local(p_tenant_id, (now() - 5 * v_step) at time zone v_tz) = v_today;
  end loop;

  insert into public.orders (id, tenant_id, table_id, status, guest_count, opened_by, opened_at, closed_at)
  select private.demo_id(p_tenant_id, 'order:' || v.key), p_tenant_id, t.id, 'closed', v.guests, v_waiter,
         now() - v.n * v_step - interval '45 minutes', now() - v.n * v_step
  from (values
    ('closed-1', 'S1', 2, 5), ('closed-2', 'S3', 4, 4), ('closed-3', 'T1', 2, 3), ('closed-4', 'T3', 3, 2), ('closed-5', 'S2', 2, 1)
  ) as v(key, label, guests, n)
  join public.dining_tables t on t.tenant_id = p_tenant_id and t.label = v.label
  order by v.n desc
  on conflict do nothing;

  insert into public.order_lines (id, tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station,
    quantity, status, send_batch, client_key, sent_at, ready_at, served_at)
  select private.demo_id(p_tenant_id, 'line:' || v.key), p_tenant_id, o.id, i.id, i.name, i.price_minor, i.currency, c.station,
    v.qty, 'served', 1, private.demo_id(p_tenant_id, 'line-key:' || v.key),
    o.opened_at + interval '5 minutes', o.opened_at + interval '20 minutes', o.opened_at + interval '22 minutes'
  from (values
    ('closed-1-a', 'closed-1', 'e0000000-0000-0000-0001-000000000001', 1), ('closed-1-b', 'closed-1', 'e0000000-0000-0000-0001-000000000012', 1),
    ('closed-2-a', 'closed-2', 'e0000000-0000-0000-0001-000000000007', 2), ('closed-2-b', 'closed-2', 'e0000000-0000-0000-0001-000000000008', 2),
    ('closed-2-c', 'closed-2', 'e0000000-0000-0000-0001-000000000023', 4),
    ('closed-3-a', 'closed-3', 'e0000000-0000-0000-0001-000000000012', 2), ('closed-3-b', 'closed-3', 'e0000000-0000-0000-0001-000000000017', 1),
    ('closed-4-a', 'closed-4', 'e0000000-0000-0000-0001-000000000008', 3), ('closed-4-b', 'closed-4', 'e0000000-0000-0000-0001-000000000023', 3),
    ('closed-5-a', 'closed-5', 'e0000000-0000-0000-0001-000000000001', 2), ('closed-5-b', 'closed-5', 'e0000000-0000-0000-0001-000000000017', 2)
  ) as v(key, order_key, item_id, qty)
  join public.orders o on o.tenant_id = p_tenant_id and o.id = private.demo_id(p_tenant_id, 'order:' || v.order_key)
  join public.menu_items i on i.tenant_id = p_tenant_id and i.id = v.item_id::uuid
  join public.menu_categories c on c.tenant_id = i.tenant_id and c.id = i.category_id
  on conflict do nothing;

  -- one payment per order for the whole bill (amount = unit prices times units, like pos_record_payment computes it)
  insert into public.payments (id, tenant_id, order_id, amount_minor, tip_minor, kind, method, client_key, created_by, created_at)
  select private.demo_id(p_tenant_id, 'payment:' || v.order_key), p_tenant_id, o.id, sum(l.unit_price_minor * l.quantity), v.tip,
    'amount', v.method, private.demo_id(p_tenant_id, 'payment-key:' || v.order_key), v_waiter, o.closed_at - interval '30 seconds'
  from (values ('closed-1', 500, 'card'), ('closed-2', 1200, 'card'), ('closed-3', 0, 'cash'), ('closed-4', 800, 'cash'), ('closed-5', 0, 'card')
  ) as v(order_key, tip, method)
  join public.orders o on o.tenant_id = p_tenant_id and o.id = private.demo_id(p_tenant_id, 'order:' || v.order_key)
  join public.order_lines l on l.tenant_id = o.tenant_id and l.order_id = o.id
  group by v.order_key, v.tip, v.method, o.id, o.closed_at
  on conflict do nothing;
end $$;
revoke all on function private.seed_demo_closed_orders(uuid) from public, anon, authenticated;

create function private.seed_demo_orders(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.seed_demo_open_orders(p_tenant_id);     -- refuses a tenant that is not the demo (PL004)
  perform private.seed_demo_closed_orders(p_tenant_id);
end $$;
revoke all on function private.seed_demo_orders(uuid) from public, anon, authenticated;
grant execute on function private.seed_demo_orders(uuid) to service_role;
