-- Spec 007 (phase 11), part 007a, migration 3 of 3: pos_open_order takes an optional client key (AC 34).
--
-- The offline queue replays "open this table" after the connection is back. The key makes the replay safe:
--   * the same key again returns the order that key created (a replay);
--   * a different open order on the table raises POS17 (table_opened_elsewhere), with that order's id as the detail:
--     the item is never joined to another device's order silently;
--   * the same key on another table is POS07 (idempotency_conflict);
--   * no key keeps today's behaviour: the table's open order is returned.
-- The new parameter changes the signature, so the old function is dropped. Callers with three arguments
-- (reservation_arrived, queue_seat) resolve to this one through the default.

-- pos_raise (from 20261227000000_split_payments_money_format.sql) plus table_opened_elsewhere -> POS17.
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
        when 'table_opened_elsewhere' then 'POS17'
        else 'POS99' end,
      hint = case p_code
        when 'stale_version' then 'This order changed, refreshed'
        when 'void_payment_first' then 'Void a payment first'
        when 'forbidden' then 'Not allowed for your role'
        when 'not_found' then 'Not found'
        when 'part_amount_changed' then 'The split changed, refreshed'
        when 'table_opened_elsewhere' then 'This table was opened on another device'
        else replace(p_code, '_', ' ') end,
      -- RAISE rejects a null option value
      detail = coalesce(p_detail, '');
end $$;

drop function public.pos_open_order(uuid, uuid, int);
-- from 20270110000200_manage_tables_exclusions.sql, plus p_client_key
create function public.pos_open_order(p_tenant_id uuid, p_table_id uuid, p_guest_count int default null, p_client_key uuid default null)
returns public.orders language plpgsql security definer set search_path = '' as $$
declare
  v_table public.dining_tables;
  v_order public.orders;
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  if p_guest_count is not null and p_guest_count not between 1 and 99 then
    perform private.pos_raise('invalid_input', 'guest_count');
  end if;

  -- Serialize openers of this tenant: create the counter row if missing, and hold its lock until the
  -- end of the transaction. A second opener of the same table waits here, then finds the first
  -- one's order below and returns it without taking a number.
  insert into private.order_counters (tenant_id, last_number) values (p_tenant_id, 0)
  on conflict (tenant_id) do update set last_number = private.order_counters.last_number;

  -- A replayed key returns its order (on the same table), whatever the order's status now is.
  if p_client_key is not null then
    select * into v_order from public.orders where tenant_id = p_tenant_id and client_key = p_client_key;
    if found then
      if v_order.table_id is distinct from p_table_id then perform private.pos_raise('idempotency_conflict'); end if;
      return v_order;
    end if;
  end if;

  -- Read the table only now, under the counter lock: manage_delete_table archives or deletes a table holding this lock
  -- (as queue_seat and the reservation writers do first), so an opener that waited here sees what it committed.
  select * into v_table from public.dining_tables where id = p_table_id and tenant_id = p_tenant_id;
  if not found then perform private.pos_raise('not_found'); end if;
  -- spec 003 amendment 6 AC 2: an archived table cannot take an order (past orders on it stay readable)
  if v_table.archived_at is not null then perform private.pos_raise('not_found', 'archived'); end if;

  for i in 1..3 loop
    select * into v_order from public.orders
    where tenant_id = v_table.tenant_id and table_id = v_table.id and status = 'open';
    if found then
      if p_client_key is null then return v_order; end if;
      -- another open order is on the table: never join it silently (the detail is its id)
      perform private.pos_raise('table_opened_elsewhere', v_order.id::text);
    end if;

    insert into public.orders (tenant_id, table_id, guest_count, opened_by, client_key)
    values (v_table.tenant_id, v_table.id, coalesce(p_guest_count, least(v_table.seats, 99)), (select auth.uid()), p_client_key)
    on conflict (tenant_id, table_id) where status = 'open' do nothing
    returning * into v_order;
    if found then return v_order; end if;
  end loop;
  perform private.pos_raise('not_found');
end $$;
revoke all on function public.pos_open_order(uuid, uuid, int, uuid) from public, anon, authenticated, service_role;
grant execute on function public.pos_open_order(uuid, uuid, int, uuid) to authenticated;
