-- Spec 003 amendment 4 (T10a, #59): split payments with stored parts, paid lines and tips.
-- Spec 009a (T10b): the money format of a tenant (data part only: no admin write path yet).
--
-- A. payments gets tip_minor, kind, split_seq, split_part; payment_lines is new; orders gets
--    split_parts, split_base_minor, split_seq. pos_record_payment is replaced (the old signature is
--    dropped in this migration so it cannot bypass the mode rules); pos_set_split and pos_clear_split
--    are new; pos_send_order, pos_void_line and pos_void_payment keep the split consistent.
-- B. tenants gets currency, currency_symbol, symbol_position, symbol_space, decimal_separator and
--    thousands_separator (readable by anon and authenticated, never writable by a client). A trigger keeps
--    menu_items.currency and order_lines.currency equal to the tenant's currency.
-- A2. payments and payment_lines of closed or cancelled orders are readable by owner and manager only
--    (open orders: members with the pos feature, as before).
-- C. private.reset_demo_tenant also clears payment_lines and restores the money format.
--
-- ERROR CODES added (after POS10; raised with `raise exception '<code>'`, stable message, SQLSTATE, hint):
--
--   message               SQLSTATE  meaning
--   already_paid          POS11     an item selection goes beyond a line's unpaid units
--   part_already_paid     POS12     that part of the current split is already paid
--   split_active          POS13     items/amount payment (or a new split) while a split is active, or
--                                   clearing a split of which a part is paid
--   invalid_split         POS14     no split, part outside 1..N, or a balance that cannot be split (0, or
--                                   smaller than N); detail: remaining_minor=<n>
--   invalid_amount        POS15     "pay the rest" amount below the whole remaining balance
--                                   (detail: remaining_minor=<n>), or an item payment of 0 (detail: zero_amount)
--   part_amount_changed   POS16     the displayed part amount differs from the server's (detail:
--                                   amount_minor=<n>, the current amount of that part), or the payment is for
--                                   an earlier split_seq (detail: stale_split; never applied to the new split)
--
-- Existing codes keep meaning. overpayment (POS04) still answers "above the remaining balance".

-- ============================================================ A. error codes
create or replace function private.pos_raise(p_code text, p_detail text default null) returns void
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
        when 'already_paid' then 'POS11'
        when 'part_already_paid' then 'POS12'
        when 'split_active' then 'POS13'
        when 'invalid_split' then 'POS14'
        when 'invalid_amount' then 'POS15'
        when 'part_amount_changed' then 'POS16'
        else 'POS99' end,
      hint = case p_code
        when 'stale_version' then 'This order changed, refreshed'
        when 'void_payment_first' then 'Void a payment first'
        when 'forbidden' then 'Not allowed for your role'
        when 'not_found' then 'Not found'
        when 'part_amount_changed' then 'The split changed, refreshed'
        else replace(p_code, '_', ' ') end,
      -- RAISE rejects a null option value
      detail = coalesce(p_detail, '');
end $$;

-- ============================================================ A. orders
alter table public.orders
  add column split_parts int,
  add column split_base_minor int,
  add column split_seq int not null default 0,
  add constraint orders_split_parts_valid check (split_parts between 2 and 20),
  add constraint orders_split_base_valid check (split_base_minor >= 0),
  add constraint orders_split_seq_valid check (split_seq >= 0),
  -- both set or both null; an active split always has a sequence number
  add constraint orders_split_fields check ((split_parts is null) = (split_base_minor is null) and (split_parts is null or split_seq >= 1));

-- ============================================================ A. payments
alter table public.payments
  add column tip_minor int not null default 0,
  add column kind text not null default 'amount',
  add column split_seq int,
  add column split_part int,
  add constraint payments_tip_valid check (tip_minor between 0 and 1000000),
  add constraint payments_kind_valid check (kind in ('amount', 'items', 'equal_part')),
  add constraint payments_split_seq_valid check (split_seq >= 1),
  add constraint payments_split_part_valid check (split_part between 1 and 20),
  -- split_seq and split_part are set exactly when the payment pays an equal part
  add constraint payments_split_fields check (
    (kind = 'equal_part') = (split_seq is not null) and (kind = 'equal_part') = (split_part is not null)
  );

