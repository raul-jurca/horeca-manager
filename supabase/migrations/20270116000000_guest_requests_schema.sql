-- Spec 008 (guest requests, part 008a), migration 1 of 4: the schema.
--
--   A. private.gr_raise (GR001-GR007) and the small helpers: the table-code generator, private.guest_request_state (AC 20),
--      private.gr_persist_stale, private.tenant_open_at (AC 9).
--   B. public.table_codes (AC 1-3): one random 128-bit token per dining table, created by a trigger (and a backfill),
--      readable by owner and manager only. Nobody writes it directly: the trigger and manage_replace_table_code do.
--   C. public.guest_requests (AC 11-13, 20; Data): the guest's calls, bill requests and extras. Members read it without
--      `secret_hash` (a column grant), nobody writes it but the definer functions of migrations 2 and 3.
--   D. Realtime: the private topic tenant:<id>:requests (AC 24), policy as `:queue` and a broadcast trigger that sends
--      ids and status only.
--   E. The activity log learns `table_code_replaced` (AC 5): the check constraint, the group and a statement trigger on
--      table_codes, written like every other source of tenant_activity (muted while seeding, actor of the caller).
--
-- Notes
--   * Expiry is computed, never scheduled: an open request is expired 30 minutes after it was made, a taken one is done
--     60 minutes after it was taken (AC 20). Readers apply private.guest_request_state, writers persist the stale rows
--     of their table first.
--   * secret_hash is the SHA-256 of the guest's device secret and exists only while the request is open (check).
--   * A bill request stores the order it is about. The foreign key sets only order_id to null on delete.

-- ============================================================ A. helpers
create function private.gr_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'not_found' then 'GR001'
        when 'closed' then 'GR002'
        when 'no_open_order' then 'GR003'
        when 'already_taken' then 'GR004'
        when 'not_cancellable' then 'GR005'
        when 'limit_reached' then 'GR006'
        when 'invalid_assignee' then 'GR007'
        else 'GR099' end,
      hint = case p_code
        when 'not_found' then 'This code no longer works'
        when 'closed' then 'We are closed now'
        when 'no_open_order' then 'There is no open bill for this table yet'
        when 'already_taken' then 'Someone else already took this request'
        when 'not_cancellable' then 'This request can no longer be cancelled'
        when 'limit_reached' then 'Too many requests, please ask a member of staff'
        when 'invalid_assignee' then 'Choose an active owner, manager or waiter of this restaurant'
        when 'forbidden' then 'Not allowed for your role'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.gr_raise(text, text) from public, anon, authenticated;

-- 128 random bits as 22 base64url characters (AC 1).
create function private.gr_new_token() returns text
language sql volatile set search_path = '' as $$
  select rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '=');
$$;
revoke all on function private.gr_new_token() from public, anon, authenticated;

-- The effective state of a request at p_now (AC 20): an open one is expired 30 minutes after it was made, a taken one is
-- done 60 minutes after it was taken. The numbers are GUEST_REQUEST_OPEN_EXPIRY_MINUTES and
-- GUEST_REQUEST_TAKEN_EXPIRY_MINUTES in packages/shared. Pure: no table is read.
create function private.guest_request_state(p_status text, p_created_at timestamptz, p_taken_at timestamptz, p_now timestamptz)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_status = 'open' and p_created_at + interval '30 minutes' <= p_now then 'expired'
    when p_status = 'taken' and p_taken_at + interval '60 minutes' <= p_now then 'done'
    else p_status end;
