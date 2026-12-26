-- Spec 009 amendment 3 (009c1), part 1 of 3: billing by hand, and one write path for plans.
--
--   A. tenants.billing_period / next_billing_on / billing_anchor_day / complimentary, with their constraints. No client
--      grant on any of the four (tenants keeps its column-level grants, 20270107000000, so a new column has none).
--      Every existing tenant is "Billing not set"; the demo tenant becomes complimentary.
--   B. private.billing_next_date (the month-end rule) and private.billing_state (the derived state, never stored).
--   C. private.tenant_billing_apply: the only writer of the four columns. Validates, locks the tenant row, writes one
--      private.admin_audit row (details: from, to, source). No grant to any role.
--   D. public.admin_set_tenant_billing and public.admin_mark_tenant_paid (service role only, admin id first, ADR 0011).
--   E. private.tenant_plan_apply: the only writer of tenants.plan_code (apart from the demo dropdown and the demo reset,
--      which touch only the demo tenant). public.admin_set_tenant_plan keeps its signature and calls it.
--   F. private.admin_raise gains AD012 stale_billing. (AD010 and AD011 come with the deactivation, the next migration.)
--   G. private.reset_demo_tenant keeps the demo complimentary.
--
-- The list and detail readers that return these fields are in 20270113000100_tenant_deactivation.sql.

-- ================================================================== A. columns
alter table public.tenants
  add column billing_period text,
  add column next_billing_on date,
  add column billing_anchor_day integer,
  add column complimentary boolean not null default false;

alter table public.tenants
  add constraint tenants_billing_period_check check (billing_period in ('monthly', 'yearly')),
  add constraint tenants_billing_anchor_day_check check (billing_anchor_day between 1 and 31),
  -- a sane range: make_date and the month-end rule never see a year they cannot handle
  add constraint tenants_next_billing_on_range check (next_billing_on between date '2000-01-01' and date '2200-12-31'),
  -- the three are all set or all null
  add constraint tenants_billing_all_or_none check (
    (billing_period is null) = (next_billing_on is null) and (billing_period is null) = (billing_anchor_day is null)),
  -- a complimentary restaurant is never billed
  add constraint tenants_complimentary_no_billing check (not complimentary or billing_period is null);

-- No client grant, now or later. (The column-level grants of 20270107000000 do not cover them; this is explicit.)
revoke all (billing_period, next_billing_on, billing_anchor_day, complimentary) on public.tenants from public, anon, authenticated;

-- Existing rows: "Billing not set", except the demo tenant, which is complimentary.
update public.tenants set complimentary = true where is_demo;

-- ================================================================== B. pure helpers
-- One period after p_from, on p_anchor clamped to the last day of the target month. The anchor stops the date from
-- drifting: 31 Jan -> 28 Feb -> 31 Mar, not 28 Mar. Yearly keeps the month of p_from (29 Feb 2028 -> 28 Feb 2029).
-- Date arithmetic only: no time zone, no local-time cast. The TypeScript twin is nextBillingDate(); both run the
-- shared case table packages/shared/src/billing-cases.json.
create function private.billing_next_date(p_from date, p_period text, p_anchor integer) returns date
language plpgsql immutable set search_path = ''
as $$
declare
  v_months integer;
  v_first date;
  v_last integer;
begin
  if p_from is null or p_anchor is null or p_anchor not between 1 and 31 or p_period is null or p_period not in ('monthly', 'yearly') then
    perform private.admin_raise('invalid_input', 'billing');
  end if;
  v_months := extract(year from p_from)::int * 12 + extract(month from p_from)::int - 1 + case p_period when 'monthly' then 1 else 12 end;
  v_first := make_date(v_months / 12, v_months % 12 + 1, 1);
  v_last := extract(day from (v_first + 32) - extract(day from v_first + 32)::int)::int;  -- last day of that month
  return v_first + (least(p_anchor, v_last) - 1);
end $$;
revoke all on function private.billing_next_date(date, text, integer) from public, anon, authenticated;

-- The billing state on the tenant's own local date p_today (the caller passes now() at time zone tenants.timezone).
-- days: overdue = days late; due_soon and ok = days until the date; null for complimentary and not_set.
-- due_soon is today up to 7 days ahead. TypeScript twin: billingState().
create function private.billing_state(p_today date, p_complimentary boolean, p_next_billing_on date)
returns table (state text, days integer)
language sql immutable set search_path = ''
as $$
  select case
           when p_complimentary then 'complimentary'
           when p_next_billing_on is null then 'not_set'
           when p_today > p_next_billing_on then 'overdue'
           when p_next_billing_on - p_today <= 7 then 'due_soon'
           else 'ok' end,
         case
           when p_complimentary or p_next_billing_on is null then null
           else abs(p_next_billing_on - p_today) end;
