-- Spec 009 amendment 2, task B1 of plan 009 (009b2): the platform admin creates restaurants, invites owners,
-- assigns plans and undoes a restaurant created by mistake.
--
--   * public.tenant_invites: owner invites. RLS on, NO policy, NO client grant: only the definer functions below
--     read or write it (spec 010 adds the invitee's read for acceptance, and sets sent_at / expires_at / accepted_at).
--   * private.is_reserved_slug(slug): the one list of slugs that admin_create_tenant refuses.
--   * private.tenant_has_rows(tenant_id): does any tenant-owned table hold a row of this tenant? Found from the
--     catalog (every table in public and private with a tenant_id column), so a table added later is covered without
--     touching this file. tenant_invites and admin_audit are the two exceptions, on purpose.
--   * private.notify_plan(tenant_id): the one plan broadcast. notify_demo_plan and admin_set_tenant_plan use it.
--   * admin_create_tenant, admin_update_tenant, admin_delete_tenant, admin_invite_owner, admin_revoke_invite,
--     admin_reissue_invite, admin_set_tenant_plan: writers. Each one writes one private.admin_audit row in its own
--     transaction (a no-op writes none).
--   * admin_list_invites, admin_plan_usage, admin_tenant_audit, admin_list_tenants: readers.
--
-- Every function is security definer, search_path '', and checks is_platform_admin() first (42501; anon has no
-- execute grant, so it gets 42501 as well). A platform admin is still not a tenant member: nothing here adds a
-- policy on tenant data.
--
-- ERROR CODES added to private.admin_raise (same shape as before: message, SQLSTATE, hint, detail):
--
--   message           SQLSTATE  meaning
--   slug_reserved     AD003     the slug is on the reserved list (private.is_reserved_slug)
--   slug_taken        AD004     a tenant with this slug exists
--   tenant_not_empty  AD005     admin_delete_tenant: members, an accepted invite or tenant data exist (also a 23503)
--   invite_exists     AD006     an open, unexpired invite exists for this tenant and email
--   invite_not_open   AD007     the invite is already accepted or revoked
--   (invalid_input 22023 carries the field name in `detail`: name, slug, timezone, currency, plan_code, email,
--    tenant_id, invite_id, limit, offset)

-- ============================================================ error helper (new codes)
create or replace function private.admin_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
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
        end,
      hint = case p_code
        when 'forbidden' then 'Not allowed'
        when 'open_orders' then 'Close or cancel the open orders first'
        when 'tenant_not_empty' then 'Only an empty restaurant can be deleted'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.admin_raise(text, text) from public, anon, authenticated;

-- ============================================================ tenant_invites
create table public.tenant_invites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  email text not null check (email = lower(email) and length(email) between 3 and 320 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  role text not null default 'owner' check (role in ('owner')),
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  expires_at timestamptz,
  accepted_at timestamptz,
  revoked_at timestamptz,
  constraint tenant_invites_expiry_needs_send check (expires_at is null or sent_at is not null),
  constraint tenant_invites_not_both check (accepted_at is null or revoked_at is null)
);
-- One open invite per tenant and email. now() cannot be in an index predicate, so expiry is not part of it:
-- admin_invite_owner revokes an expired open row first.
create unique index tenant_invites_one_open_idx on public.tenant_invites (tenant_id, email)
  where accepted_at is null and revoked_at is null;
create index tenant_invites_tenant_idx on public.tenant_invites (tenant_id, created_at desc);
create trigger set_updated_at before update on public.tenant_invites for each row execute function private.set_updated_at();

revoke all on public.tenant_invites from public, anon, authenticated;
alter table public.tenant_invites enable row level security;  -- no policy for anyone: definer functions only

-- ============================================================ reserved slugs
-- CLAUDE.md's reserved hosts, plus the app's own first path segments and the e2e prefix. apps/web's tenant-host.ts
-- must be a subset of this list (a Vitest test checks it); demo and e2e- are here only on purpose.
create function private.is_reserved_slug(p_slug text) returns boolean
language sql immutable set search_path = '' as $$
  select p_slug in ('www', 'dashboard', 'api', 'admin', 'app', 'r', 'auth', 'login', 'demo')
      or p_slug like 'e2e-%';
$$;
revoke all on function private.is_reserved_slug(text) from public, anon, authenticated;

-- ============================================================ time zones
-- An IANA zone in Region/City form, or UTC. pg_timezone_names also lists abbreviations (EST), posixrules, Factory
-- and the posix/, right/ and Etc/ aliases; those are refused.
create function private.is_valid_timezone(p_tz text) returns boolean
language sql stable set search_path = '' as $$
  select p_tz is not null
    and exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_tz)
    and (p_tz = 'UTC' or (p_tz ~ '^[A-Za-z]+/[A-Za-z0-9_+/-]+$' and p_tz !~ '^(posix|right|Etc|SystemV)/'));