$$;
revoke all on function private.guest_request_state(text, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;

-- Extras: one to four distinct items of the fixed list (AC 6, 8). Used by the table check and the create function.
create function private.gr_extras_ok(p_extras text[]) returns boolean
language sql immutable set search_path = '' as $$
  select p_extras is not null
    and cardinality(p_extras) between 1 and 4
    and p_extras <@ array['water', 'cutlery', 'napkins', 'high_chair']
    and cardinality(p_extras) = (select count(distinct e) from unnest(p_extras) e);
$$;
revoke all on function private.gr_extras_ok(text[]) from public, anon, authenticated;

-- Is the restaurant open at p_at (AC 9)? The same rule as the public page's "Open now": the tenant's time zone, spans that
-- cross midnight, the period end of private.hours_period_end. A tenant with no opening_hours rows counts as open. The demo
-- exemption and the seated-table exemption are not part of it: callers add them (private.gr_accepting).
create function private.tenant_open_at(p_tenant_id uuid, p_at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select not exists (select 1 from public.opening_hours h where h.tenant_id = p_tenant_id)
      or coalesce(private.hours_period_end(p_tenant_id, p_at) > p_at, true);  -- null = the period never ends
$$;
revoke all on function private.tenant_open_at(uuid, timestamptz) from public, anon, authenticated;

-- ============================================================ B. table_codes
create table public.table_codes (
  table_id uuid primary key,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- stored plainly: the manager prints it again (AC 1)
  token text not null default private.gr_new_token() unique check (token ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now(),
  -- the last replacement only; there is no token history (AC 5)
  replaced_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (tenant_id, table_id),
  foreign key (tenant_id, table_id) references public.dining_tables (tenant_id, id) on delete cascade
);
create trigger set_updated_at before update on public.table_codes
  for each row execute function private.set_updated_at();

-- A table gets its code when it is created (AC 1). The trigger is a definer: no client may insert a code.
create function private.gr_table_code_ins() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.table_codes (table_id, tenant_id) values (new.id, new.tenant_id);
  return null;
end $$;
revoke all on function private.gr_table_code_ins() from public, anon, authenticated;
create trigger gr_table_code after insert on public.dining_tables
  for each row execute function private.gr_table_code_ins();

-- every table that exists gets one (archived ones too: unarchiving is not a thing, but a code costs nothing)
insert into public.table_codes (table_id, tenant_id)
select t.id, t.tenant_id from public.dining_tables t on conflict do nothing;

revoke all on public.table_codes from anon, authenticated, service_role;
grant select on public.table_codes to authenticated;
alter table public.table_codes enable row level security;
-- Select only, owner and manager (AC 3), while the plan has `guest_requests`.
create policy table_codes_select on public.table_codes for select to authenticated
using (private.has_role(tenant_id, array['owner', 'manager']::public.tenant_role[])
  and (select private.tenant_has_feature(tenant_id, 'guest_requests')));

-- ============================================================ C. guest_requests
create table public.guest_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  table_id uuid not null,
  -- the order a bill request is about; null for the other kinds, and after the order is deleted
  order_id uuid,
  kind text not null check (kind in ('call', 'bill', 'extras')),
  extras text[] not null default '{}',
  payment text check (payment in ('card', 'cash')),
  separate boolean,
  -- did this bill request set orders.bill_requested_at (AC 13)? A cancel clears the flag only then.
  set_bill_flag boolean not null default false,
  status text not null default 'open' check (status in ('open', 'taken', 'done', 'cancelled', 'expired')),
  -- null after the user is deleted, and for what the system closed
  taken_by uuid references auth.users (id) on delete set null,
  assigned_to uuid references auth.users (id) on delete set null,
  resolved_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  taken_at timestamptz,
  resolved_at timestamptz,
  -- sha256 of the device secret; only while the request is open (AC 11, 30)
  secret_hash bytea check (octet_length(secret_hash) = 32),
  version int not null default 1,
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, table_id) references public.dining_tables (tenant_id, id) on delete cascade,
  foreign key (tenant_id, order_id) references public.orders (tenant_id, id) on delete set null (order_id),
  constraint guest_requests_extras_shape check ((kind = 'extras') = (cardinality(extras) > 0)),
  constraint guest_requests_extras_valid check (kind <> 'extras' or private.gr_extras_ok(extras)),
  constraint guest_requests_bill_shape check (
    (kind = 'bill') = (payment is not null) and (kind = 'bill') = (separate is not null)),
  constraint guest_requests_bill_only check ((kind = 'bill' or order_id is null) and (kind = 'bill' or not set_bill_flag)),
  constraint guest_requests_taken_has_time check (status <> 'taken' or taken_at is not null),
  constraint guest_requests_open_not_taken check (status <> 'open' or (taken_at is null and taken_by is null)),
  constraint guest_requests_resolved_matches_status check ((status in ('done', 'cancelled', 'expired')) = (resolved_at is not null)),
  constraint guest_requests_secret_only_open check (status = 'open' or secret_hash is null)
);
-- AC 12 (Data): one open or taken call and bill request per table, one open extras request per table.
create unique index guest_requests_one_call_bill_idx on public.guest_requests (tenant_id, table_id, kind)
  where kind in ('call', 'bill') and status in ('open', 'taken');
create unique index guest_requests_one_extras_idx on public.guest_requests (tenant_id, table_id)
  where kind = 'extras' and status = 'open';
-- the 300-per-hour tenant cap counts inserts (AC 14)
create index guest_requests_tenant_created_idx on public.guest_requests (tenant_id, created_at);
-- the inbox, the stale-row sweep and the order-end trigger read what is still live
create index guest_requests_live_idx on public.guest_requests (tenant_id, table_id, created_at)
  where status in ('open', 'taken');
-- "resolved today" and the 30-day prune
create index guest_requests_resolved_idx on public.guest_requests (tenant_id, resolved_at) where resolved_at is not null;
create index guest_requests_order_idx on public.guest_requests (tenant_id, order_id) where order_id is not null;
create trigger set_updated_at before update on public.guest_requests
  for each row execute function private.set_updated_at();

-- Never secret_hash: a column grant, so `select *` is refused and a listed select never sees it.
revoke all on public.guest_requests from anon, authenticated, service_role;
grant select (id, tenant_id, table_id, order_id, kind, extras, payment, separate, set_bill_flag, status, taken_by, assigned_to,
              resolved_by, created_at, taken_at, resolved_at, version, updated_at)
  on public.guest_requests to authenticated;
alter table public.guest_requests enable row level security;
-- Select only: owner, manager and waiter, while the plan has `guest_requests` (AC 27, 29).
create policy guest_requests_select on public.guest_requests for select to authenticated
using (private.has_role(tenant_id, array['owner', 'manager', 'waiter']::public.tenant_role[])
  and (select private.tenant_has_feature(tenant_id, 'guest_requests')));

-- Stale rows of a tenant (and a table), persisted with the moment they logically ended (AC 20). Callers hold the lock of
-- their table (or, for the nightly prune, none: every row it touches is already past its end). Null = all.
create function private.gr_persist_stale(p_tenant_id uuid, p_table_id uuid default null) returns void
language sql set search_path = '' as $$
  update public.guest_requests r
  set status = case r.status when 'open' then 'expired' else 'done' end,
      resolved_at = case r.status when 'open' then r.created_at + interval '30 minutes' else r.taken_at + interval '60 minutes' end,
      resolved_by = null, secret_hash = null, version = r.version + 1
  where r.status in ('open', 'taken')
    and (p_tenant_id is null or r.tenant_id = p_tenant_id)
    and (p_table_id is null or r.table_id = p_table_id)
    and private.guest_request_state(r.status, r.created_at, r.taken_at, now()) <> r.status;
$$;
revoke all on function private.gr_persist_stale(uuid, uuid) from public, anon, authenticated;

-- Close the live requests of a table as done: the order ended, or a waiter cleared Bill (AC 13, 13a). p_kinds null = all
-- three kinds. Stale rows are persisted first, so an expired one is not turned into a done one.
create function private.gr_close_table(p_tenant_id uuid, p_table_id uuid, p_kinds text[], p_by uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform private.gr_persist_stale(p_tenant_id, p_table_id);
  update public.guest_requests r
  set status = 'done', resolved_at = now(), resolved_by = p_by, secret_hash = null, version = r.version + 1
  where r.tenant_id = p_tenant_id and r.table_id = p_table_id and r.status in ('open', 'taken')
    and (p_kinds is null or r.kind = any (p_kinds));
end $$;
revoke all on function private.gr_close_table(uuid, uuid, text[], uuid) from public, anon, authenticated;

-- ============================================================ D. Realtime: tenant:<id>:requests
-- ids and status only: never the extras, a name or the payment (AC 24). realtime.send is not security definer, so the
-- trigger function is.
create function private.gr_notify() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send(
    jsonb_build_object('id', new.id, 'status', new.status, 'table_id', new.table_id),
    'requests', 'tenant:' || new.tenant_id::text || ':requests', true);
  return null;
end $$;
revoke all on function private.gr_notify() from public, anon, authenticated;
create trigger gr_notify after insert or update on public.guest_requests
  for each row execute function private.gr_notify();

-- The policy of 20270110000000 plus :requests: owner, manager and waiter, while the plan has `guest_requests`. Still no
-- insert policy: clients cannot publish.
drop policy tenant_channel_read on realtime.messages;
create policy tenant_channel_read on realtime.messages for select to authenticated
using (
  extension = 'broadcast'
  and topic = (select realtime.topic())
  and case
    when (select realtime.topic()) ~ '^tenant:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:orders$'
      then private.is_member(substring((select realtime.topic()) from 8 for 36)::uuid)
        and ((select private.tenant_has_feature(substring((select realtime.topic()) from 8 for 36)::uuid, 'pos'))
          or (select private.tenant_has_feature(substring((select realtime.topic()) from 8 for 36)::uuid, 'kds')))
    when (select realtime.topic()) ~ '^tenant:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:plan$'
      then private.is_member(substring((select realtime.topic()) from 8 for 36)::uuid)
    when (select realtime.topic()) ~ '^tenant:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:tables$'
      then private.is_member(substring((select realtime.topic()) from 8 for 36)::uuid)
    when (select realtime.topic()) ~ '^tenant:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:reservations$'
      then private.has_role(substring((select realtime.topic()) from 8 for 36)::uuid,
             array['owner','manager','host','waiter']::public.tenant_role[])
        and (select private.tenant_has_feature(substring((select realtime.topic()) from 8 for 36)::uuid, 'reservations'))
    when (select realtime.topic()) ~ '^tenant:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:queue$'
      then private.has_role(substring((select realtime.topic()) from 8 for 36)::uuid,
             array['owner','manager','host','waiter']::public.tenant_role[])
        and (select private.tenant_has_feature(substring((select realtime.topic()) from 8 for 36)::uuid, 'queue'))
    when (select realtime.topic()) ~ '^tenant:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:requests$'
      then private.has_role(substring((select realtime.topic()) from 8 for 36)::uuid,
             array['owner','manager','waiter']::public.tenant_role[])
        and (select private.tenant_has_feature(substring((select realtime.topic()) from 8 for 36)::uuid, 'guest_requests'))
    else false
  end
);

-- ============================================================ E. the activity log: table_code_replaced
alter table public.tenant_activity drop constraint tenant_activity_action_check;
alter table public.tenant_activity add constraint tenant_activity_action_check check (action in (
  'order_opened', 'guests_changed', 'bill_requested', 'bill_request_cleared', 'split_set', 'split_cleared',
  'order_closed', 'order_cancelled', 'order_moved',
  'lines_added', 'line_changed', 'line_removed', 'lines_sent', 'lines_status', 'ticket_bumped', 'ticket_recalled',
  'line_voided',
  'payment_recorded', 'payment_voided',
  'table_created', 'table_renamed', 'table_moved', 'table_resized', 'seats_changed', 'table_archived', 'table_deleted',
  'table_code_replaced',
  'area_created', 'area_renamed', 'area_resized', 'area_deleted',
  'element_added', 'element_moved', 'element_removed'));

-- The 006f filter groups (20270112000100) with the new action in `tables`: there is no separate Manage group in the
-- log's filters, and a table's code belongs with the table.
create or replace function private.activity_group_actions(p_group text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_group
    when 'orders' then array['order_opened', 'guests_changed', 'bill_requested', 'bill_request_cleared', 'split_set',
                             'split_cleared', 'order_closed', 'order_cancelled', 'order_moved']
    when 'lines' then array['lines_added', 'line_changed', 'line_removed', 'lines_sent', 'line_voided']
    when 'kitchen' then array['lines_status', 'ticket_bumped', 'ticket_recalled']
    when 'payments' then array['payment_recorded', 'payment_voided']
    when 'tables' then array['table_created', 'table_renamed', 'table_moved', 'table_resized', 'seats_changed',
                             'table_archived', 'table_deleted', 'table_code_replaced', 'area_created', 'area_renamed',
                             'area_resized', 'area_deleted', 'element_added', 'element_moved', 'element_removed']
  end;
$$;

-- One event per replaced token. Details: the label only, never the token (AC 5). A statement trigger like the other
-- sources; transition tables cannot have a column list, so the function compares the tokens itself.
create function private.activity_table_codes_upd() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.activity_muted() then return null; end if;
  with ev as (
    select n.tenant_id, n.table_id, d.label
    from new_rows n
    join old_rows o on o.table_id = n.table_id and o.token <> n.token
    join public.dining_tables d on d.tenant_id = n.tenant_id and d.id = n.table_id),
  actors as materialized (
    select t.tenant_id, a.* from (select distinct tenant_id from ev) t cross join lateral private.activity_actor(t.tenant_id) a)
  insert into public.tenant_activity (tenant_id, actor_user_id, actor_kind, actor_role, actor_name, action, entity,
    table_id, entity_id, table_label, summary)
  select e.tenant_id, a.user_id, a.kind, a.role, a.name, 'table_code_replaced', 'table', e.table_id, e.table_id, e.label,
         jsonb_build_object('label', e.label)
  from ev e join actors a on a.tenant_id = e.tenant_id;
  return null;
end $$;
revoke all on function private.activity_table_codes_upd() from public, anon, authenticated;
create trigger activity_log_upd after update on public.table_codes
  referencing old table as old_rows new table as new_rows for each statement execute function private.activity_table_codes_upd();

revoke truncate on public.table_codes, public.guest_requests from public, anon, authenticated, service_role;
