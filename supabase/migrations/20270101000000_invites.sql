-- Spec 010 (accounts and invites), task D1 of plan 010 (010b): sending and accepting owner invites, and re-auth
-- for every admin write (closes #97, Q-N).
--
--   * private.is_platform_admin(uuid): the admin check for an explicit user id. The no-argument one stays: it
--     backs public.is_platform_admin(), which the proxy and the page guards call with the caller's own session.
--   * Every public admin_* function and set_tenant_currency is dropped and created again with a leading
--     `p_admin_user_id uuid`. The id is checked against private.platform_admins, and is the actor of every audit
--     row and of invited_by. EXECUTE is revoked from public, anon and authenticated and granted to service_role
--     only: Server Actions call them through the server-only service client, after the session, the admin role
--     and the /admin re-auth token have been checked, passing the id from auth.getUser(). Never an input.
--   * Trust: accept_invite relies on auth.users.email_confirmed_at. That is only proof of owning the address while
--     Auth has sign-up closed and email confirmation on (supabase/config.jsonc; CI greps both; set them in the hosted
--     settings too).
--   * admin_send_invite(admin, invite): sets sent_at and expires_at (+7 days), at most 5 sends per invite per
--     hour (counted from the audit log, serialised by the invite row lock), one audit row.
--   * accept_invite(invite, display_name): authenticated; the caller's verified email must equal the invite's.
--   * my_open_invites(): the caller's own open, sent, unexpired invites (the invitee has no table grant).
--   * admin_invite_owner refuses the email of a demo-only account (a demo account never becomes an owner).
--   * Audit: accept_invite and its promotion write private.admin_audit rows whose admin_user_id is the INVITEE (the
--     acting user), not a platform admin; details carry user_id. Readers must not assume the column is an admin.
--   * Resending an expired invite is allowed and makes it valid again (new sent_at and expires_at); a revoked or
--     accepted one cannot be sent.
--   * admin_list_tenants().owner_state already comes from an owner row in tenant_members (20261230000000).
--
-- ERROR CODES.
-- private.admin_raise (the admin functions), the old codes unchanged, two added:
--
--   message                SQLSTATE  meaning
--   invite_rate_limited    AD008     admin_send_invite: 5 sends of this invite in the last hour
--   invite_demo_account    AD009     admin_invite_owner, admin_send_invite: a demo-only account's email (send: or a demo restaurant)
--
-- private.invite_raise (accept_invite). The page shows one generic refusal; the codes are distinct for tests:
--
--   message                SQLSTATE  meaning
--   forbidden              42501     no session
--   invalid_input          22023     invite_id null, or display_name not 1 to 40 characters (detail: field)
--   email_not_verified     IV001     the caller's email is not confirmed
--   invite_not_found       IV002     no such invite (also: its restaurant was deleted at the same time)
--   invite_email_mismatch  IV003     the invite is for another email
--   invite_accepted        IV004     already accepted
--   invite_revoked         IV005     revoked
--   invite_not_sent        IV006     the admin has not sent it yet
--   invite_expired         IV007     past expires_at
--   invite_demo            IV008     a demo restaurant, or the caller is a demo-only account
--   invite_password_required IV009   the caller has no password yet (a new user sets one first, spec 010 AC 10)
--
-- Checks run in this order: session, input, verified email, invite exists, email matches, then the invite's state.
-- A stranger therefore learns nothing about the state of an invite that is not theirs.

-- ============================================================ error helpers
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
        when 'invite_rate_limited' then 'AD008'
        when 'invite_demo_account' then 'AD009'
        end,
      hint = case p_code
        when 'forbidden' then 'Not allowed'
        when 'open_orders' then 'Close or cancel the open orders first'
        when 'tenant_not_empty' then 'Only an empty restaurant can be deleted'
        when 'invite_rate_limited' then 'This invite was sent 5 times in the last hour'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.admin_raise(text, text) from public, anon, authenticated;

create function private.invite_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'email_not_verified' then 'IV001'
        when 'invite_not_found' then 'IV002'
        when 'invite_email_mismatch' then 'IV003'
        when 'invite_accepted' then 'IV004'
        when 'invite_revoked' then 'IV005'
        when 'invite_not_sent' then 'IV006'
        when 'invite_expired' then 'IV007'
        when 'invite_demo' then 'IV008'
        when 'invite_password_required' then 'IV009'
        end,
      hint = case p_code when 'forbidden' then 'Not allowed' when 'invalid_input' then 'invalid input'
        else 'This invitation cannot be used' end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.invite_raise(text, text) from public, anon, authenticated;

-- ============================================================ admin check for an explicit id
create function private.is_platform_admin(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user_id is not null and exists (select 1 from private.platform_admins where user_id = p_user_id);
$$;
revoke all on function private.is_platform_admin(uuid) from public, anon, authenticated;

-- A sent invite always has an expiry (and an expiry always has a send): a row with sent_at and no expires_at
-- would never expire.
alter table public.tenant_invites add constraint tenant_invites_send_has_expiry
  check ((sent_at is null) = (expires_at is null));

-- ============================================================ drop every old signature
drop function public.admin_list_tenants(text, int, int);
drop function public.set_tenant_currency(uuid, text);
drop function public.admin_create_tenant(text, text, text, text, text);
drop function public.admin_update_tenant(uuid, text, text);
drop function public.admin_delete_tenant(uuid);
drop function public.admin_invite_owner(uuid, text);
drop function public.admin_revoke_invite(uuid);
drop function public.admin_reissue_invite(uuid);
drop function public.admin_list_invites(uuid);
drop function public.admin_set_tenant_plan(uuid, text);
drop function public.admin_plan_usage(uuid);
drop function public.admin_tenant_audit(uuid);

-- ============================================================ readers
create function public.admin_list_tenants(
  p_admin_user_id uuid, p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, name text, slug text, timezone text, plan_code text, is_demo boolean,
  currency text, currency_symbol text, symbol_position text, symbol_space boolean,
  decimal_separator text, thousands_separator text, created_at timestamptz,
  owner_state text, total_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
declare v_like text;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_limit is null or p_limit not between 1 and 200 then perform private.admin_raise('invalid_input', 'limit'); end if;
  if p_offset is null or p_offset < 0 then perform private.admin_raise('invalid_input', 'offset'); end if;
  v_like := case when nullif(btrim(p_search), '') is null then null
    else '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  return query
    select t.id, t.name, t.slug, t.timezone, t.plan_code::text, t.is_demo,
           t.currency, t.currency_symbol, t.symbol_position, t.symbol_space,
           t.decimal_separator, t.thousands_separator, t.created_at,
           -- an owner row in tenant_members, never accepted_at (spec 010 AC 10)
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

create function public.admin_list_invites(p_admin_user_id uuid, p_tenant_id uuid)
returns table (
  id uuid, tenant_id uuid, email text, role text, invited_by uuid, created_at timestamptz, sent_at timestamptz,
  expires_at timestamptz, accepted_at timestamptz, revoked_at timestamptz, state text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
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

create function public.admin_plan_usage(p_admin_user_id uuid, p_tenant_id uuid)
returns table (
  plan_code text, plan_name text, sort_order int, max_staff int, max_areas int, staff_count bigint, area_count bigint,
  is_current boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_current text;
  v_staff bigint;
  v_areas bigint;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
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

-- Works for a deleted tenant too (the rows outlive it), so an unknown id is an empty list, not not_found.
create function public.admin_tenant_audit(p_admin_user_id uuid, p_tenant_id uuid)
returns table (id uuid, admin_user_id uuid, action text, tenant_id uuid, at timestamptz, details jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  return query
    select a.id, a.admin_user_id, a.action, a.tenant_id, a.at, a.details
    from private.admin_audit a
    where a.tenant_id = p_tenant_id
    order by a.at desc, a.id
    limit 20;
end $$;

-- ============================================================ set_tenant_currency
create function public.set_tenant_currency(p_admin_user_id uuid, p_tenant_id uuid, p_currency text)
returns table (
  currency text, currency_symbol text, symbol_position text, symbol_space boolean,
  decimal_separator text, thousands_separator text
)
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.tenants;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or not exists (select 1 from private.iso_currencies c where c.code = p_currency) then
    perform private.admin_raise('invalid_input', 'currency');
  end if;
  if not exists (select 1 from public.tenants where id = p_tenant_id) then
    perform private.admin_raise('not_found');
  end if;

  -- Same per-tenant lock as pos_open_order; see 20261229000000.
  insert into private.order_counters (tenant_id, last_number) values (p_tenant_id, 0)
  on conflict (tenant_id) do update set last_number = private.order_counters.last_number;

  select * into v_old from public.tenants where id = p_tenant_id for update;
  if v_old.currency <> p_currency then
    if exists (select 1 from public.orders where tenant_id = p_tenant_id and status = 'open') then
      perform private.admin_raise('open_orders');
    end if;

    update public.tenants t set currency = p_currency, currency_symbol = p_currency where t.id = p_tenant_id;
    update public.menu_items m set currency = p_currency where m.tenant_id = p_tenant_id and m.currency <> p_currency;

    insert into private.admin_audit (admin_user_id, action, tenant_id, details)
    values (p_admin_user_id, 'set_tenant_currency', p_tenant_id, jsonb_build_object(
      'from', v_old.currency, 'to', p_currency, 'previous_symbol', v_old.currency_symbol));
  end if;

  return query
    select t.currency, t.currency_symbol, t.symbol_position, t.symbol_space, t.decimal_separator, t.thousands_separator
    from public.tenants t where t.id = p_tenant_id;
end $$;

-- ============================================================ tenants
create function public.admin_create_tenant(
  p_admin_user_id uuid, p_name text, p_slug text, p_timezone text, p_currency text, p_plan_code text)
returns public.tenants
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(p_name);
  v_row public.tenants;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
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

  begin
    insert into public.tenants (slug, name, timezone, plan_code, is_demo, currency, currency_symbol)
    values (p_slug, v_name, p_timezone, p_plan_code, false, p_currency, case p_currency when 'RON' then 'lei' else p_currency end)
    returning * into v_row;
  exception when unique_violation then
    perform private.admin_raise('slug_taken');
  end;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_admin_user_id, 'create_tenant', v_row.id, jsonb_build_object(
    'slug', v_row.slug, 'name', v_row.name, 'timezone', v_row.timezone, 'currency', p_currency, 'plan_code', p_plan_code));
  return v_row;
end $$;

create function public.admin_update_tenant(p_admin_user_id uuid, p_tenant_id uuid, p_name text, p_timezone text)
returns public.tenants
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(p_name);
  v_old public.tenants;
  v_row public.tenants;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if v_name is null or length(v_name) not between 1 and 80 then perform private.admin_raise('invalid_input', 'name'); end if;
  if not private.is_valid_timezone(p_timezone) then
    perform private.admin_raise('invalid_input', 'timezone');
  end if;

  select * into v_old from public.tenants where id = p_tenant_id for update;
  if not found then perform private.admin_raise('not_found'); end if;

  update public.tenants t set name = v_name, timezone = p_timezone where t.id = p_tenant_id returning * into v_row;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_admin_user_id, 'update_tenant', p_tenant_id, jsonb_build_object(
    'slug', v_row.slug, 'name_from', v_old.name, 'name_to', v_row.name,
    'timezone_from', v_old.timezone, 'timezone_to', v_row.timezone));
  return v_row;
end $$;

create function public.admin_delete_tenant(p_admin_user_id uuid, p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tenant public.tenants;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;

  select * into v_tenant from public.tenants where id = p_tenant_id for update;
  if not found then perform private.admin_raise('not_found'); end if;

  if v_tenant.is_demo
     or exists (select 1 from public.tenant_invites i where i.tenant_id = p_tenant_id and i.accepted_at is not null)
     or private.tenant_has_rows(p_tenant_id) then
    perform private.admin_raise('tenant_not_empty');
  end if;

  begin
    delete from public.tenant_invites where tenant_id = p_tenant_id;
    delete from private.order_counters where tenant_id = p_tenant_id and last_number = 0;
    delete from public.tenants where id = p_tenant_id;
  exception when foreign_key_violation then
    perform private.admin_raise('tenant_not_empty');
  end;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_admin_user_id, 'delete_tenant', p_tenant_id, jsonb_build_object('slug', v_tenant.slug, 'name', v_tenant.name));
end $$;

create function public.admin_set_tenant_plan(p_admin_user_id uuid, p_tenant_id uuid, p_plan_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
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
    values (p_admin_user_id, 'set_tenant_plan', p_tenant_id, jsonb_build_object('from', v_old, 'to', p_plan_code));
  end if;
  return p_plan_code;
end $$;

-- ============================================================ invites (admin side)
create function public.admin_invite_owner(p_admin_user_id uuid, p_tenant_id uuid, p_email text)
returns public.tenant_invites
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(p_email));
  v_row public.tenant_invites;
  v_expired uuid[];
  v_user uuid;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if v_email is null or length(v_email) not between 3 and 320 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    perform private.admin_raise('invalid_input', 'email');
  end if;
  perform 1 from public.tenants where id = p_tenant_id for share;
  if not found then perform private.admin_raise('not_found'); end if;

  -- a shared demo login never becomes the owner of a real restaurant
  select u.id into v_user from auth.users u where lower(u.email) = v_email limit 1;
  if v_user is not null and private.is_demo_only_account(v_user) then
    perform private.admin_raise('invite_demo_account');
  end if;

  with closed as (
    update public.tenant_invites set revoked_at = now()
    where tenant_id = p_tenant_id and email = v_email and accepted_at is null and revoked_at is null
      and expires_at is not null and expires_at < now()
    returning id)
  select coalesce(array_agg(id), '{}') into v_expired from closed;

  begin
    insert into public.tenant_invites (tenant_id, email, role, invited_by)
    values (p_tenant_id, v_email, 'owner', p_admin_user_id)
    returning * into v_row;
  exception when unique_violation then
    perform private.admin_raise('invite_exists');
  end;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_admin_user_id, 'invite_owner', p_tenant_id, jsonb_build_object('invite_id', v_row.id, 'email', v_email, 'role', 'owner', 'revoked_expired_invite_ids', to_jsonb(v_expired)));
  return v_row;
end $$;

create function public.admin_revoke_invite(p_admin_user_id uuid, p_invite_id uuid)
returns public.tenant_invites
language plpgsql security definer set search_path = '' as $$
declare v_row public.tenant_invites;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_invite_id is null then perform private.admin_raise('invalid_input', 'invite_id'); end if;
  select * into v_row from public.tenant_invites where id = p_invite_id for update;
  if not found then perform private.admin_raise('not_found'); end if;
  if v_row.accepted_at is not null or v_row.revoked_at is not null then perform private.admin_raise('invite_not_open'); end if;

  update public.tenant_invites set revoked_at = now() where id = p_invite_id returning * into v_row;
  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_admin_user_id, 'revoke_invite', v_row.tenant_id, jsonb_build_object('invite_id', v_row.id, 'email', v_row.email));
  return v_row;
end $$;

create function public.admin_reissue_invite(p_admin_user_id uuid, p_invite_id uuid)
returns public.tenant_invites
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.tenant_invites;
  v_row public.tenant_invites;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_invite_id is null then perform private.admin_raise('invalid_input', 'invite_id'); end if;
  -- Lock order: tenant, then invite (same as admin_delete_tenant and accept_invite), so they never deadlock.
  select * into v_old from public.tenant_invites where id = p_invite_id;
  if not found then perform private.admin_raise('not_found'); end if;
  perform 1 from public.tenants where id = v_old.tenant_id for share;
  select * into v_old from public.tenant_invites where id = p_invite_id for update;
  if not found then perform private.admin_raise('not_found'); end if;
  if v_old.accepted_at is not null or v_old.revoked_at is not null then perform private.admin_raise('invite_not_open'); end if;

  update public.tenant_invites set revoked_at = now() where id = p_invite_id;
  insert into public.tenant_invites (tenant_id, email, role, invited_by)
  values (v_old.tenant_id, v_old.email, v_old.role, p_admin_user_id)
  returning * into v_row;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_admin_user_id, 'reissue_invite', v_old.tenant_id, jsonb_build_object(
    'old_invite_id', v_old.id, 'invite_id', v_row.id, 'email', v_old.email));
  return v_row;
end $$;

-- Send (or resend): sent_at = now(), expires_at = now() + 7 days. The invite must be open (not accepted, not
-- revoked); an expired one may be sent again. The row lock serialises concurrent sends of one invite, so the
-- count below cannot be raced past 5.
create function public.admin_send_invite(p_admin_user_id uuid, p_invite_id uuid)
returns table (id uuid, email text, tenant_slug text, tenant_name text, sent_at timestamptz, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_inv public.tenant_invites;
  v_tenant public.tenants;
  v_sends int;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_invite_id is null then perform private.admin_raise('invalid_input', 'invite_id'); end if;
  select * into v_inv from public.tenant_invites i where i.id = p_invite_id;
  if not found then perform private.admin_raise('not_found'); end if;
  select * into v_tenant from public.tenants t where t.id = v_inv.tenant_id for share;
  if not found then perform private.admin_raise('not_found'); end if;
  select * into v_inv from public.tenant_invites i where i.id = p_invite_id for update;
  if not found then perform private.admin_raise('not_found'); end if;
  if v_inv.accepted_at is not null or v_inv.revoked_at is not null then perform private.admin_raise('invite_not_open'); end if;
  -- accept_invite would refuse these anyway: do not email a link that cannot work
  if v_tenant.is_demo or exists (
       select 1 from auth.users u where lower(u.email) = v_inv.email and private.is_demo_only_account(u.id)) then
    perform private.admin_raise('invite_demo_account');
  end if;

  select count(*)::int into v_sends from private.admin_audit a
  where a.tenant_id = v_inv.tenant_id and a.action = 'send_invite'
    and a.details ->> 'invite_id' = p_invite_id::text and a.at > now() - interval '1 hour';
  if v_sends >= 5 then perform private.admin_raise('invite_rate_limited'); end if;

  update public.tenant_invites i set sent_at = now(), expires_at = now() + interval '7 days'
  where i.id = p_invite_id returning * into v_inv;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_admin_user_id, 'send_invite', v_inv.tenant_id, jsonb_build_object(
    'invite_id', v_inv.id, 'email', v_inv.email, 'expires_at', v_inv.expires_at));

  return query select v_inv.id, v_inv.email, v_tenant.slug, v_tenant.name, v_inv.sent_at, v_inv.expires_at;
end $$;

-- ============================================================ invites (invitee side)
-- The caller's confirmed email, lower-cased; null when there is none.
create function private.my_verified_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(btrim(u.email)) from auth.users u
  where u.id = (select auth.uid()) and u.email_confirmed_at is not null;
$$;
revoke all on function private.my_verified_email() from public, anon, authenticated;

create function private.has_password(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select u.encrypted_password <> '' from auth.users u where u.id = p_user_id), false);
$$;
revoke all on function private.has_password(uuid) from public, anon, authenticated;