$$;
revoke all on function private.is_valid_timezone(text) from public, anon, authenticated;

-- ============================================================ is the tenant empty?
-- True when any table in public or private that has a tenant_id column holds a row of this tenant. Looked up in
-- the catalog on every call, so a table added later counts at once. Excluded: tenant_invites (deleted with the
-- tenant, accepted ones are checked by the caller) and private.admin_audit (it must outlive the tenant).
-- Runs as the owner, so RLS does not hide rows.
create function private.tenant_has_rows(p_tenant_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_found boolean;
begin
  for r in
    select n.nspname as schema_name, c.relname as table_name
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnum > 0 and not a.attisdropped
    where n.nspname in ('public', 'private') and c.relkind in ('r', 'p')
      and not (n.nspname = 'public' and c.relname = 'tenant_invites')
      and not (n.nspname = 'private' and c.relname = 'admin_audit')
      and not (n.nspname = 'private' and c.relname = 'order_counters')  -- see below
    order by 1, 2
  loop
    execute format('select exists (select 1 from %I.%I where tenant_id = $1)', r.schema_name, r.table_name)
      into v_found using p_tenant_id;
    if v_found then return true; end if;
  end loop;
  -- set_tenant_currency (and pos_open_order) create the order counter row. A counter that has never issued a
  -- number (last_number = 0) is not data: admin_delete_tenant removes it. One that has issued a number counts.
  return exists (select 1 from private.order_counters where tenant_id = p_tenant_id and last_number > 0);
end $$;
revoke all on function private.tenant_has_rows(uuid) from public, anon, authenticated;

-- ============================================================ plan broadcast
-- One message on the private topic tenant:<id>:plan with the tenant's current plan. realtime.send inserts into
-- realtime.messages (no client insert policy), hence definer. Callers decide when it is allowed to fire.
create function private.notify_plan(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_plan text;
begin
  select plan_code into v_plan from public.tenants where id = p_tenant_id;
  if not found then return; end if;
  perform realtime.send(jsonb_build_object('plan_code', v_plan), 'plan', 'tenant:' || p_tenant_id || ':plan', true);
end $$;
revoke all on function private.notify_plan(uuid) from public, anon, authenticated;

-- Same behaviour and window as before (members of a demo tenant, one broadcast per change within 10 seconds).
create or replace function public.notify_demo_plan(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant_id is null or not private.is_member(p_tenant_id) then perform private.plan_raise('forbidden'); end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;
  update private.demo_plan_changes set notified_at = now()
  where tenant_id = p_tenant_id and notified_at is null and changed_at > now() - interval '10 seconds';
  if not found then perform private.plan_raise('demo_plan_rate_limited'); end if;
  perform private.notify_plan(p_tenant_id);
end $$;

-- ============================================================ admin_create_tenant
create function public.admin_create_tenant(
  p_name text, p_slug text, p_timezone text, p_currency text, p_plan_code text)
returns public.tenants
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(p_name);
  v_row public.tenants;
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if v_name is null or length(v_name) not between 1 and 80 then perform private.admin_raise('invalid_input', 'name'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(p_slug) not between 3 and 40 then
    perform private.admin_raise('invalid_input', 'slug');
  end if;
  if not private.is_valid_timezone(p_timezone) then
    perform private.admin_raise('invalid_input', 'timezone');
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or not exists (select 1 from private.iso_currencies c where c.code = p_currency) then
    perform private.admin_raise('invalid_input', 'currency');
  end if;
  if p_plan_code is null or not exists (select 1 from public.plans p where p.code = p_plan_code) then
    perform private.admin_raise('invalid_input', 'plan_code');
  end if;
  if private.is_reserved_slug(p_slug) then perform private.admin_raise('slug_reserved'); end if;
  if exists (select 1 from public.tenants t where t.slug = p_slug) then perform private.admin_raise('slug_taken'); end if;

  -- RON keeps the column defaults ("42,00 lei"); any other currency shows its ISO code as the symbol (Q-E).
  begin
    insert into public.tenants (slug, name, timezone, plan_code, is_demo, currency, currency_symbol)
    values (p_slug, v_name, p_timezone, p_plan_code, false, p_currency, case p_currency when 'RON' then 'lei' else p_currency end)
    returning * into v_row;
  exception when unique_violation then
    -- two admins creating the same slug at once
    perform private.admin_raise('slug_taken');
  end;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values ((select auth.uid()), 'create_tenant', v_row.id, jsonb_build_object(
    'slug', v_row.slug, 'name', v_row.name, 'timezone', v_row.timezone, 'currency', p_currency, 'plan_code', p_plan_code));
  return v_row;
end $$;
revoke all on function public.admin_create_tenant(text, text, text, text, text) from public, anon;
grant execute on function public.admin_create_tenant(text, text, text, text, text) to authenticated;

-- ============================================================ admin_update_tenant
create function public.admin_update_tenant(p_tenant_id uuid, p_name text, p_timezone text)
returns public.tenants
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(p_name);
  v_old public.tenants;
  v_row public.tenants;
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if v_name is null or length(v_name) not between 1 and 80 then perform private.admin_raise('invalid_input', 'name'); end if;
  if not private.is_valid_timezone(p_timezone) then
    perform private.admin_raise('invalid_input', 'timezone');
  end if;

  select * into v_old from public.tenants where id = p_tenant_id for update;
  if not found then perform private.admin_raise('not_found'); end if;

  update public.tenants t set name = v_name, timezone = p_timezone where t.id = p_tenant_id returning * into v_row;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values ((select auth.uid()), 'update_tenant', p_tenant_id, jsonb_build_object(
    'slug', v_row.slug, 'name_from', v_old.name, 'name_to', v_row.name,
    'timezone_from', v_old.timezone, 'timezone_to', v_row.timezone));
  return v_row;
end $$;
revoke all on function public.admin_update_tenant(uuid, text, text) from public, anon;
grant execute on function public.admin_update_tenant(uuid, text, text) to authenticated;

-- ============================================================ admin_delete_tenant
create function public.admin_delete_tenant(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tenant public.tenants;
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;

  -- Locks the tenant row: an invite insert (foreign key) or a member insert waits for us.
  select * into v_tenant from public.tenants where id = p_tenant_id for update;
  if not found then perform private.admin_raise('not_found'); end if;

  -- the demo tenant is never "empty": the nightly reset owns it
  if v_tenant.is_demo
     or exists (select 1 from public.tenant_invites i where i.tenant_id = p_tenant_id and i.accepted_at is not null)
     or private.tenant_has_rows(p_tenant_id) then   -- covers tenant_members too
    perform private.admin_raise('tenant_not_empty');
  end if;

  begin
    delete from public.tenant_invites where tenant_id = p_tenant_id;
    delete from private.order_counters where tenant_id = p_tenant_id and last_number = 0;
    delete from public.tenants where id = p_tenant_id;
  exception when foreign_key_violation then
    perform private.admin_raise('tenant_not_empty');
  end;

  -- tenant_id has no foreign key, so this row outlives the tenant; details keep who it was.
  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values ((select auth.uid()), 'delete_tenant', p_tenant_id, jsonb_build_object('slug', v_tenant.slug, 'name', v_tenant.name));
end $$;
revoke all on function public.admin_delete_tenant(uuid) from public, anon;
grant execute on function public.admin_delete_tenant(uuid) to authenticated;

-- ============================================================ invites
create function public.admin_invite_owner(p_tenant_id uuid, p_email text)
returns public.tenant_invites
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(p_email));
  v_row public.tenant_invites;
  v_expired uuid[];
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if v_email is null or length(v_email) not between 3 and 320 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    perform private.admin_raise('invalid_input', 'email');
  end if;
  perform 1 from public.tenants where id = p_tenant_id for share;
  if not found then perform private.admin_raise('not_found'); end if;

  -- An expired open invite (sent, past its expiry) is closed so the new one fits the unique index. An unsent
  -- invite has no expiry and is never expired.
  with closed as (
    update public.tenant_invites set revoked_at = now()
    where tenant_id = p_tenant_id and email = v_email and accepted_at is null and revoked_at is null
      and expires_at is not null and expires_at < now()
    returning id)
  select coalesce(array_agg(id), '{}') into v_expired from closed;

  begin
    insert into public.tenant_invites (tenant_id, email, role, invited_by)
    values (p_tenant_id, v_email, 'owner', (select auth.uid()))
    returning * into v_row;
  exception when unique_violation then
    perform private.admin_raise('invite_exists');
  end;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values ((select auth.uid()), 'invite_owner', p_tenant_id, jsonb_build_object('invite_id', v_row.id, 'email', v_email, 'role', 'owner', 'revoked_expired_invite_ids', to_jsonb(v_expired)));
  return v_row;
end $$;
revoke all on function public.admin_invite_owner(uuid, text) from public, anon;
grant execute on function public.admin_invite_owner(uuid, text) to authenticated;

create function public.admin_revoke_invite(p_invite_id uuid)
returns public.tenant_invites
language plpgsql security definer set search_path = '' as $$
declare v_row public.tenant_invites;
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if p_invite_id is null then perform private.admin_raise('invalid_input', 'invite_id'); end if;
  select * into v_row from public.tenant_invites where id = p_invite_id for update;
  if not found then perform private.admin_raise('not_found'); end if;
  if v_row.accepted_at is not null or v_row.revoked_at is not null then perform private.admin_raise('invite_not_open'); end if;

  update public.tenant_invites set revoked_at = now() where id = p_invite_id returning * into v_row;
  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values ((select auth.uid()), 'revoke_invite', v_row.tenant_id, jsonb_build_object('invite_id', v_row.id, 'email', v_row.email));
  return v_row;
end $$;
revoke all on function public.admin_revoke_invite(uuid) from public, anon;
grant execute on function public.admin_revoke_invite(uuid) to authenticated;

-- Re-issue: revokes the open invite and creates a new one for the same tenant and email, in one transaction.
create function public.admin_reissue_invite(p_invite_id uuid)
returns public.tenant_invites
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.tenant_invites;
  v_row public.tenant_invites;
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if p_invite_id is null then perform private.admin_raise('invalid_input', 'invite_id'); end if;
  -- Lock order: tenant, then invite (the same as admin_delete_tenant), so the two never deadlock.
  select * into v_old from public.tenant_invites where id = p_invite_id;
  if not found then perform private.admin_raise('not_found'); end if;
  perform 1 from public.tenants where id = v_old.tenant_id for share;
  select * into v_old from public.tenant_invites where id = p_invite_id for update;
  if not found then perform private.admin_raise('not_found'); end if;
  if v_old.accepted_at is not null or v_old.revoked_at is not null then perform private.admin_raise('invite_not_open'); end if;

  update public.tenant_invites set revoked_at = now() where id = p_invite_id;
  insert into public.tenant_invites (tenant_id, email, role, invited_by)
  values (v_old.tenant_id, v_old.email, v_old.role, (select auth.uid()))
  returning * into v_row;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values ((select auth.uid()), 'reissue_invite', v_old.tenant_id, jsonb_build_object(
    'old_invite_id', v_old.id, 'invite_id', v_row.id, 'email', v_old.email));
  return v_row;
end $$;
revoke all on function public.admin_reissue_invite(uuid) from public, anon;
grant execute on function public.admin_reissue_invite(uuid) to authenticated;

-- state: accepted | revoked | expired (sent and past expires_at) | open_sent | open_unsent (no expiry until 010 sends it)
create function public.admin_list_invites(p_tenant_id uuid)
returns table (
  id uuid, tenant_id uuid, email text, role text, invited_by uuid, created_at timestamptz, sent_at timestamptz,
  expires_at timestamptz, accepted_at timestamptz, revoked_at timestamptz, state text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if not exists (select 1 from public.tenants t where t.id = p_tenant_id) then perform private.admin_raise('not_found'); end if;
  return query
    select i.id, i.tenant_id, i.email, i.role, i.invited_by, i.created_at, i.sent_at, i.expires_at, i.accepted_at, i.revoked_at,
      case
        when i.accepted_at is not null then 'accepted'
        when i.revoked_at is not null then 'revoked'
        when i.expires_at is not null and i.expires_at < now() then 'expired'
        when i.sent_at is not null then 'open_sent'
        else 'open_unsent' end
    from public.tenant_invites i
    where i.tenant_id = p_tenant_id
    order by i.created_at desc, i.id;
end $$;
revoke all on function public.admin_list_invites(uuid) from public, anon;
grant execute on function public.admin_list_invites(uuid) to authenticated;

-- ============================================================ plan
-- Same plan: a no-op (no broadcast, no audit). Existing staff and areas are never removed on a downgrade.
create function public.admin_set_tenant_plan(p_tenant_id uuid, p_plan_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if p_plan_code is null or not exists (select 1 from public.plans p where p.code = p_plan_code) then
    perform private.admin_raise('invalid_input', 'plan_code');
  end if;
  select plan_code into v_old from public.tenants where id = p_tenant_id for update;
  if not found then perform private.admin_raise('not_found'); end if;

  if v_old <> p_plan_code then
    update public.tenants set plan_code = p_plan_code where id = p_tenant_id;
    perform private.notify_plan(p_tenant_id);
    insert into private.admin_audit (admin_user_id, action, tenant_id, details)
    values ((select auth.uid()), 'set_tenant_plan', p_tenant_id, jsonb_build_object('from', v_old, 'to', p_plan_code));
  end if;
  return p_plan_code;
end $$;
revoke all on function public.admin_set_tenant_plan(uuid, text) from public, anon;
grant execute on function public.admin_set_tenant_plan(uuid, text) to authenticated;

-- One row per plan, with the tenant's current usage repeated on each: staff = tenant_members, areas = areas.
-- A null limit is unlimited (same rule as private.tenant_limit).
create function public.admin_plan_usage(p_tenant_id uuid)
returns table (
  plan_code text, plan_name text, sort_order int, max_staff int, max_areas int, staff_count bigint, area_count bigint,
  is_current boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_current text;
  v_staff bigint;
  v_areas bigint;
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  select t.plan_code into v_current from public.tenants t where t.id = p_tenant_id;
  if not found then perform private.admin_raise('not_found'); end if;
  select count(*) into v_staff from public.tenant_members m where m.tenant_id = p_tenant_id;
  select count(*) into v_areas from public.areas a where a.tenant_id = p_tenant_id;
  return query
    select p.code, p.name, p.sort_order,
      (select case when count(*) = 0 then 0 when bool_or(f.max_staff is null) then null else max(f.max_staff) end
         from public.plan_features f where f.plan_code = p.code),
      (select case when count(*) = 0 then 0 when bool_or(f.max_areas is null) then null else max(f.max_areas) end
         from public.plan_features f where f.plan_code = p.code),
      v_staff, v_areas, p.code = v_current
    from public.plans p
    order by p.sort_order;
end $$;
revoke all on function public.admin_plan_usage(uuid) from public, anon;
grant execute on function public.admin_plan_usage(uuid) to authenticated;

-- ============================================================ audit
-- Works for a deleted tenant too (the rows outlive it), so an unknown id is an empty list, not not_found.
create function public.admin_tenant_audit(p_tenant_id uuid)
returns table (id uuid, admin_user_id uuid, action text, tenant_id uuid, at timestamptz, details jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  return query
    select a.id, a.admin_user_id, a.action, a.tenant_id, a.at, a.details
    from private.admin_audit a
    where a.tenant_id = p_tenant_id
    order by a.at desc, a.id
    limit 20;
end $$;
revoke all on function public.admin_tenant_audit(uuid) from public, anon;
grant execute on function public.admin_tenant_audit(uuid) to authenticated;

-- ============================================================ admin_list_tenants (extended)
-- Same call as before (no arguments) still works: search null, 50 rows, first page. Oldest first.
-- owner_state: has_owner (a member with role owner) | invite_open (an open invite that has not expired) | no_owner.
-- total_count: rows matching the search, for the pager.
drop function public.admin_list_tenants();
create function public.admin_list_tenants(p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, name text, slug text, timezone text, plan_code text, is_demo boolean,
  currency text, currency_symbol text, symbol_position text, symbol_space boolean,
  decimal_separator text, thousands_separator text, created_at timestamptz,
  owner_state text, total_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
declare v_like text;
begin
  if not private.is_platform_admin() then perform private.admin_raise('forbidden'); end if;
  if p_limit is null or p_limit not between 1 and 200 then perform private.admin_raise('invalid_input', 'limit'); end if;
  if p_offset is null or p_offset < 0 then perform private.admin_raise('invalid_input', 'offset'); end if;
  v_like := case when nullif(btrim(p_search), '') is null then null
    else '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  return query
    select t.id, t.name, t.slug, t.timezone, t.plan_code::text, t.is_demo,
           t.currency, t.currency_symbol, t.symbol_position, t.symbol_space,
           t.decimal_separator, t.thousands_separator, t.created_at,
           case
             when exists (select 1 from public.tenant_members m where m.tenant_id = t.id and m.role = 'owner') then 'has_owner'
             when exists (select 1 from public.tenant_invites i
                          where i.tenant_id = t.id and i.accepted_at is null and i.revoked_at is null
                            and (i.expires_at is null or i.expires_at >= now())) then 'invite_open'
             else 'no_owner' end,
           count(*) over ()
    from public.tenants t
    where v_like is null or t.name ilike v_like or t.slug ilike v_like
    order by t.created_at, t.id
    limit p_limit offset p_offset;
end $$;
revoke all on function public.admin_list_tenants(text, int, int) from public, anon;
grant execute on function public.admin_list_tenants(text, int, int) to authenticated;
