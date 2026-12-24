-- POS (spec 003): station per menu category, orders / order_lines / payments, write functions,
-- Realtime broadcast triggers and channel authorization.
--
-- All writes to the three new tables go through security definer functions (search_path = '').
-- Clients have SELECT only. Every function checks the caller's role on the tenant it is given and
-- then touches rows only through (tenant_id, id) lookups, so a foreign tenant id never matches.
--
-- ERROR CODES. Every function failure is `raise exception '<code>'` with a stable message, a
-- SQLSTATE, a human `hint` and, where useful, a machine-readable `detail`:
--
--   message               SQLSTATE  meaning
--   forbidden             42501     caller lacks the role on that tenant (host, non-member, anon)
--   invalid_input         22023     argument out of range (quantity, note, amount, method, reason...)
--   not_found             POS10     row not found in that tenant (also: other tenant's row)
--   stale_version         POS01     expected_version differs from the open order's version
--   invalid_transition    POS02     status change not allowed (detail: current status / reason)
--   void_payment_first    POS03     voiding the line would drop the total below the amount paid
--   overpayment           POS04     amount above remaining balance (detail: remaining_minor=<n>)
--   cannot_close          POS05     detail: comma list of drafts,unserved_lines,balance
--   cannot_cancel         POS06     order has sent lines or non-voided payments
--   idempotency_conflict  POS07     client_key already used with a different payload
--   unavailable_item      POS08     menu item exists but is marked unavailable
--   order_not_open        POS09     order is closed or cancelled (detail: its status)

-- ------------------------------------------------------- menu_categories.station
alter table public.menu_categories
  add column station text not null default 'kitchen',
  add constraint menu_categories_station_valid check (station in ('kitchen', 'bar'));
-- select is table-level (anon can read station); managers may change it (update is column-level).
grant update (station) on public.menu_categories to authenticated;

-- ------------------------------------------------------------------- orders
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  table_id uuid not null,
  status text not null default 'open' check (status in ('open', 'closed', 'cancelled')),
  guest_count int not null check (guest_count between 1 and 99),
  bill_requested_at timestamptz,
  opened_by uuid not null references auth.users(id) on delete restrict,
  opened_at timestamptz not null default now(),
  -- end time of the order: set when it is closed or cancelled
  closed_at timestamptz,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, table_id) references public.dining_tables (tenant_id, id) on delete restrict,
  constraint orders_closed_at_matches_status check ((status = 'open') = (closed_at is null))
);
-- at most one open order per table; also the conflict target of the idempotent open
create unique index orders_one_open_per_table_idx on public.orders (tenant_id, table_id) where status = 'open';
-- supports the composite foreign key and "today's closed orders"
create index orders_tenant_closed_idx on public.orders (tenant_id, closed_at) where status = 'closed';
create index orders_tenant_table_idx on public.orders (tenant_id, table_id);

-- -------------------------------------------------------------- order_lines
create table public.order_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  order_id uuid not null,
  -- set to null (only this column) when a menu item is deleted; the line keeps its snapshot
  menu_item_id uuid,
  name text not null check (length(btrim(name)) between 1 and 120),
  unit_price_minor int not null check (unit_price_minor >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  station text not null check (station in ('kitchen', 'bar')),
  quantity int not null check (quantity between 1 and 99),
  note text check (length(note) between 1 and 140),
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'preparing', 'ready', 'served', 'voided')),
  send_batch int check (send_batch >= 1),
  client_key uuid not null,
  sent_at timestamptz,
  ready_at timestamptz,
  served_at timestamptz,
  bumped_at timestamptz,
  voided_by uuid references auth.users(id) on delete restrict,
  void_reason text check (length(void_reason) between 1 and 200),
  voided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, client_key),
  foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete restrict,
  foreign key (tenant_id, menu_item_id) references public.menu_items (tenant_id, id)
    on delete set null (menu_item_id),
  constraint order_lines_sent_fields check (
    (status = 'draft') = (send_batch is null) and (status = 'draft') = (sent_at is null)
  ),
  constraint order_lines_void_fields check (
    (status = 'voided') = (voided_at is not null)
    and (status = 'voided') = (voided_by is not null)
    and (status = 'voided') = (void_reason is not null)
  )
);
create index order_lines_station_idx on public.order_lines (tenant_id, station, status, sent_at);
create index order_lines_order_idx on public.order_lines (tenant_id, order_id);
create index order_lines_menu_item_idx on public.order_lines (tenant_id, menu_item_id) where menu_item_id is not null;