-- Each part of a split is paid once (voiding the payment frees the part).
create unique index payments_one_per_part_idx on public.payments (tenant_id, order_id, split_seq, split_part)
  where kind = 'equal_part' and voided_at is null;

-- ============================================================ A. payment_lines
-- One row per line (and number of its units) that an `items` payment pays. A voided payment keeps its
-- rows; they stop counting because the payment is voided.
create table public.payment_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  payment_id uuid not null,
  order_line_id uuid not null,
  quantity int not null check (quantity > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, payment_id) references public.payments (tenant_id, id) on delete restrict,
  foreign key (tenant_id, order_line_id) references public.order_lines (tenant_id, id) on delete restrict,
  unique (payment_id, order_line_id)
);
create index payment_lines_payment_idx on public.payment_lines (tenant_id, payment_id);
create index payment_lines_order_line_idx on public.payment_lines (tenant_id, order_line_id);

create trigger set_updated_at before update on public.payment_lines for each row execute function private.set_updated_at();

revoke all on public.payment_lines from anon, authenticated;
grant select on public.payment_lines to authenticated;
alter table public.payment_lines enable row level security;
-- Members with the pos feature read the payments of open orders; once an order is closed or cancelled only
-- an owner or manager does (product decision "variant C", 2026-12-25). No insert/update/delete policies and
-- no grants: every write goes through pos_record_payment.
-- Definer helper: the answer must not depend on the caller's own read access to orders.
create function private.order_is_open(p_tenant_id uuid, p_order_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_member(p_tenant_id)
    and exists (select 1 from public.orders where tenant_id = p_tenant_id and id = p_order_id and status = 'open');
$$;
revoke all on function private.order_is_open(uuid, uuid) from public, anon;
grant execute on function private.order_is_open(uuid, uuid) to authenticated;

create policy payment_lines_select on public.payment_lines for select to authenticated
using (
  private.is_member(tenant_id) and (select private.tenant_has_feature(tenant_id, 'pos'))
  and (
    private.has_role(tenant_id, array['owner','manager']::public.tenant_role[])
    or private.order_is_open(tenant_id, (select p.order_id from public.payments p where p.tenant_id = payment_lines.tenant_id and p.id = payment_lines.payment_id))
  )
);

drop policy payments_select on public.payments;
create policy payments_select on public.payments for select to authenticated
using (
  private.is_member(tenant_id) and (select private.tenant_has_feature(tenant_id, 'pos'))
  and (
    private.has_role(tenant_id, array['owner','manager']::public.tenant_role[])
    or private.order_is_open(tenant_id, order_id)
  )
);

-- ============================================================ A. helpers
-- Units of a line covered by payments that are not voided.
create function private.order_line_paid_units(p_line_id uuid) returns int
language sql stable set search_path = '' as $$
  select coalesce(sum(pl.quantity), 0)::int
  from public.payment_lines pl
  join public.payments p on p.tenant_id = pl.tenant_id and p.id = pl.payment_id
  where pl.order_line_id = p_line_id and p.voided_at is null;
$$;

-- Number of parts of the order's current split that have a payment which is not voided.
create function private.order_split_paid_parts(p_order_id uuid) returns int
language sql stable set search_path = '' as $$
  select count(*)::int from public.payments p
  join public.orders o on o.tenant_id = p.tenant_id and o.id = p.order_id
  where p.order_id = p_order_id and o.split_parts is not null and p.kind = 'equal_part'
    and p.split_seq = o.split_seq and p.voided_at is null;
$$;

-- The current amount of an unpaid part: the unpaid parts share the remaining balance in part order and
-- the remainder goes one minor unit each to the first unpaid parts (amendment 4, AC 7). Null when the
-- order has no split or no unpaid part. Call it with the order row locked.
create function private.pos_split_part_amount(p_order_id uuid, p_part int) returns int
language plpgsql stable set search_path = '' as $$
declare
  v_order public.orders;
  v_remaining bigint;
  v_unpaid int;
  v_rank int;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or v_order.split_parts is null then return null; end if;
  v_remaining := private.order_total_minor(p_order_id) - private.order_paid_minor(p_order_id);
  select count(*)::int, (count(*) filter (where g <= p_part))::int into v_unpaid, v_rank
  from generate_series(1, v_order.split_parts) g
  where not exists (
    select 1 from public.payments p
    where p.tenant_id = v_order.tenant_id and p.order_id = v_order.id and p.kind = 'equal_part'
      and p.split_seq = v_order.split_seq and p.split_part = g and p.voided_at is null);
  if v_unpaid = 0 then return null; end if;
  return (v_remaining / v_unpaid + case when v_rank <= v_remaining % v_unpaid then 1 else 0 end)::int;
end $$;

-- The split clears itself when it cannot work any more (amendment 4, AC 10): unpaid parts remain but the
-- balance is 0 or smaller than their number, or every part is paid and the balance is above 0. The
-- caller bumps the order version in the same transaction.
create function private.pos_split_autoclear(p_order_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_order public.orders;
  v_remaining bigint;
  v_unpaid int;
begin
  select * into v_order from public.orders where id = p_order_id;
  if not found or v_order.split_parts is null then return; end if;
  v_remaining := private.order_total_minor(p_order_id) - private.order_paid_minor(p_order_id);
  v_unpaid := v_order.split_parts - private.order_split_paid_parts(p_order_id);
  if (v_unpaid > 0 and v_remaining < v_unpaid) or (v_unpaid = 0 and v_remaining > 0) then
    update public.orders set split_parts = null, split_base_minor = null where id = p_order_id;
  end if;
end $$;

revoke all on function private.order_line_paid_units(uuid), private.order_split_paid_parts(uuid),
  private.pos_split_part_amount(uuid, int), private.pos_split_autoclear(uuid) from public, anon, authenticated;

-- ============================================================ A. pos_record_payment
drop function public.pos_record_payment(uuid, uuid, int, text, uuid);

-- kind 'items':      p_lines = [{"order_line_id": uuid, "quantity": n}, ...]; the server computes the amount.
-- kind 'equal_part': p_split_seq, p_split_part and p_amount_minor (the amount the client displayed).
-- kind 'amount':     p_amount_minor, which must equal the whole remaining balance ("pay the rest").
-- The arguments of the other kinds must be null. A replayed client_key returns the original payment when
-- order, kind, method, tip and the kind's own payload match.
create function public.pos_record_payment(
  p_tenant_id uuid, p_order_id uuid, p_kind text, p_method text, p_tip_minor int, p_client_key uuid,
  p_lines jsonb default null, p_split_seq int default null, p_split_part int default null, p_amount_minor int default null)
returns public.payments language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_payment public.payments;
  v_remaining bigint;
  v_amount bigint := 0;
  v_tip int := coalesce(p_tip_minor, 0);
  v_line public.order_lines;
  v_item record;
  v_same boolean;
  v_constraint text;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[], 'pos');
  if p_kind is null or p_kind not in ('amount', 'items', 'equal_part') then perform private.pos_raise('invalid_input', 'kind'); end if;
  if p_method is null or p_method not in ('cash', 'card', 'other') then perform private.pos_raise('invalid_input', 'method'); end if;
  if v_tip not between 0 and 1000000 then perform private.pos_raise('invalid_input', 'tip'); end if;
  if p_client_key is null then perform private.pos_raise('invalid_input', 'client_key'); end if;

  -- the shape of each kind: its own arguments are set, the others are null
  if p_kind = 'items' then
    if p_split_seq is not null or p_split_part is not null or p_amount_minor is not null then
      perform private.pos_raise('invalid_input', 'amount');
    end if;
    if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 100
       or exists (
         select 1 from jsonb_array_elements(p_lines) e
         where jsonb_typeof(e) <> 'object'
            or coalesce(e ->> 'order_line_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            or jsonb_typeof(e -> 'quantity') <> 'number'
            or coalesce(e ->> 'quantity', '') !~ '^[1-9][0-9]?$') then
      perform private.pos_raise('invalid_input', 'lines');
    end if;
    if (select count(distinct (e ->> 'order_line_id')::uuid) from jsonb_array_elements(p_lines) e) <> jsonb_array_length(p_lines) then
      perform private.pos_raise('invalid_input', 'lines');
    end if;
  elsif p_kind = 'equal_part' then
    if p_lines is not null then perform private.pos_raise('invalid_input', 'lines'); end if;
    if p_split_seq is null or p_split_part is null then perform private.pos_raise('invalid_input', 'split'); end if;
    if p_amount_minor is null or p_amount_minor <= 0 then perform private.pos_raise('invalid_input', 'amount'); end if;
  else
    if p_lines is not null or p_split_seq is not null or p_split_part is not null then
      perform private.pos_raise('invalid_input', 'amount');
    end if;
    if p_amount_minor is null or p_amount_minor <= 0 then perform private.pos_raise('invalid_input', 'amount'); end if;
  end if;

  v_order := private.pos_lock_order(p_tenant_id, p_order_id);

  select * into v_payment from public.payments where tenant_id = p_tenant_id and client_key = p_client_key;
  if found then
    v_same := v_payment.order_id = v_order.id and v_payment.kind = p_kind and v_payment.method = p_method
      and v_payment.tip_minor = v_tip;
    if v_same then
      v_same := case p_kind
        when 'amount' then v_payment.amount_minor = p_amount_minor
        when 'equal_part' then v_payment.split_seq = p_split_seq and v_payment.split_part = p_split_part
        else (select count(*) from public.payment_lines where payment_id = v_payment.id) = jsonb_array_length(p_lines)
          and not exists (
            select 1 from jsonb_array_elements(p_lines) e
            left join public.payment_lines pl
              on pl.payment_id = v_payment.id and pl.order_line_id = (e ->> 'order_line_id')::uuid
            where pl.id is null or pl.quantity <> (e ->> 'quantity')::int)
        end;
    end if;
    if not v_same then perform private.pos_raise('idempotency_conflict'); end if;
    return v_payment;
  end if;

  if v_order.status <> 'open' then perform private.pos_raise('order_not_open', v_order.status); end if;
  v_remaining := private.order_total_minor(v_order.id) - private.order_paid_minor(v_order.id);

  if p_kind = 'equal_part' then
    -- A payment for an earlier split (the split was cleared, replaced or finished since the client loaded
    -- it) is never applied to the current one: the client refreshes and shows the new parts.
    if p_split_seq < v_order.split_seq then perform private.pos_raise('part_amount_changed', 'stale_split'); end if;
    if v_order.split_parts is null or p_split_seq <> v_order.split_seq or p_split_part not between 1 and v_order.split_parts then
      perform private.pos_raise('invalid_split');
    end if;
    if exists (select 1 from public.payments
               where tenant_id = v_order.tenant_id and order_id = v_order.id and kind = 'equal_part'
                 and split_seq = v_order.split_seq and split_part = p_split_part and voided_at is null) then
      perform private.pos_raise('part_already_paid');
    end if;
    v_amount := private.pos_split_part_amount(v_order.id, p_split_part);
    if v_amount is null or v_amount <= 0 then perform private.pos_raise('invalid_split', 'remaining_minor=' || greatest(v_remaining, 0)); end if;
    if v_amount <> p_amount_minor then perform private.pos_raise('part_amount_changed', 'amount_minor=' || v_amount); end if;
  else
    if v_order.split_parts is not null then perform private.pos_raise('split_active'); end if;
    if p_kind = 'items' then
      -- the order row is locked, so two devices cannot both take the same unpaid units
      for v_item in
        select (e ->> 'order_line_id')::uuid as line_id, (e ->> 'quantity')::int as qty
        from jsonb_array_elements(p_lines) e order by 1
      loop
        select * into v_line from public.order_lines
        where id = v_item.line_id and tenant_id = v_order.tenant_id and order_id = v_order.id;
        if not found then perform private.pos_raise('not_found', 'line'); end if;
        if v_line.status not in ('sent', 'preparing', 'ready', 'served') then
          perform private.pos_raise('invalid_transition', v_line.status);
        end if;
        if v_item.qty > v_line.quantity - private.order_line_paid_units(v_line.id) then
          perform private.pos_raise('already_paid');
        end if;
        v_amount := v_amount + v_item.qty::bigint * v_line.unit_price_minor;
      end loop;
      if v_amount <= 0 then perform private.pos_raise('invalid_amount', 'zero_amount'); end if;
      if v_amount > v_remaining then perform private.pos_raise('overpayment', 'remaining_minor=' || greatest(v_remaining, 0)); end if;
    else
      if p_amount_minor > v_remaining then perform private.pos_raise('overpayment', 'remaining_minor=' || greatest(v_remaining, 0)); end if;
      if p_amount_minor < v_remaining then perform private.pos_raise('invalid_amount', 'remaining_minor=' || v_remaining); end if;
      v_amount := p_amount_minor;
    end if;
  end if;

  begin
    insert into public.payments (tenant_id, order_id, amount_minor, tip_minor, kind, split_seq, split_part, method, client_key, created_by)
    values (v_order.tenant_id, v_order.id, v_amount, v_tip, p_kind,
            case when p_kind = 'equal_part' then p_split_seq end, case when p_kind = 'equal_part' then p_split_part end,
            p_method, p_client_key, (select auth.uid()))
    returning * into v_payment;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'payments_one_per_part_idx' then perform private.pos_raise('part_already_paid'); end if;
    -- the same key was used at the same moment on another order
    perform private.pos_raise('idempotency_conflict');
  end;

  if p_kind = 'items' then
    insert into public.payment_lines (tenant_id, payment_id, order_line_id, quantity)
    select v_order.tenant_id, v_payment.id, (e ->> 'order_line_id')::uuid, (e ->> 'quantity')::int
    from jsonb_array_elements(p_lines) e;
  end if;
  -- the split may be finished now (every part paid, a balance left): it clears in this transaction
  perform private.pos_split_autoclear(v_order.id);
  perform private.pos_bump_version(v_order.id);
  return v_payment;
end $$;

-- ============================================================ A. split functions
-- Split the remaining balance into p_parts equal parts. Replaces an active split only while none of its
-- parts is paid. Stores split_parts, split_base_minor (what was split) and a new split_seq.
create function public.pos_set_split(p_tenant_id uuid, p_order_id uuid, p_parts int, p_expected_version int)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_remaining bigint;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[], 'pos');
  if p_parts is null or p_parts not between 2 and 20 then perform private.pos_raise('invalid_input', 'parts'); end if;
  v_order := private.pos_lock_open_order(p_tenant_id, p_order_id);
  if p_expected_version is distinct from v_order.version then perform private.pos_raise('stale_version'); end if;
  if v_order.split_parts is not null and private.order_split_paid_parts(v_order.id) > 0 then
    perform private.pos_raise('split_active', 'part_paid');
  end if;
  v_remaining := private.order_total_minor(v_order.id) - private.order_paid_minor(v_order.id);
  if v_remaining <= 0 or v_remaining < p_parts then
    perform private.pos_raise('invalid_split', 'remaining_minor=' || greatest(v_remaining, 0));
  end if;
  update public.orders
  set split_parts = p_parts, split_base_minor = v_remaining, split_seq = split_seq + 1, version = version + 1
  where id = v_order.id returning * into v_order;
  return v_order;
end $$;

-- Remove the split. Allowed only while no part of it is paid. No split: returns the order unchanged.
create function public.pos_clear_split(p_tenant_id uuid, p_order_id uuid, p_expected_version int)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare v_order public.orders;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[], 'pos');
  v_order := private.pos_lock_open_order(p_tenant_id, p_order_id);
  if p_expected_version is distinct from v_order.version then perform private.pos_raise('stale_version'); end if;
  if v_order.split_parts is null then return v_order; end if;
  if private.order_split_paid_parts(v_order.id) > 0 then perform private.pos_raise('split_active', 'part_paid'); end if;
  update public.orders set split_parts = null, split_base_minor = null, version = version + 1
  where id = v_order.id returning * into v_order;
  return v_order;
