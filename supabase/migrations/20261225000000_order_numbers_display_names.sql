-- Spec 003 amendment 1 (S1): per-tenant order numbers and staff display names.
--
--   * private.order_counters: one row per tenant, the last number handed out. Clients have no access.
--   * orders.number: assigned by a BEFORE INSERT trigger from the counter (an explicit number moves
--     the counter forward with greatest()). Unique per tenant, never reused (the counter never goes
--     down, and orders are never deleted by clients).
--   * pos_open_order locks the counter row first, then re-checks for an open order, so returning an
--     existing open order never uses up a number.
--   * Every path that inserts orders must take the counter lock first (pos_open_order does): the
--     number trigger runs before ON CONFLICT is checked, so a skipped insert would leave a gap.
--   * tenant_members.display_name: 1-60 characters, filled from the email's local part when null.
--     Clients keep SELECT only (no write grants), as before.

-- ------------------------------------------------------------- order counters
create table private.order_counters (
  tenant_id uuid primary key references public.tenants(id) on delete restrict,
  last_number int not null default 0 check (last_number >= 0)
);
revoke all on private.order_counters from public, anon, authenticated;
alter table private.order_counters enable row level security;  -- no policies: nobody but the owner

-- ------------------------------------------------------------ orders.number
alter table public.orders add column number int check (number >= 1);

-- Backfill in opened_at (then id) order, per tenant. Quiet the broadcast and updated_at triggers:
-- this is a schema change, not an order change.
alter table public.orders disable trigger pos_broadcast;
alter table public.orders disable trigger set_updated_at;
with ranked as (
  select id, row_number() over (partition by tenant_id order by opened_at, id)::int as rn from public.orders
)
update public.orders o set number = ranked.rn from ranked where o.id = ranked.id;
alter table public.orders enable trigger set_updated_at;
alter table public.orders enable trigger pos_broadcast;

insert into private.order_counters (tenant_id, last_number)
select tenant_id, max(number) from public.orders group by tenant_id;

alter table public.orders alter column number set not null;
alter table public.orders add constraint orders_tenant_number_key unique (tenant_id, number);

create function private.orders_assign_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.number is null then
    insert into private.order_counters (tenant_id, last_number) values (new.tenant_id, 1)
    on conflict (tenant_id) do update set last_number = private.order_counters.last_number + 1
    returning last_number into new.number;
  else
    insert into private.order_counters (tenant_id, last_number) values (new.tenant_id, new.number)
    on conflict (tenant_id) do update set last_number = greatest(private.order_counters.last_number, new.number);
  end if;
  return new;
end $$;
revoke all on function private.orders_assign_number() from public, anon, authenticated;

create trigger orders_assign_number before insert on public.orders
  for each row execute function private.orders_assign_number();

-- ----------------------------------------------------------- pos_open_order
-- Same signature, roles and behaviour as before, plus the counter lock (amendment 1, AC 1).
create or replace function public.pos_open_order(p_tenant_id uuid, p_table_id uuid, p_guest_count int default null)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  v_table public.dining_tables;
  v_order public.orders;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  if p_guest_count is not null and p_guest_count not between 1 and 99 then
    perform private.pos_raise('invalid_input', 'guest_count');
  end if;
  select * into v_table from public.dining_tables where id = p_table_id and tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;

  -- Serialize openers of this tenant: create the counter row if missing, and hold its lock until the
  -- end of the transaction. A second opener of the same table waits here, then finds the first
  -- one's order below and returns it without taking a number.
  insert into private.order_counters (tenant_id, last_number) values (p_tenant_id, 0)
  on conflict (tenant_id) do update set last_number = private.order_counters.last_number;

  for i in 1..3 loop
    select * into v_order from public.orders
    where tenant_id = v_table.tenant_id and table_id = v_table.id and status = 'open';
    if found then return v_order; end if;

    insert into public.orders (tenant_id, table_id, guest_count, opened_by)
    values (v_table.tenant_id, v_table.id, coalesce(p_guest_count, least(v_table.seats, 99)), (select auth.uid()))
    on conflict (tenant_id, table_id) where status = 'open' do nothing
    returning * into v_order;
    if found then return v_order; end if;
  end loop;
  perform private.pos_raise('not_found');
end $$;
revoke all on function public.pos_open_order(uuid, uuid, int) from public, anon;
grant execute on function public.pos_open_order(uuid, uuid, int) to authenticated;

-- ----------------------------------------------------------------- broadcast
-- The orders payload gains `number`. Still no names.
create or replace function private.pos_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_keys text[] := case tg_table_name
    when 'orders' then array['id','table_id','number','status','version','bill_requested_at','opened_at','closed_at','updated_at']
    when 'order_lines' then array['id','order_id','station','status','send_batch','sent_at','ready_at','served_at','bumped_at','voided_at','updated_at']
    else array['id','order_id','created_at','voided_at','updated_at'] end;
begin
  perform realtime.send(
    (select jsonb_object_agg(key, value) from jsonb_each(r) where key = any (v_keys))
      || jsonb_build_object('table', tg_table_name, 'op', lower(tg_op)),
    tg_table_name || '.' || lower(tg_op),
    'tenant:' || (r ->> 'tenant_id') || ':orders',
    true);
  return null;
end $$;
revoke all on function private.pos_broadcast() from public, anon, authenticated;

-- ------------------------------------------------------------- display names
-- Local part of the email, trimmed and cut to 60; "Member" when there is nothing usable.
create function private.default_display_name(p_email text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(btrim(left(btrim(split_part(coalesce(p_email, ''), '@', 1)), 60)), ''), 'Member');
$$;
revoke all on function private.default_display_name(text) from public, anon, authenticated;

alter table public.tenant_members add column display_name text;

update public.tenant_members m
set display_name = private.default_display_name((select u.email from auth.users u where u.id = m.user_id));

alter table public.tenant_members alter column display_name set not null;
alter table public.tenant_members add constraint tenant_members_display_name_valid
  check (length(btrim(display_name)) between 1 and 60 and display_name = btrim(display_name));

create function private.tenant_members_default_display_name() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.display_name is null then
    new.display_name := private.default_display_name((select u.email from auth.users u where u.id = new.user_id));
  end if;
  return new;
end $$;
revoke all on function private.tenant_members_default_display_name() from public, anon, authenticated;

create trigger tenant_members_default_display_name before insert on public.tenant_members
  for each row execute function private.tenant_members_default_display_name();