$$;
revoke all on function private.billing_state(date, boolean, date) from public, anon, authenticated;

-- ================================================================== F. AD012
create or replace function private.admin_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = ''
as $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'not_found' then 'AD001'
        when 'open_orders' then 'AD002'
        when 'slug_reserved' then 'AD003'
        when 'slug_taken' then 'AD004'
        when 'tenant_not_empty' then 'AD005'
        when 'invite_exists' then 'AD006'
        when 'invite_not_open' then 'AD007'
        when 'invite_rate_limited' then 'AD008'
        when 'invite_demo_account' then 'AD009'
        when 'stale_billing' then 'AD012'
        end,
      hint = case p_code
        when 'forbidden' then 'Not allowed'
        when 'open_orders' then 'Close or cancel the open orders first'
        when 'tenant_not_empty' then 'Only an empty restaurant can be deleted'
        when 'invite_rate_limited' then 'This invite was sent 5 times in the last hour'
        when 'stale_billing' then 'The billing date changed since you loaded the page'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;

-- ================================================================== C. the one write path of billing
-- Not executable by any client role: only the two admin functions below (and, later, the Stripe webhook's server-only
-- code through its own definer) reach it. p_billing_anchor_day is a parameter, never derived from the date here:
-- Mark as paid passes the stored anchor, so 31 Jan -> 28 Feb keeps anchor 31.
-- p_action is the audit action: set_tenant_billing (default) or mark_tenant_paid. Returns true when something changed;
-- the same values again are a no-op with no audit row.
create function private.tenant_billing_apply(
  p_tenant_id uuid, p_billing_period text, p_next_billing_on date, p_billing_anchor_day integer,
  p_complimentary boolean, p_actor_id uuid, p_source text, p_action text default 'set_tenant_billing')
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_old public.tenants;
begin
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if p_actor_id is null then perform private.admin_raise('invalid_input', 'actor'); end if;
  if p_source is null or p_source not in ('admin', 'stripe') then perform private.admin_raise('invalid_input', 'source'); end if;
  if p_action is null or p_action not in ('set_tenant_billing', 'mark_tenant_paid') then perform private.admin_raise('invalid_input', 'action'); end if;
  if p_complimentary is null then perform private.admin_raise('invalid_input', 'complimentary'); end if;
  if p_complimentary then
    if p_billing_period is not null or p_next_billing_on is not null or p_billing_anchor_day is not null then
      perform private.admin_raise('invalid_input', 'billing');  -- complimentary rows have no period, date or anchor
    end if;
  elsif p_billing_period is null and p_next_billing_on is null and p_billing_anchor_day is null then
    null;  -- "Billing not set"
  elsif p_billing_period is null or p_next_billing_on is null or p_billing_anchor_day is null then
    perform private.admin_raise('invalid_input', 'billing');  -- partly set
  elsif p_billing_period not in ('monthly', 'yearly') then
    perform private.admin_raise('invalid_input', 'billing_period');
  elsif p_billing_anchor_day not between 1 and 31 then
    perform private.admin_raise('invalid_input', 'billing_anchor_day');
  elsif p_next_billing_on not between date '2000-01-01' and date '2200-12-31' then
    perform private.admin_raise('invalid_input', 'next_billing_on');  -- also what a Mark as paid past 2200 gets
  end if;

  select * into v_old from public.tenants t where t.id = p_tenant_id for no key update;
  if not found then perform private.admin_raise('not_found'); end if;

  if (v_old.billing_period, v_old.next_billing_on, v_old.billing_anchor_day, v_old.complimentary)
       is not distinct from (p_billing_period, p_next_billing_on, p_billing_anchor_day, p_complimentary) then
    return false;
  end if;

  update public.tenants t
  set billing_period = p_billing_period, next_billing_on = p_next_billing_on,
      billing_anchor_day = p_billing_anchor_day, complimentary = p_complimentary
  where t.id = p_tenant_id;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_actor_id, p_action, p_tenant_id, jsonb_build_object(
    'from', jsonb_build_object('billing_period', v_old.billing_period, 'next_billing_on', v_old.next_billing_on,
                               'billing_anchor_day', v_old.billing_anchor_day, 'complimentary', v_old.complimentary),
    'to', jsonb_build_object('billing_period', p_billing_period, 'next_billing_on', p_next_billing_on,
                             'billing_anchor_day', p_billing_anchor_day, 'complimentary', p_complimentary),
    'source', p_source));
  return true;
end $$;
revoke all on function private.tenant_billing_apply(uuid, text, date, integer, boolean, uuid, text, text)
  from public, anon, authenticated, service_role;