end $$;

-- ============================================================ A. functions that change the balance
-- Send: the total grows, so the split may have to clear itself (AC 10).
create or replace function public.pos_send_order(p_tenant_id uuid, p_order_id uuid, p_expected_version int)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_batch int;
  v_count int;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[], 'pos');
  v_order := private.pos_lock_open_order(p_tenant_id, p_order_id);
  if p_expected_version is distinct from v_order.version then perform private.pos_raise('stale_version'); end if;

  select coalesce(max(send_batch), 0) + 1 into v_batch from public.order_lines where order_id = v_order.id;
  update public.order_lines set status = 'sent', send_batch = v_batch, sent_at = now()
  where order_id = v_order.id and tenant_id = v_order.tenant_id and status = 'draft';
  get diagnostics v_count = row_count;
  if v_count = 0 then perform private.pos_raise('invalid_transition', 'no_drafts'); end if;
  perform private.pos_split_autoclear(v_order.id);
  return private.pos_bump_version(v_order.id);
end $$;

-- Void a sent, preparing or ready line (owner, manager). Rejected while any of its units is paid by a
-- payment that is not voided. After other payments, only if the new total stays at or above the amount paid.
create or replace function public.pos_void_line(p_tenant_id uuid, p_line_id uuid, p_reason text)
returns public.order_lines language plpgsql security definer set search_path = '' as $$
declare
  v_order_id uuid;
  v_line public.order_lines;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager']::public.tenant_role[], 'pos');
  if length(v_reason) not between 1 and 200 then perform private.pos_raise('invalid_input', 'reason'); end if;

  select order_id into v_order_id from public.order_lines where id = p_line_id and tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  perform private.pos_lock_open_order(p_tenant_id, v_order_id);
  select * into v_line from public.order_lines where id = p_line_id and tenant_id = p_tenant_id for update;
  if not found then perform private.pos_raise('not_found'); end if;
  if v_line.status not in ('sent', 'preparing', 'ready') then
    perform private.pos_raise('invalid_transition', v_line.status);
  end if;

  if private.order_line_paid_units(v_line.id) > 0 then
    perform private.pos_raise('void_payment_first', 'paid_units');
  end if;
  if private.order_paid_minor(v_order_id) >
     private.order_total_minor(v_order_id) - v_line.quantity::bigint * v_line.unit_price_minor then
    perform private.pos_raise('void_payment_first');
  end if;

  update public.order_lines
  set status = 'voided', voided_at = now(), voided_by = (select auth.uid()), void_reason = v_reason
  where id = v_line.id
  returning * into v_line;
  perform private.pos_split_autoclear(v_order_id);
  perform private.pos_bump_version(v_order_id);
  return v_line;