-- ----------------------------------------------------------------- payments
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  order_id uuid not null,
  amount_minor int not null check (amount_minor > 0),
  method text not null check (method in ('cash', 'card', 'other')),
  client_key uuid not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  voided_by uuid references auth.users(id) on delete restrict,
  void_reason text check (length(void_reason) between 1 and 200),
  voided_at timestamptz,
  unique (tenant_id, id),
  unique (tenant_id, client_key),
  foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete restrict,
  constraint payments_void_fields check (
    (voided_at is not null) = (voided_by is not null) and (voided_at is not null) = (void_reason is not null)
  )
);
create index payments_order_idx on public.payments (tenant_id, order_id);

create trigger set_updated_at before update on public.orders for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.order_lines for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.payments for each row execute function private.set_updated_at();

-- ---------------------------------------------------------- grants and RLS
revoke all on public.orders, public.order_lines, public.payments from anon, authenticated;
grant select on public.orders, public.order_lines, public.payments to authenticated;

alter table public.orders enable row level security;
alter table public.order_lines enable row level security;
alter table public.payments enable row level security;

-- Members read. There are deliberately no insert/update/delete policies (and no grants):
-- every write goes through the security definer functions below.
create policy orders_select on public.orders for select to authenticated using (private.is_member(tenant_id));
create policy order_lines_select on public.order_lines for select to authenticated using (private.is_member(tenant_id));
create policy payments_select on public.payments for select to authenticated using (private.is_member(tenant_id));

-- ------------------------------------------------------------------ helpers
-- Not reachable by clients (execute revoked); they run inside the definer functions.
create function private.pos_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'stale_version' then 'POS01'
        when 'invalid_transition' then 'POS02'
        when 'void_payment_first' then 'POS03'
        when 'overpayment' then 'POS04'
        when 'cannot_close' then 'POS05'
        when 'cannot_cancel' then 'POS06'
        when 'idempotency_conflict' then 'POS07'
        when 'unavailable_item' then 'POS08'
        when 'order_not_open' then 'POS09'
        when 'not_found' then 'POS10'
        else 'POS99' end,
      hint = case p_code
        when 'stale_version' then 'This order changed, refreshed'
        when 'void_payment_first' then 'Void a payment first'
        when 'forbidden' then 'Not allowed for your role'
        when 'not_found' then 'Not found'
        else replace(p_code, '_', ' ') end,
      -- RAISE rejects a null option value
      detail = coalesce(p_detail, '');
end $$;

create function private.pos_require_role(p_tenant_id uuid, p_roles public.tenant_role[]) returns void
language plpgsql set search_path = '' as $$
begin
  if p_tenant_id is null or not private.has_role(p_tenant_id, p_roles) then
    perform private.pos_raise('forbidden');
  end if;
end $$;

create function private.pos_lock_order(p_tenant_id uuid, p_order_id uuid) returns public.orders
language plpgsql set search_path = '' as $$
declare v_order public.orders;
begin
  select * into v_order from public.orders where id = p_order_id and tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;
  return v_order;
end $$;

create function private.pos_lock_open_order(p_tenant_id uuid, p_order_id uuid) returns public.orders
language plpgsql set search_path = '' as $$
declare v_order public.orders;
begin
  v_order := private.pos_lock_order(p_tenant_id, p_order_id);
  if v_order.status <> 'open' then perform private.pos_raise('order_not_open', v_order.status); end if;
  return v_order;
end $$;

-- Total of an order in minor units: lines that were sent and not voided.
create function private.order_total_minor(p_order_id uuid) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(quantity::bigint * unit_price_minor), 0)::bigint from public.order_lines
  where order_id = p_order_id and status in ('sent', 'preparing', 'ready', 'served');