-- Does the caller have a password? The invite page asks this to know whether to show "set a password" first.
create function public.my_has_password() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_password((select auth.uid()));
$$;
revoke all on function public.my_has_password() from public, anon;
grant execute on function public.my_has_password() to authenticated;

create function public.my_open_invites()
returns table (id uuid, tenant_name text, tenant_slug text, expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then perform private.invite_raise('forbidden'); end if;
  -- a demo-only account is never offered an invite (accept_invite would refuse it)
  if private.is_demo_only_account(v_uid) then return; end if;
  return query
    select i.id, t.name, t.slug, i.expires_at
    from public.tenant_invites i
    join public.tenants t on t.id = i.tenant_id
    where i.email = private.my_verified_email()
      and i.accepted_at is null and i.revoked_at is null
      and i.sent_at is not null and i.expires_at >= now()
      and not t.is_demo
    order by i.expires_at, i.id;
end $$;

create function public.accept_invite(p_invite_id uuid, p_display_name text)
returns table (tenant_slug text, tenant_name text, member_role text)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(p_display_name);
  v_email text;
  v_inv public.tenant_invites;
  v_tenant public.tenants;
  v_role text;
begin
  if v_uid is null then perform private.invite_raise('forbidden'); end if;
  if p_invite_id is null then perform private.invite_raise('invalid_input', 'invite_id'); end if;
  -- same rules as update_my_display_name
  if v_name is null or length(v_name) not between 1 and 40
     or v_name ~ '[[:cntrl:]\u200e\u200f\u202a-\u202e\u2066-\u2069]' then
    perform private.invite_raise('invalid_input', 'display_name');
  end if;
  v_email := private.my_verified_email();
  if v_email is null then perform private.invite_raise('email_not_verified'); end if;

  select * into v_inv from public.tenant_invites i where i.id = p_invite_id;
  if not found then perform private.invite_raise('invite_not_found'); end if;
  if v_inv.email <> v_email then perform private.invite_raise('invite_email_mismatch'); end if;

  -- Lock order: tenant (share), then invite. admin_delete_tenant locks the tenant first, so a delete that
  -- races with us either wins (the invite is gone: invite_not_found) or waits for our commit and then sees
  -- a member row (tenant_not_empty).
  select * into v_tenant from public.tenants t where t.id = v_inv.tenant_id for share;
  if not found then perform private.invite_raise('invite_not_found'); end if;
  select * into v_inv from public.tenant_invites i where i.id = p_invite_id for update;
  if not found then perform private.invite_raise('invite_not_found'); end if;

  if v_inv.accepted_at is not null then perform private.invite_raise('invite_accepted'); end if;
  if v_inv.revoked_at is not null then perform private.invite_raise('invite_revoked'); end if;
  if v_inv.sent_at is null then perform private.invite_raise('invite_not_sent'); end if;
  if v_inv.expires_at < now() then perform private.invite_raise('invite_expired'); end if;
  if v_tenant.is_demo or private.is_demo_only_account(v_uid) then perform private.invite_raise('invite_demo'); end if;
  -- an invited user arrives through an email link with no password: they must set one before owning a restaurant
  if not private.has_password(v_uid) then perform private.invite_raise('invite_password_required'); end if;

  select m.role into v_role from public.tenant_members m
  where m.tenant_id = v_inv.tenant_id and m.user_id = v_uid for update;
  if not found then
    insert into public.tenant_members (tenant_id, user_id, role, display_name)
    values (v_inv.tenant_id, v_uid, 'owner', v_name);
  elsif v_role <> 'owner' then
    update public.tenant_members m set role = 'owner' where m.tenant_id = v_inv.tenant_id and m.user_id = v_uid;
    insert into private.admin_audit (admin_user_id, action, tenant_id, details)
    values (v_uid, 'promote_to_owner', v_inv.tenant_id, jsonb_build_object(
      'invite_id', v_inv.id, 'user_id', v_uid, 'role_from', v_role, 'role_to', 'owner'));
  end if;

  update public.tenant_invites i set accepted_at = now() where i.id = p_invite_id;
  -- the actor is the invitee, not an admin: admin_user_id holds the acting user id
  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (v_uid, 'accept_invite', v_inv.tenant_id, jsonb_build_object(
    'invite_id', v_inv.id, 'email', v_inv.email, 'user_id', v_uid, 'previous_role', v_role));

  return query select v_tenant.slug, v_tenant.name, 'owner'::text;
end $$;

-- ============================================================ grants
-- Supabase's default privileges give every new function to anon, authenticated and service_role, so each one is
-- revoked explicitly, then granted to the one role that may call it.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'admin\_%' or p.proname = 'set_tenant_currency')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end $$;

revoke all on function public.my_open_invites() from public, anon;
grant execute on function public.my_open_invites() to authenticated;
revoke all on function public.accept_invite(uuid, text) from public, anon;
grant execute on function public.accept_invite(uuid, text) to authenticated;