end $$;

-- Void a payment before the order is closed (owner, manager). Its payment_lines stop counting (the
-- payment is voided), its part is open again and its tip is voided with it. A part of an earlier split
-- reopens nothing: the balance just rises.
create or replace function public.pos_void_payment(p_tenant_id uuid, p_payment_id uuid, p_reason text)
returns public.payments language plpgsql security definer set search_path = '' as $$
declare
  v_order_id uuid;
  v_payment public.payments;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager']::public.tenant_role[], 'pos');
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
  perform private.pos_split_autoclear(v_order_id);
  perform private.pos_bump_version(v_order_id);
  return v_payment;
end $$;

-- ============================================================ A. execute privileges
revoke all on function public.pos_record_payment(uuid, uuid, text, text, int, uuid, jsonb, int, int, int) from public, anon;
revoke all on function public.pos_set_split(uuid, uuid, int, int) from public, anon;
revoke all on function public.pos_clear_split(uuid, uuid, int) from public, anon;
grant execute on function public.pos_record_payment(uuid, uuid, text, text, int, uuid, jsonb, int, int, int) to authenticated;
grant execute on function public.pos_set_split(uuid, uuid, int, int) to authenticated;
grant execute on function public.pos_clear_split(uuid, uuid, int) to authenticated;