$$;

create function private.order_paid_minor(p_order_id uuid) returns bigint
language sql stable set search_path = '' as $$
  select coalesce(sum(amount_minor), 0)::bigint from public.payments
  where order_id = p_order_id and voided_at is null;
$$;

create function private.pos_bump_version(p_order_id uuid) returns public.orders
language sql set search_path = '' as $$
  update public.orders set version = version + 1 where id = p_order_id returning *;
$$;

-- --------------------------------------------------------- order functions
-- Roles: owner, manager, waiter (never host) unless noted.

create function public.pos_open_order(p_tenant_id uuid, p_table_id uuid, p_guest_count int default null)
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

  for i in 1..3 loop
    insert into public.orders (tenant_id, table_id, guest_count, opened_by)
    values (v_table.tenant_id, v_table.id, coalesce(p_guest_count, least(v_table.seats, 99)), (select auth.uid()))
    on conflict (tenant_id, table_id) where status = 'open' do nothing
    returning * into v_order;
    if found then return v_order; end if;

    select * into v_order from public.orders
    where tenant_id = v_table.tenant_id and table_id = v_table.id and status = 'open';
    if found then return v_order; end if;
  end loop;
  perform private.pos_raise('not_found');
end $$;

create function public.pos_set_guest_count(p_tenant_id uuid, p_order_id uuid, p_guest_count int, p_expected_version int)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  if p_guest_count is null or p_guest_count not between 1 and 99 then
    perform private.pos_raise('invalid_input', 'guest_count');
  end if;
  v_order := private.pos_lock_open_order(p_tenant_id, p_order_id);
  if p_expected_version is distinct from v_order.version then perform private.pos_raise('stale_version'); end if;
  update public.orders set guest_count = p_guest_count, version = version + 1
  where id = v_order.id returning * into v_order;
  return v_order;
end $$;

create function public.pos_set_bill_requested(p_tenant_id uuid, p_order_id uuid, p_requested boolean, p_expected_version int)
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
  return v_order;
end $$;

-- Cancel: only while there are no sent lines and no non-voided payments. Idempotent when cancelled.
create function public.pos_cancel_order(p_tenant_id uuid, p_order_id uuid, p_expected_version int)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  v_order := private.pos_lock_order(p_tenant_id, p_order_id);
  if v_order.status = 'cancelled' then return v_order; end if;
  if v_order.status <> 'open' then perform private.pos_raise('order_not_open', v_order.status); end if;
  if p_expected_version is distinct from v_order.version then perform private.pos_raise('stale_version'); end if;
  if exists (select 1 from public.order_lines where order_id = v_order.id and status <> 'draft')
     or exists (select 1 from public.payments where order_id = v_order.id and voided_at is null) then
    perform private.pos_raise('cannot_cancel');
  end if;
  update public.orders set status = 'cancelled', closed_at = now(), version = version + 1
  where id = v_order.id returning * into v_order;
  return v_order;
end $$;

-- Close: no drafts, no sent/preparing/ready lines, paid = total. Idempotent when closed.
create function public.pos_close_order(p_tenant_id uuid, p_order_id uuid, p_expected_version int)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_reasons text[] := '{}';
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  v_order := private.pos_lock_order(p_tenant_id, p_order_id);
  if v_order.status = 'closed' then return v_order; end if;
  if v_order.status <> 'open' then perform private.pos_raise('order_not_open', v_order.status); end if;
  if p_expected_version is distinct from v_order.version then perform private.pos_raise('stale_version'); end if;

  if exists (select 1 from public.order_lines where order_id = v_order.id and status = 'draft') then
    v_reasons := array_append(v_reasons, 'drafts');
  end if;
  if exists (select 1 from public.order_lines where order_id = v_order.id and status in ('sent', 'preparing', 'ready')) then
    v_reasons := array_append(v_reasons, 'unserved_lines');
  end if;
  if private.order_paid_minor(v_order.id) <> private.order_total_minor(v_order.id) then
    v_reasons := array_append(v_reasons, 'balance');
  end if;
  if cardinality(v_reasons) > 0 then perform private.pos_raise('cannot_close', array_to_string(v_reasons, ',')); end if;

  update public.orders set status = 'closed', closed_at = now(), version = version + 1
  where id = v_order.id returning * into v_order;
  return v_order;
