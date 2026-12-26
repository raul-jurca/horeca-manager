-- Spec 008 (guest requests, part 008a), migration 2 of 4: the guest functions.
--
--   guest_request_create(slug, token, kind, extras, payment, separate)   service_role only (AC 15)
--   guest_request_cancel(slug, token, request_id, secret)                service_role only (AC 15)
--   guest_request_status(slug, token)                                    anon and authenticated, stable, writes nothing
--
-- Every lookup matches the token and the slug together; an unknown token, a replaced one, another restaurant's, an
-- archived or deleted table and an unknown slug are all GR001 (AC 1). A deactivated restaurant raises QU010
-- (tenant_deactivated, the existing tenant error of the guest-facing functions) and a plan without `guest_requests` PL001
-- (AC 29), except in guest_request_status, which reports the missing feature so the page can say "Ask a member of staff".
--
-- ERRORS
--   22023 invalid_input (kind, extras, payment), GR001 not_found, GR002 closed, GR003 no_open_order (bill only),
--   GR005 not_cancellable (cancel: wrong secret, unknown request, not open any more), GR006 limit_reached (300 new
--   requests per restaurant per hour), QU010 tenant_deactivated, PL001 feature_not_in_plan (detail guest_requests).
--
-- LOCK ORDER (AC 28), the same in create and cancel and in every staff path: the dining_tables row, then the open
-- order, then the request rows. The order triggers and pos_set_bill_requested take order, then requests.

-- ============================================================ helpers
-- The table a token names (and its tenant), or GR001.
create function private.gr_resolve(p_slug text, p_token text) returns table (tenant_id uuid, table_id uuid)
language plpgsql stable set search_path = '' as $$
begin
  return query
  select t.id, c.table_id
  from public.tenants t
  join public.table_codes c on c.tenant_id = t.id and c.token = p_token
  join public.dining_tables d on d.tenant_id = c.tenant_id and d.id = c.table_id and d.archived_at is null
  where t.slug = p_slug;
  if not found then perform private.gr_raise('not_found'); end if;
end $$;
revoke all on function private.gr_resolve(text, text) from public, anon, authenticated;