-- ============================================================ A. Realtime whitelists
-- orders + split_parts, split_seq; payments + kind, split_part. Still no amounts (and no tips).
create or replace function private.pos_broadcast() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_keys text[] := case tg_table_name
    when 'orders' then array['id','table_id','number','status','version','bill_requested_at','opened_at','closed_at','updated_at','split_parts','split_seq']
    when 'order_lines' then array['id','order_id','station','status','send_batch','sent_at','ready_at','served_at','bumped_at','voided_at','updated_at']
    else array['id','order_id','created_at','voided_at','updated_at','kind','split_part'] end;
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

-- ============================================================ B. money format (spec 009a)
alter table public.tenants
  add column currency text not null default 'RON',
  add column currency_symbol text not null default 'lei',
  add column symbol_position text not null default 'suffix',
  add column symbol_space boolean not null default true,
  add column decimal_separator text not null default ',',
  add column thousands_separator text not null default '.',
  add constraint tenants_currency_valid check (currency ~ '^[A-Z]{3}$'),
  add constraint tenants_currency_symbol_valid check (char_length(currency_symbol) between 1 and 8 and btrim(currency_symbol) <> ''),
  add constraint tenants_symbol_position_valid check (symbol_position in ('prefix', 'suffix')),
  add constraint tenants_decimal_separator_valid check (decimal_separator in (',', '.')),
  -- a dot, a comma, a non-breaking space (U+00A0) or nothing
  add constraint tenants_thousands_separator_valid check (thousands_separator in ('.', ',', E'\u00a0', '')),
  add constraint tenants_separators_differ check (decimal_separator <> thousands_separator);