end $$;

-- ---------------------------------------------------------- line functions
-- Draft lines. The name, price, currency and station come from the menu in the same transaction.
-- A replayed client_key returns the original row when order, item, quantity and note match.
create function public.pos_add_line(
  p_tenant_id uuid, p_order_id uuid, p_menu_item_id uuid, p_quantity int, p_note text, p_client_key uuid)
returns public.order_lines language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_line public.order_lines;
  v_item record;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  if p_quantity is null or p_quantity not between 1 and 99 then perform private.pos_raise('invalid_input', 'quantity'); end if;
  if length(v_note) > 140 then perform private.pos_raise('invalid_input', 'note'); end if;
  if p_client_key is null or p_menu_item_id is null then perform private.pos_raise('invalid_input', 'client_key'); end if;

  v_order := private.pos_lock_order(p_tenant_id, p_order_id);

  select * into v_line from public.order_lines where tenant_id = p_tenant_id and client_key = p_client_key;
  if found then
    -- menu_item_id is null once the item was deleted: then compare the rest only
    if v_line.order_id <> v_order.id
       or (v_line.menu_item_id is not null and v_line.menu_item_id <> p_menu_item_id)
       or v_line.quantity <> p_quantity or v_line.note is distinct from v_note then
      perform private.pos_raise('idempotency_conflict');
    end if;
    return v_line;
  end if;

  if v_order.status <> 'open' then perform private.pos_raise('order_not_open', v_order.status); end if;

  select i.id, i.tenant_id, i.name, i.price_minor, i.currency, i.available, c.station
  into v_item
  from public.menu_items i
  join public.menu_categories c on c.tenant_id = i.tenant_id and c.id = i.category_id
  where i.id = p_menu_item_id and i.tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  if not v_item.available then perform private.pos_raise('unavailable_item'); end if;

  begin
    insert into public.order_lines (tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station, quantity, note, client_key)
    values (v_order.tenant_id, v_order.id, v_item.id, v_item.name, v_item.price_minor, v_item.currency, v_item.station, p_quantity, v_note, p_client_key)
    returning * into v_line;
  exception when unique_violation then
    -- the same key was used at the same moment on another order
    perform private.pos_raise('idempotency_conflict');
  end;
  perform private.pos_bump_version(v_order.id);
  return v_line;
end $$;

-- Edit a draft line: quantity and note (a null note clears it).
create function public.pos_edit_line(p_tenant_id uuid, p_line_id uuid, p_quantity int, p_note text)
returns public.order_lines language plpgsql security definer set search_path = '' as $$
declare
  v_order_id uuid;
  v_line public.order_lines;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  if p_quantity is null or p_quantity not between 1 and 99 then perform private.pos_raise('invalid_input', 'quantity'); end if;
  if length(v_note) > 140 then perform private.pos_raise('invalid_input', 'note'); end if;

  select order_id into v_order_id from public.order_lines where id = p_line_id and tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  perform private.pos_lock_open_order(p_tenant_id, v_order_id);
  select * into v_line from public.order_lines where id = p_line_id and tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;
  if v_line.status <> 'draft' then perform private.pos_raise('invalid_transition', v_line.status); end if;

  update public.order_lines set quantity = p_quantity, note = v_note where id = v_line.id returning * into v_line;
  perform private.pos_bump_version(v_order_id);
  return v_line;
end $$;

-- Remove a draft line (the row is deleted; returns the deleted row).
create function public.pos_remove_line(p_tenant_id uuid, p_line_id uuid)
returns public.order_lines language plpgsql security definer set search_path = '' as $$
declare
  v_order_id uuid;
  v_line public.order_lines;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  select order_id into v_order_id from public.order_lines where id = p_line_id and tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  perform private.pos_lock_open_order(p_tenant_id, v_order_id);
  select * into v_line from public.order_lines where id = p_line_id and tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;
  if v_line.status <> 'draft' then perform private.pos_raise('invalid_transition', v_line.status); end if;

  delete from public.order_lines where id = v_line.id;
  perform private.pos_bump_version(v_order_id);
  return v_line;