-- ================================================================== D. the admin functions
-- Set the billing: complimentary (period and date null), a period with a date, or both null ("Billing not set").
-- The anchor is the day of the typed date.
create function public.admin_set_tenant_billing(
  p_admin_user_id uuid, p_tenant_id uuid, p_billing_period text, p_next_billing_on date, p_complimentary boolean)
returns table (billing_period text, next_billing_on date, billing_anchor_day integer, complimentary boolean)
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if p_complimentary is null then perform private.admin_raise('invalid_input', 'complimentary'); end if;
  -- the admin types a date within a century of today; the column allows more so that Mark as paid can keep advancing it
  if p_next_billing_on is not null and p_next_billing_on not between date '2000-01-01' and date '2100-12-31' then
    perform private.admin_raise('invalid_input', 'next_billing_on');
  end if;
  perform private.tenant_billing_apply(
    p_tenant_id, p_billing_period, p_next_billing_on,
    case when p_next_billing_on is null then null else extract(day from p_next_billing_on)::int end,
    p_complimentary, p_admin_user_id, 'admin');
  return query
    select t.billing_period, t.next_billing_on, t.billing_anchor_day, t.complimentary
    from public.tenants t where t.id = p_tenant_id;
end $$;

-- Mark as paid: one period after the CURRENT next_billing_on (not after today), on the stored anchor.
-- p_expected_next_billing_on is the date the admin saw: a mismatch is stale_billing (AD012), so a double click never
-- moves the date twice.
create function public.admin_mark_tenant_paid(p_admin_user_id uuid, p_tenant_id uuid, p_expected_next_billing_on date)
returns table (billing_period text, next_billing_on date, billing_anchor_day integer, complimentary boolean)
language plpgsql security definer set search_path = ''
as $$
declare v_t public.tenants;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  select * into v_t from public.tenants t where t.id = p_tenant_id for no key update;
  if not found then perform private.admin_raise('not_found'); end if;
  if v_t.complimentary or v_t.next_billing_on is null then perform private.admin_raise('invalid_input', 'billing'); end if;
  if p_expected_next_billing_on is null then perform private.admin_raise('invalid_input', 'expected_next_billing_on'); end if;
  if p_expected_next_billing_on <> v_t.next_billing_on then perform private.admin_raise('stale_billing'); end if;
  perform private.tenant_billing_apply(
    p_tenant_id, v_t.billing_period, private.billing_next_date(v_t.next_billing_on, v_t.billing_period, v_t.billing_anchor_day),
    v_t.billing_anchor_day, false, p_admin_user_id, 'admin', 'mark_tenant_paid');
  return query
    select t.billing_period, t.next_billing_on, t.billing_anchor_day, t.complimentary
    from public.tenants t where t.id = p_tenant_id;
end $$;

-- ================================================================== E. the one write path of plans
create function private.tenant_plan_apply(p_tenant_id uuid, p_plan_code text, p_actor_id uuid, p_source text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare v_old text;
begin
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if p_actor_id is null then perform private.admin_raise('invalid_input', 'actor'); end if;
  if p_source is null or p_source not in ('admin', 'stripe') then perform private.admin_raise('invalid_input', 'source'); end if;
  if p_plan_code is null or not exists (select 1 from public.plans p where p.code = p_plan_code) then
    perform private.admin_raise('invalid_input', 'plan_code');
  end if;
  select t.plan_code into v_old from public.tenants t where t.id = p_tenant_id for no key update;
  if not found then perform private.admin_raise('not_found'); end if;
  if v_old = p_plan_code then return false; end if;  -- the same plan again: no write, no broadcast, no audit row

  update public.tenants t set plan_code = p_plan_code where t.id = p_tenant_id;
  perform private.notify_plan(p_tenant_id);
  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_actor_id, 'set_tenant_plan', p_tenant_id, jsonb_build_object('from', v_old, 'to', p_plan_code, 'source', p_source));
  return true;
end $$;
revoke all on function private.tenant_plan_apply(uuid, text, uuid, text) from public, anon, authenticated, service_role;

create or replace function public.admin_set_tenant_plan(p_admin_user_id uuid, p_tenant_id uuid, p_plan_code text)
returns text
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  perform private.tenant_plan_apply(p_tenant_id, p_plan_code, p_admin_user_id, 'admin');
  return p_plan_code;
end $$;

-- ================================================================== grants of the admin functions (ADR 0011)
revoke all on function public.admin_set_tenant_billing(uuid, uuid, text, date, boolean) from public, anon, authenticated;
revoke all on function public.admin_mark_tenant_paid(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.admin_set_tenant_billing(uuid, uuid, text, date, boolean) to service_role;
grant execute on function public.admin_mark_tenant_paid(uuid, uuid, date) to service_role;

-- ================================================================== G. the demo reset keeps the demo complimentary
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
  perform set_config('app.seeding', 'off', true);
end $$;