-- The public pages show prices, so the format is world-readable (like the other public tenant columns).
-- There is no update grant: the currency is written by a platform admin function (009b), the display
-- fields by an owner/manager function (phase 6). Until then only migrations and the seed write them.
grant select (currency, currency_symbol, symbol_position, symbol_space, decimal_separator, thousands_separator)
  on public.tenants to anon, authenticated;

-- Every tenant starts on RON, so existing menu items must be RON too (the trigger below would otherwise
-- make them impossible to order). Fail the migration loudly instead of locking a real menu.
do $$
begin
  if exists (select 1 from public.menu_items where currency <> 'RON') then
    raise exception 'menu_items in a currency other than RON exist: set tenants.currency for those tenants first';
  end if;
end $$;

-- Managers can no longer change a menu item's currency (insert stays, the trigger checks it).
revoke update (currency) on public.menu_items from authenticated;

-- The currency of an item or a line always equals the tenant's. Runs on insert and when `currency` is in
-- the SET list; updates that do not touch it (status, bumped_at...) never reach it, so old lines in
-- another currency stay updatable. Definer: it reads the tenant's own row whoever the caller is.
create function private.enforce_tenant_currency() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_currency text;
begin
  select currency into v_currency from public.tenants where id = new.tenant_id;
  -- an unknown tenant is left to the foreign key
  if v_currency is not null and new.currency is distinct from v_currency then
    raise exception 'currency_mismatch' using errcode = '23514', hint = 'currency mismatch', detail = 'expected=' || v_currency;
  end if;
  return new;