end $$;

-- Send: every draft line becomes sent, with the next send_batch of the order.
create function public.pos_send_order(p_tenant_id uuid, p_order_id uuid, p_expected_version int)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_batch int;
  v_count int;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  v_order := private.pos_lock_open_order(p_tenant_id, p_order_id);
  if p_expected_version is distinct from v_order.version then perform private.pos_raise('stale_version'); end if;

  select coalesce(max(send_batch), 0) + 1 into v_batch from public.order_lines where order_id = v_order.id;
  update public.order_lines set status = 'sent', send_batch = v_batch, sent_at = now()
  where order_id = v_order.id and tenant_id = v_order.tenant_id and status = 'draft';
  get diagnostics v_count = row_count;
  if v_count = 0 then perform private.pos_raise('invalid_transition', 'no_drafts'); end if;
  return private.pos_bump_version(v_order.id);
end $$;

-- One line: sent -> preparing, preparing -> ready, sent -> ready, and sent|preparing|ready -> served.
-- Checks the line's own status only; does not bump the order version.
create function public.pos_set_line_status(p_tenant_id uuid, p_line_id uuid, p_status text)
returns public.order_lines language plpgsql security definer set search_path = '' as $$
declare
  v_order_id uuid;
  v_line public.order_lines;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  select order_id into v_order_id from public.order_lines where id = p_line_id and tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  perform private.pos_lock_open_order(p_tenant_id, v_order_id);
  select * into v_line from public.order_lines where id = p_line_id and tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;

  if not (
    (p_status = 'preparing' and v_line.status = 'sent')
    or (p_status = 'ready' and v_line.status in ('sent', 'preparing'))
    or (p_status = 'served' and v_line.status in ('sent', 'preparing', 'ready'))
  ) then
    perform private.pos_raise('invalid_transition', v_line.status || '->' || coalesce(p_status, 'null'));
  end if;

  update public.order_lines
  set status = p_status,
      ready_at = case when p_status = 'ready' then now() else ready_at end,
      served_at = case when p_status = 'served' then now() else served_at end
  where id = v_line.id
  returning * into v_line;
  return v_line;
end $$;

-- A whole ticket (order + send_batch + station) to preparing or ready. Lines that are already
-- at or past the target, and voided lines, are left alone. Raises invalid_transition when no line
-- can move. Returns every line of the ticket.
create function public.pos_set_ticket_status(
  p_tenant_id uuid, p_order_id uuid, p_send_batch int, p_station text, p_status text)
returns setof public.order_lines language plpgsql security definer set search_path = '' as $$
declare
  v_count int;
  v_from text[];
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  if p_status not in ('preparing', 'ready') then perform private.pos_raise('invalid_transition', coalesce(p_status, 'null')); end if;
  perform private.pos_lock_open_order(p_tenant_id, p_order_id);
  if not exists (select 1 from public.order_lines
                 where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station) then
    perform private.pos_raise('not_found');
  end if;

  v_from := case p_status when 'preparing' then array['sent'] else array['sent', 'preparing'] end;
  update public.order_lines
  set status = p_status, ready_at = case when p_status = 'ready' then now() else ready_at end
  where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    and status = any (v_from);
  get diagnostics v_count = row_count;
  if v_count = 0 then perform private.pos_raise('invalid_transition', 'nothing_to_move'); end if;

  return query select * from public.order_lines
    where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    order by created_at, id;
end $$;