-- The two checks of every guest write (AC 29).
create function private.gr_check_tenant(p_tenant_id uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not private.tenant_is_active(p_tenant_id) then perform private.qu_raise('tenant_deactivated'); end if;
  if not private.tenant_has_feature(p_tenant_id, 'guest_requests') then
    perform private.plan_raise('feature_not_in_plan', 'guest_requests');
  end if;
end $$;
revoke all on function private.gr_check_tenant(uuid) from public, anon, authenticated;

-- May a guest ask now (AC 9)? Inside the opening hours, or the table is seated (it has an open order), or the restaurant
-- is the demo. A tenant with no hours counts as open (private.tenant_open_at).
create function private.gr_accepting(p_tenant_id uuid, p_table_id uuid, p_at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select private.tenant_open_at(p_tenant_id, p_at)
      or exists (select 1 from public.tenants t where t.id = p_tenant_id and t.is_demo)
      or exists (select 1 from public.orders o where o.tenant_id = p_tenant_id and o.table_id = p_table_id and o.status = 'open');
$$;
revoke all on function private.gr_accepting(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ============================================================ guest_request_create
-- Returns the request the guest sees and, only when a new request was made, its one-time secret (the device proof of
-- AC 11, hex, 64 characters). A merge into an open request returns it without a secret.
create function public.guest_request_create(
  p_slug text, p_token text, p_kind text, p_extras text[] default null, p_payment text default null,
  p_separate boolean default null)
returns table (request_id uuid, kind text, status text, extras text[], payment text, separate boolean, secret text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_tenant uuid;
  v_table uuid;
  v_extras text[] := '{}';
  v_sep boolean := coalesce(p_separate, false);
  v_order public.orders;
  v_req public.guest_requests;
  v_secret text;
begin
  if p_kind is null or p_kind not in ('call', 'bill', 'extras') then perform private.gr_raise('invalid_input', 'kind'); end if;
  if p_kind = 'extras' then
    select coalesce(array_agg(distinct e order by e), '{}') into v_extras from unnest(coalesce(p_extras, '{}')) e;
    if not private.gr_extras_ok(v_extras) then perform private.gr_raise('invalid_input', 'extras'); end if;
  elsif p_extras is not null and cardinality(p_extras) > 0 then
    perform private.gr_raise('invalid_input', 'extras');
  end if;
  if p_kind = 'bill' then
    if p_payment is null or p_payment not in ('card', 'cash') then perform private.gr_raise('invalid_input', 'payment'); end if;
  elsif p_payment is not null then
    perform private.gr_raise('invalid_input', 'payment');
  end if;

  select r.tenant_id, r.table_id into v_tenant, v_table from private.gr_resolve(p_slug, p_token) r;
  perform private.gr_check_tenant(v_tenant);

  -- AC 28: the table first, then the stale rows of the table
  perform 1 from public.dining_tables d where d.tenant_id = v_tenant and d.id = v_table for update;
  perform private.gr_persist_stale(v_tenant, v_table);
  if not private.gr_accepting(v_tenant, v_table, now()) then perform private.gr_raise('closed'); end if;

  if p_kind = 'call' then
    select * into v_req from public.guest_requests r
    where r.tenant_id = v_tenant and r.table_id = v_table and r.kind = 'call' and r.status in ('open', 'taken');
    if not found then
      if (select count(*) from public.guest_requests r where r.tenant_id = v_tenant and r.created_at > now() - interval '1 hour') >= 300 then
        perform private.gr_raise('limit_reached', 'tenant');
      end if;
      v_secret := encode(extensions.gen_random_bytes(32), 'hex');
      insert into public.guest_requests (tenant_id, table_id, kind, secret_hash)
      values (v_tenant, v_table, 'call', extensions.digest(v_secret, 'sha256'))
      returning * into v_req;
    end if;

  elsif p_kind = 'bill' then
    -- the open order, locked after the table (AC 28); no open order, no bill request (AC 13)
    select * into v_order from public.orders o
    where o.tenant_id = v_tenant and o.table_id = v_table and o.status = 'open' for update;
    if not found then perform private.gr_raise('no_open_order'); end if;
    select * into v_req from public.guest_requests r
    where r.tenant_id = v_tenant and r.table_id = v_table and r.kind = 'bill' and r.status in ('open', 'taken');
    if found then
      -- AC 12: the payment choice changes while it is not taken; once taken it stays
      if v_req.status = 'open' and (v_req.payment is distinct from p_payment or v_req.separate is distinct from v_sep) then
        update public.guest_requests r set payment = p_payment, separate = v_sep, version = r.version + 1
        where r.id = v_req.id returning * into v_req;
      end if;
    else
      if (select count(*) from public.guest_requests r where r.tenant_id = v_tenant and r.created_at > now() - interval '1 hour') >= 300 then
        perform private.gr_raise('limit_reached', 'tenant');
      end if;
      v_secret := encode(extensions.gen_random_bytes(32), 'hex');
      insert into public.guest_requests (tenant_id, table_id, order_id, kind, payment, separate, set_bill_flag, secret_hash)
      values (v_tenant, v_table, v_order.id, 'bill', p_payment, v_sep, v_order.bill_requested_at is null,
              extensions.digest(v_secret, 'sha256'))
      returning * into v_req;
      -- AC 13: the flag, without a version bump (the :orders broadcast still fires)
      update public.orders o set bill_requested_at = now()
      where o.id = v_order.id and o.bill_requested_at is null;
    end if;

  else
    select * into v_req from public.guest_requests r
    where r.tenant_id = v_tenant and r.table_id = v_table and r.kind = 'extras' and r.status = 'open';
    if found then
      -- AC 12: new items join the open request; a taken one is left alone (the else branch makes a new one)
      if not (v_extras <@ v_req.extras) then
        update public.guest_requests r
        set extras = (select array_agg(distinct e order by e) from unnest(r.extras || v_extras) e), version = r.version + 1
        where r.id = v_req.id returning * into v_req;
      end if;
    else
      if (select count(*) from public.guest_requests r where r.tenant_id = v_tenant and r.created_at > now() - interval '1 hour') >= 300 then
        perform private.gr_raise('limit_reached', 'tenant');
      end if;
      v_secret := encode(extensions.gen_random_bytes(32), 'hex');
      insert into public.guest_requests (tenant_id, table_id, kind, extras, secret_hash)
      values (v_tenant, v_table, 'extras', v_extras, extensions.digest(v_secret, 'sha256'))
      returning * into v_req;
    end if;
  end if;

  return query select v_req.id, v_req.kind, v_req.status, v_req.extras, v_req.payment, v_req.separate, v_secret;
end $$;

-- ============================================================ guest_request_cancel
-- Only from the device that made the request (the secret), only while it is open (AC 11). Whoever takes the request row
-- lock first wins against a waiter's take. A wrong secret, an unknown request and a request that is not open are all
-- GR005: the answer does not tell them apart.
create function public.guest_request_cancel(p_slug text, p_token text, p_request_id uuid, p_secret text)
returns table (request_id uuid, status text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_tenant uuid;
  v_table uuid;
  v_order_id uuid;
  v_req public.guest_requests;
begin
  select r.tenant_id, r.table_id into v_tenant, v_table from private.gr_resolve(p_slug, p_token) r;
  perform private.gr_check_tenant(v_tenant);
  if p_request_id is null or p_secret is null or length(p_secret) not between 16 and 128 then
    perform private.gr_raise('not_cancellable');
  end if;

  perform 1 from public.dining_tables d where d.tenant_id = v_tenant and d.id = v_table for update;
  perform private.gr_persist_stale(v_tenant, v_table);

  -- table, then order, then request (AC 28): read the request without a lock to learn its order
  select r.order_id into v_order_id from public.guest_requests r
  where r.id = p_request_id and r.tenant_id = v_tenant and r.table_id = v_table;
  if not found then perform private.gr_raise('not_cancellable'); end if;
  if v_order_id is not null then
    perform 1 from public.orders o where o.id = v_order_id and o.tenant_id = v_tenant for update;
  end if;
  select * into v_req from public.guest_requests r
  where r.id = p_request_id and r.tenant_id = v_tenant and r.table_id = v_table for update;
  if not found or v_req.status <> 'open' or v_req.secret_hash is null
     or v_req.secret_hash <> extensions.digest(p_secret, 'sha256') then
    perform private.gr_raise('not_cancellable');
  end if;

  update public.guest_requests r
  set status = 'cancelled', resolved_at = now(), resolved_by = null, secret_hash = null, version = r.version + 1
  where r.id = v_req.id returning * into v_req;
  -- a cancelled bill request clears the flag only if it set it (AC 13), without a version bump
  if v_req.kind = 'bill' and v_req.set_bill_flag and v_req.order_id is not null then
    update public.orders o set bill_requested_at = null
    where o.id = v_req.order_id and o.tenant_id = v_tenant and o.status = 'open' and o.bill_requested_at is not null;
  end if;
  return query select v_req.id, v_req.status;
end $$;

-- ============================================================ guest_request_status
-- What the guest page polls (AC 9, 10). Stable: it writes nothing, so an expired request is computed, not persisted
-- (private.guest_request_state). No staff name, no other table. `requests` is a json array of the table's live requests
-- (open or taken) and of those done in the last 10 minutes:
--   {id, kind, status, extras, payment, separate, created_at, done_at}
-- status is the effective one. feature_enabled false: the page shows "Ask a member of staff". accepting false: it shows
-- "We're closed now" (private.gr_accepting, the same rule as guest_request_create).
create function public.guest_request_status(p_slug text, p_token text)
returns table (table_label text, restaurant_name text, feature_enabled boolean, accepting boolean, requests jsonb)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_tenant uuid;
  v_table uuid;
  v_feature boolean;
begin
  select r.tenant_id, r.table_id into v_tenant, v_table from private.gr_resolve(p_slug, p_token) r;
  if not private.tenant_is_active(v_tenant) then perform private.qu_raise('tenant_deactivated'); end if;
  v_feature := private.tenant_has_feature(v_tenant, 'guest_requests');
  return query
  select d.label, t.name, v_feature,
         v_feature and private.gr_accepting(v_tenant, v_table, now()),
         case when not v_feature then '[]'::jsonb else coalesce((
           select jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'status', x.state, 'extras', to_jsonb(x.extras),
                    'payment', x.payment, 'separate', x.separate, 'created_at', x.created_at, 'done_at', x.done_at)
                  order by x.created_at, x.id)
           from (
             select r.id, r.kind, st.state, r.extras, r.payment, r.separate, r.created_at,
                    case when st.state = 'done' then case when r.status = 'done' then r.resolved_at
                                                          else r.taken_at + interval '60 minutes' end end as done_at
             from public.guest_requests r
             cross join lateral (select private.guest_request_state(r.status, r.created_at, r.taken_at, now()) as state) st
             where r.tenant_id = v_tenant and r.table_id = v_table
               and (st.state in ('open', 'taken')
                    or (st.state = 'done' and (case when r.status = 'done' then r.resolved_at else r.taken_at + interval '60 minutes' end)
                        > now() - interval '10 minutes'))
             order by r.created_at desc, r.id
             limit 20) x), '[]'::jsonb) end
  from public.dining_tables d
  join public.tenants t on t.id = d.tenant_id
  where d.tenant_id = v_tenant and d.id = v_table;
end $$;

-- ============================================================ execute privileges
-- Supabase gives new functions to every role; start from nothing, then grant.
revoke all on function public.guest_request_create(text, text, text, text[], text, boolean) from public, anon, authenticated, service_role;
revoke all on function public.guest_request_cancel(text, text, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.guest_request_status(text, text) from public, anon, authenticated, service_role;
grant execute on function public.guest_request_create(text, text, text, text[], text, boolean) to service_role;
grant execute on function public.guest_request_cancel(text, text, uuid, text) to service_role;
grant execute on function public.guest_request_status(text, text) to anon, authenticated;