end $$;
revoke all on function private.enforce_tenant_currency() from public, anon, authenticated;

create trigger enforce_tenant_currency before insert or update of currency on public.menu_items
  for each row execute function private.enforce_tenant_currency();
create trigger enforce_tenant_currency before insert or update of currency on public.order_lines
  for each row execute function private.enforce_tenant_currency();

-- ============================================================ C. demo reset
-- Same function as in 20261226000000, extended for the new tenant data (spec 013 AC 6): payment_lines go
-- before payments (restrict foreign key); the orders, and with them their split columns, are deleted; the
-- money format is restored (the tenant first, then the menu items, so the currency trigger accepts them).
create or replace function private.reset_demo_tenant(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

  delete from public.payment_lines where tenant_id = p_tenant_id;
  delete from public.payments where tenant_id = p_tenant_id;
  delete from public.order_lines where tenant_id = p_tenant_id;
  delete from public.orders where tenant_id = p_tenant_id;
  -- Every order is gone, so order numbers start again at 1 (pos_open_order recreates a missing row).
  update private.order_counters set last_number = 0 where tenant_id = p_tenant_id;
  delete from private.demo_plan_changes where tenant_id = p_tenant_id;

  update public.tenants
  set plan_code = 'full', currency = 'RON', currency_symbol = 'lei', symbol_position = 'suffix',
      symbol_space = true, decimal_separator = ',', thousands_separator = '.'
  where id = p_tenant_id;
  update public.menu_items set currency = 'RON' where tenant_id = p_tenant_id and currency <> 'RON';
  update public.menu_items set available = true where tenant_id = p_tenant_id and not available;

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
  update auth.users u
  set encrypted_password = extensions.crypt('Password@123!', extensions.gen_salt('bf'))
  where u.id in (select m.user_id from public.tenant_members m where m.tenant_id = p_tenant_id)
    -- only the fixed seeded demo accounts (supabase/seed.sql): never a member added later
    -- (seeding a new demo user: its id must match this pattern, or its password is not restored)
    and u.id::text ~ '^11111111-0000-0000-0000-0000000000[0-9a-f]{2}$'
    -- never touch a user who also belongs to a real tenant (their password is not a demo password)
    and not exists (
      select 1 from public.tenant_members m2
      join public.tenants t2 on t2.id = m2.tenant_id
      where m2.user_id = u.id and not t2.is_demo);
end $$;
revoke all on function private.reset_demo_tenant(uuid) from public, anon, authenticated;
grant execute on function private.reset_demo_tenant(uuid) to service_role;