-- Bump: only when every line of the ticket is ready, served or voided. Idempotent. Allowed on a
-- closed order as well: close never depends on Bump, and bumped_at is display state, not money.
create function public.pos_bump_ticket(p_tenant_id uuid, p_order_id uuid, p_send_batch int, p_station text)
returns setof public.order_lines language plpgsql security definer set search_path = '' as $$
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  perform private.pos_lock_order(p_tenant_id, p_order_id);
  if not exists (select 1 from public.order_lines
                 where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station) then
    perform private.pos_raise('not_found');
  end if;
  if exists (select 1 from public.order_lines
             where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
               and status not in ('ready', 'served', 'voided')) then
    perform private.pos_raise('invalid_transition', 'ticket_not_ready');
  end if;

  update public.order_lines set bumped_at = now()
  where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    and bumped_at is null;

  return query select * from public.order_lines
    where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    order by created_at, id;
end $$;

create function public.pos_unbump_ticket(p_tenant_id uuid, p_order_id uuid, p_send_batch int, p_station text)
returns setof public.order_lines language plpgsql security definer set search_path = '' as $$
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  perform private.pos_lock_order(p_tenant_id, p_order_id);
  if not exists (select 1 from public.order_lines
                 where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station) then
    perform private.pos_raise('not_found');
  end if;

  update public.order_lines set bumped_at = null
  where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    and bumped_at is not null;

  return query select * from public.order_lines
    where order_id = p_order_id and tenant_id = p_tenant_id and send_batch = p_send_batch and station = p_station
    order by created_at, id;
end $$;

-- Void a sent, preparing or ready line (owner, manager). After payments, only if the new total
-- stays at or above the amount paid.
create function public.pos_void_line(p_tenant_id uuid, p_line_id uuid, p_reason text)
returns public.order_lines language plpgsql security definer set search_path = '' as $$
declare
  v_order_id uuid;
  v_line public.order_lines;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager']::public.tenant_role[]);
  if length(v_reason) not between 1 and 200 then perform private.pos_raise('invalid_input', 'reason'); end if;

  select order_id into v_order_id from public.order_lines where id = p_line_id and tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  perform private.pos_lock_open_order(p_tenant_id, v_order_id);
  select * into v_line from public.order_lines where id = p_line_id and tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;
  if v_line.status not in ('sent', 'preparing', 'ready') then
    perform private.pos_raise('invalid_transition', v_line.status);
  end if;

  if private.order_paid_minor(v_order_id) >
     private.order_total_minor(v_order_id) - v_line.quantity::bigint * v_line.unit_price_minor then
    perform private.pos_raise('void_payment_first');
  end if;

  update public.order_lines
  set status = 'voided', voided_at = now(), voided_by = (select auth.uid()), void_reason = v_reason
  where id = v_line.id
  returning * into v_line;
  perform private.pos_bump_version(v_order_id);
  return v_line;
end $$;

-- ------------------------------------------------------- payment functions
-- Locks the order row, rejects an amount above the remaining balance. A replayed client_key
-- returns the original payment when order, amount and method match.
create function public.pos_record_payment(
  p_tenant_id uuid, p_order_id uuid, p_amount_minor int, p_method text, p_client_key uuid)
returns public.payments language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_payment public.payments;
  v_remaining bigint;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  if p_amount_minor is null or p_amount_minor <= 0 then perform private.pos_raise('invalid_input', 'amount'); end if;
  if p_method is null or p_method not in ('cash', 'card', 'other') then perform private.pos_raise('invalid_input', 'method'); end if;
  if p_client_key is null then perform private.pos_raise('invalid_input', 'client_key'); end if;

  v_order := private.pos_lock_order(p_tenant_id, p_order_id);

  select * into v_payment from public.payments where tenant_id = p_tenant_id and client_key = p_client_key;
  if found then
    if v_payment.order_id <> v_order.id or v_payment.amount_minor <> p_amount_minor or v_payment.method <> p_method then
      perform private.pos_raise('idempotency_conflict');
    end if;
    return v_payment;
  end if;

  if v_order.status <> 'open' then perform private.pos_raise('order_not_open', v_order.status); end if;
  v_remaining := private.order_total_minor(v_order.id) - private.order_paid_minor(v_order.id);
  if p_amount_minor > v_remaining then
    perform private.pos_raise('overpayment', 'remaining_minor=' || greatest(v_remaining, 0));
  end if;

  begin
    insert into public.payments (tenant_id, order_id, amount_minor, method, client_key, created_by)
    values (v_order.tenant_id, v_order.id, p_amount_minor, p_method, p_client_key, (select auth.uid()))
    returning * into v_payment;
  exception when unique_violation then
    -- the same key was used at the same moment on another order
    perform private.pos_raise('idempotency_conflict');
  end;
  perform private.pos_bump_version(v_order.id);
  return v_payment;
end $$;

-- Void a payment before the order is closed (owner, manager).
create function public.pos_void_payment(p_tenant_id uuid, p_payment_id uuid, p_reason text)
returns public.payments language plpgsql security definer set search_path = '' as $$
declare
  v_order_id uuid;
  v_payment public.payments;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager']::public.tenant_role[]);
  if length(v_reason) not between 1 and 200 then perform private.pos_raise('invalid_input', 'reason'); end if;

  select order_id into v_order_id from public.payments where id = p_payment_id and tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  perform private.pos_lock_open_order(p_tenant_id, v_order_id);
  select * into v_payment from public.payments where id = p_payment_id and tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;
  if v_payment.voided_at is not null then perform private.pos_raise('invalid_transition', 'voided'); end if;

  update public.payments
  set voided_at = now(), voided_by = (select auth.uid()), void_reason = v_reason
  where id = v_payment.id
  returning * into v_payment;
  perform private.pos_bump_version(v_order_id);
  return v_payment;
end $$;

-- ------------------------------------------------------------ sold out switch
-- The only way for a waiter to touch menu_items: flips `available`, nothing else.
create function public.set_menu_item_available(p_item_id uuid, p_available boolean)
returns public.menu_items language plpgsql security definer set search_path = '' as $$
declare
  v_tenant_id uuid;
  v_item public.menu_items;
begin
  if p_available is null then perform private.pos_raise('invalid_input', 'available'); end if;
  select tenant_id into v_tenant_id from public.menu_items where id = p_item_id;
  if not found then perform private.pos_raise('not_found'); end if;
  perform private.pos_require_role(v_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  update public.menu_items set available = p_available where id = p_item_id and tenant_id = v_tenant_id
  returning * into v_item;
  return v_item;
end $$;

-- ------------------------------------------------------- execute privileges
-- Functions created in `private` later are not executable by anyone by default either
-- (the hardening migration did the same for `public`). is_member / has_role keep their explicit grant.
alter default privileges for role postgres in schema private revoke execute on functions from public;

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig from pg_proc p
    where p.pronamespace = 'private'::regnamespace
      and (p.proname like 'pos\_%' or p.proname like 'order\_%')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'pos\_%' or p.proname = 'set_menu_item_available')
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;

-- ----------------------------------------------------------------- Realtime
-- Triggers publish a small, whitelisted payload (never notes, void reasons or amounts) on the
-- private topic tenant:<tenantId>:orders. realtime.send is not security definer, so the trigger
-- is: its insert into realtime.messages must bypass RLS (no client has an insert policy).
-- Event names: orders.insert|update|delete, order_lines.*, payments.*.
create function private.pos_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_keys text[] := case tg_table_name
    when 'orders' then array['id','table_id','status','version','bill_requested_at','opened_at','closed_at','updated_at']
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

create trigger pos_broadcast after insert or update or delete on public.orders
  for each row execute function private.pos_broadcast();
create trigger pos_broadcast after insert or update or delete on public.order_lines
  for each row execute function private.pos_broadcast();
create trigger pos_broadcast after insert or update or delete on public.payments
  for each row execute function private.pos_broadcast();

-- Members of the tenant may subscribe to its channel. The topic is matched with a regex before
-- it is cast to uuid (CASE guarantees the order); rows of other topics are never visible.
-- No insert policy: clients cannot publish.
create policy tenant_orders_channel_read on realtime.messages for select to authenticated
using (
  extension = 'broadcast'
  and topic = (select realtime.topic())
  and case
    when (select realtime.topic()) ~ '^tenant:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:orders$'
      then private.is_member(substring((select realtime.topic()) from 8 for 36)::uuid)
    else false
  end
);
