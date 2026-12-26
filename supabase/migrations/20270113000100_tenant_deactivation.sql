-- Spec 009 amendment 3 (009c1), part 2 of 3: deactivating a restaurant.
--
--   A. tenants.deactivated_at (select grant for anon and authenticated: public pages and the gate read it; no client
--      update grant on it or on any billing column).
--   B. Error codes: AD010 tenant_deactivated, AD011 tenant_is_demo (admin_raise), MG018 (manage_raise), IV011
--      (invite_raise), RS011 (res_raise), QU010 (qu_raise). AD012 came with the billing migration.
--   C. private.tenant_is_active(tenant) and ADR 0014's "one place" rule extended from the member to the tenant:
--      is_member and has_role return false, member_context returns no row, and every function that read
--      tenant_members.active directly (manage_access, manage_open_session, touch_member_seen, update_my_display_name)
--      checks it too. pgTAP 027 scans pg_proc for any reader that does not.
--   D. The public booking and queue helpers (res_public_tenant, qu_public_tenant) refuse a deactivated tenant (RS011,
--      QU010). The guest-link readers (reservation_lookup, reservation_cancel_guest, queue_live, queue_leave) do not
--      use them and keep working. queue_live gains restaurant_phone (dropped and recreated).
--   E. Invites: admin_invite_owner, admin_send_invite (AD010), manage_invite_staff (MG018), accept_invite (IV011).
--   F. admin_set_tenant_active (deactivate or reactivate, audited, demo refused) and
--      admin_tenant_deactivation_impact (counts only).
--   G. admin_list_tenants (dropped and recreated: billing fields, deactivated_at, p_status, p_billing) and
--      admin_get_tenant (the detail reader: the fields no client may read).

-- ================================================================== A. column
alter table public.tenants add column deactivated_at timestamptz;
grant select (deactivated_at) on public.tenants to anon, authenticated;

-- ================================================================== B. error codes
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
        when 'tenant_deactivated' then 'AD010'
        when 'tenant_is_demo' then 'AD011'
        when 'stale_billing' then 'AD012'
        end,
      hint = case p_code
        when 'forbidden' then 'Not allowed'
        when 'open_orders' then 'Close or cancel the open orders first'
        when 'tenant_not_empty' then 'Only an empty restaurant can be deleted'
        when 'invite_rate_limited' then 'This invite was sent 5 times in the last hour'
        when 'tenant_deactivated' then 'This restaurant is deactivated'
        when 'tenant_is_demo' then 'The demo restaurant cannot be deactivated'
        when 'stale_billing' then 'The billing date changed since you loaded the page'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;

create or replace function private.manage_raise(p_code text, p_detail text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'hours_overlap' then 'MG001'
        when 'category_not_empty' then 'MG002'
        when 'area_not_empty' then 'MG003'
        when 'map_conflict' then 'MG004'
        when 'stale_version' then 'MG005'
        when 'table_in_use' then 'MG006'
        when 'last_owner' then 'MG007'
        when 'timezone_blocked' then 'MG008'
        when 'too_many_public_dishes' then 'MG009'
        when 'not_found' then 'MG010'
        when 'invite_exists' then 'MG011'
        when 'invite_not_open' then 'MG012'
        when 'invite_rate_limited' then 'MG013'
        when 'demo_locked' then 'MG014'
        when 'activity_invalid_filter' then 'MG015'
        when 'activity_order_not_found' then 'MG016'
        when 'reauth_required' then 'MG017'
        when 'tenant_deactivated' then 'MG018'
        else 'MG099' end,
      hint = case p_code
        when 'forbidden' then 'Not allowed for your role'
        when 'last_owner' then 'A restaurant always keeps one active owner'
        when 'demo_locked' then 'Demo: this cannot be changed'
        when 'invite_rate_limited' then 'This invite was sent 5 times in the last hour'
        when 'reauth_required' then 'Enter your password to open the manage area'
        when 'tenant_deactivated' then 'This restaurant is deactivated'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;

create or replace function private.invite_raise(p_code text, p_detail text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $$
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
        when 'member_turned_off' then 'IV010'
        when 'tenant_deactivated' then 'IV011'
        end,
      hint = case p_code when 'forbidden' then 'Not allowed' when 'invalid_input' then 'invalid input'
        else 'This invitation cannot be used' end,
      detail = coalesce(p_detail, '');
end $$;

create or replace function private.res_raise(p_code text, p_detail text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'not_found' then 'RS001'
        when 'booking_closed' then 'RS002'
        when 'slot_unavailable' then 'RS003'
        when 'slot_taken' then 'RS004'
        when 'table_unavailable' then 'RS005'
        when 'table_occupied' then 'RS006'
        when 'invalid_transition' then 'RS007'
        when 'limit_reached' then 'RS008'
        when 'too_early' then 'RS009'
        when 'already_started' then 'RS010'
        when 'tenant_deactivated' then 'RS011'
        else 'RS099' end,
      hint = case p_code
        when 'slot_taken' then 'That time was just taken'
        when 'booking_closed' then 'Online booking is closed, please call'
        when 'forbidden' then 'Not allowed for your role'
        when 'not_found' then 'Not found'
        when 'tenant_deactivated' then 'This restaurant is temporarily closed'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;

create or replace function private.qu_raise(p_code text, p_detail text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'not_found' then 'QU001'
        when 'queue_closed' then 'QU002'
        when 'queue_full' then 'QU003'
        when 'limit_reached' then 'QU004'
        when 'invalid_transition' then 'QU005'
        when 'table_unavailable' then 'QU006'
        when 'table_occupied' then 'QU007'
        when 'too_early' then 'QU008'
        when 'invalid_subscription' then 'QU009'
        when 'tenant_deactivated' then 'QU010'
        else 'QU099' end,
      hint = case p_code
        when 'queue_full' then 'The queue is full, please ask at the door'
        when 'queue_closed' then 'The queue is closed'
        when 'forbidden' then 'Not allowed for your role'
        when 'not_found' then 'Not found'
        when 'tenant_deactivated' then 'This restaurant is temporarily closed'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;

-- ================================================================== C. a deactivated tenant has no staff access
-- stable, security definer, no client grant: it is called by the other definers, which run as the owner.
-- An unknown tenant is not active (fail closed).
create function private.tenant_is_active(p_tenant_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.tenants t where t.id = p_tenant_id and t.deactivated_at is null);
$$;
revoke all on function private.tenant_is_active(uuid) from public, anon, authenticated;

create or replace function private.is_member(p_tenant_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.tenant_members m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.active
      and private.tenant_is_active(p_tenant_id)
  );
$$;

create or replace function private.has_role(p_tenant_id uuid, p_roles public.tenant_role[]) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.tenant_members m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
      and m.active and m.role = any (p_roles)
      and private.tenant_is_active(p_tenant_id)
  );
$$;

create or replace function public.member_context(p_tenant_id uuid)
 RETURNS TABLE(role tenant_role, display_name text, plan_code text, features text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
  select m.role, m.display_name, t.plan_code,
    coalesce((select array_agg(f.feature order by f.feature) from public.plan_features f where f.plan_code = t.plan_code),
             '{}'::text[])
  from public.tenant_members m
  join public.tenants t on t.id = m.tenant_id
  where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.active
    and private.tenant_is_active(p_tenant_id);
$$;

create or replace function public.update_my_display_name(p_tenant_id uuid, p_name text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(p_name);
begin
  if v_uid is null or p_tenant_id is null
     or not exists (select 1 from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = v_uid and m.active
                     and private.tenant_is_active(p_tenant_id)) then
    perform private.account_raise('forbidden');
  end if;
  -- a demo-only account, or the demo tenant's row of any account: demo profiles are shared (spec 013 AC 5)
  if private.is_demo_only_account(v_uid)
     or exists (select 1 from public.tenants t where t.id = p_tenant_id and t.is_demo) then
    perform private.account_raise('demo_account_locked');
  end if;
  -- no control or bidirectional-override characters: the name is shown to colleagues on tickets and bills
  if v_name is null or length(v_name) not between 1 and 40
     or v_name ~ '[[:cntrl:]\u200e\u200f\u202a-\u202e\u2066-\u2069]' then
    perform private.account_raise('invalid_input', 'name');
  end if;
  update public.tenant_members set display_name = v_name
  where tenant_id = p_tenant_id and user_id = v_uid;
  return v_name;
end $$;

create or replace function public.touch_member_seen(p_tenant_id uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
  update public.tenant_members m set last_seen_at = now()
  where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.active
    and private.tenant_is_active(p_tenant_id)
    and (m.last_seen_at is null or m.last_seen_at < now() - interval '5 minutes');
$$;

create or replace function private.manage_access(p_tenant_id uuid, p_feature text DEFAULT 'menu_admin'::text)
 RETURNS tenant_role
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare v_role public.tenant_role;
begin
  perform private.pos_require_role(p_tenant_id, array['owner', 'manager']::public.tenant_role[], p_feature);
  select m.role into v_role from public.tenant_members m
  where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.active
    and private.tenant_is_active(p_tenant_id);
  return v_role;
end $$;

create or replace function public.manage_open_session(p_tenant_id uuid, p_password text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_uid uuid := (select auth.uid());
  v_sid uuid := private.jwt_session_id();
begin
  perform private.manage_access(p_tenant_id);       -- 42501 / PL001 before any attempt is counted
  if v_uid is null or v_sid is null or not private.auth_session_alive(v_uid, v_sid) then
    perform private.manage_raise('forbidden', 'session');
  end if;
  -- A deactivation commits first (then this finds no active tenant) or waits for this transaction (then its session
  -- revoke sees the row inserted below): the tenant row is share-locked before the membership, then the session row.
  perform 1 from public.tenants t where t.id = p_tenant_id and t.deactivated_at is null for share;
  if not found then perform private.manage_raise('forbidden'); end if;
  -- Lock the membership (shared) so a turn-off or demotion cannot slip between this check and the insert below:
  -- its trigger then runs after this transaction and revokes the new row too. Same order as the trigger (member, session).
  perform 1 from public.tenant_members m
  where m.tenant_id = p_tenant_id and m.user_id = v_uid and m.active and m.role in ('owner', 'manager')
    and private.tenant_is_active(p_tenant_id) for share;
  if not found then perform private.manage_raise('forbidden'); end if;  -- turned off or demoted since the check above
  if not private.verify_my_password(p_password) then return false; end if;  -- PW001 after 5 wrong in 15 min
  delete from private.manage_sessions where issued_at < now() - interval '8 hours';
  insert into private.manage_sessions (user_id, tenant_id, session_id, issued_at, last_seen_at, revoked_at)
  values (v_uid, p_tenant_id, v_sid, now(), now(), null)
  on conflict (user_id, tenant_id, session_id)
    do update set issued_at = now(), last_seen_at = now(), revoked_at = null;
  return true;
end $$;

-- ================================================================== D. public booking and queue
create or replace function private.res_public_tenant(p_slug text, p_need_feature boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $$
declare v_id uuid; v_off boolean;
begin
  select t.id, t.deactivated_at is not null into v_id, v_off from public.tenants t where t.slug = p_slug;
  if not found then perform private.res_raise('not_found'); end if;
  if v_off then perform private.res_raise('tenant_deactivated'); end if;
  if p_need_feature and not private.tenant_has_feature(v_id, 'reservations') then
    perform private.plan_raise('feature_not_in_plan', 'reservations');
  end if;
  return v_id;
end $$;

create or replace function private.qu_public_tenant(p_slug text, p_need_feature boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $$
declare v_id uuid; v_off boolean;
begin
  select t.id, t.deactivated_at is not null into v_id, v_off from public.tenants t where t.slug = p_slug;
  if not found then perform private.qu_raise('not_found'); end if;
  if v_off then perform private.qu_raise('tenant_deactivated'); end if;
  if p_need_feature and not private.tenant_has_feature(v_id, 'queue') then
    perform private.plan_raise('feature_not_in_plan', 'queue');
  end if;
  return v_id;
end $$;

-- queue_live gains restaurant_phone at the end (the restaurant's public number, from tenants.phone). The return type
-- changes, so it is dropped and recreated with the same grants. It does not use qu_public_tenant: the guest's own link
-- keeps working on a deactivated tenant.
drop function public.queue_live(text, text);
create function public.queue_live(p_slug text, p_token text)
 RETURNS TABLE(status text, queue_position integer, groups_ahead integer, party integer, name text, joined_at timestamp with time zone, table_label text, restaurant_name text, restaurant_phone text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
#variable_conflict use_column
declare
  v_e public.queue_entries;
  v_rank int;
begin
  if p_slug is null or p_token is null or p_token !~ '^[0-9a-f]{32}$' then perform private.qu_raise('not_found'); end if;
  select e.* into v_e
  from public.queue_entries e
  join public.tenants t on t.id = e.tenant_id
  join public.queue_entry_secrets s on s.tenant_id = e.tenant_id and s.entry_id = e.id
  where t.slug = p_slug and s.access_token_hash = extensions.digest(p_token, 'sha256');
  if not found then perform private.qu_raise('not_found'); end if;
  v_rank := private.qu_rank(v_e);
  return query
  select private.qu_status(v_e), v_rank, v_rank - 1, v_e.party, v_e.name, v_e.joined_at,
    case when private.qu_status(v_e) in ('called', 'seated') then
      (select d.label from public.dining_tables d where d.tenant_id = v_e.tenant_id and d.id = v_e.table_id) end,
    (select t.name from public.tenants t where t.id = v_e.tenant_id),
    (select t.phone from public.tenants t where t.id = v_e.tenant_id);
end $$;
revoke all on function public.queue_live(text, text) from public, anon, authenticated, service_role;
grant execute on function public.queue_live(text, text) to anon, authenticated;

-- ================================================================== E. invites
create or replace function public.admin_invite_owner(p_admin_user_id uuid, p_tenant_id uuid, p_email text)
 RETURNS tenant_invites
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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
  if exists (select 1 from public.tenants t where t.id = p_tenant_id and t.deactivated_at is not null) then
    perform private.admin_raise('tenant_deactivated');
  end if;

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

create or replace function public.admin_send_invite(p_admin_user_id uuid, p_invite_id uuid)
 RETURNS TABLE(id uuid, email text, tenant_slug text, tenant_name text, sent_at timestamp with time zone, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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
  if v_tenant.deactivated_at is not null then perform private.admin_raise('tenant_deactivated'); end if;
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

create or replace function public.manage_invite_staff(p_tenant_id uuid, p_email text, p_role text)
 RETURNS TABLE(invite_id uuid, email text, role text, tenant_slug text, tenant_name text, sent_at timestamp with time zone, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
#variable_conflict use_column
declare
  v_actor public.tenant_role;
  v_email text := lower(btrim(p_email));
  v_t public.tenants;
  v_user uuid;
  v_limit int;
  v_inv public.tenant_invites;
  v_expired uuid[];
begin
  -- a deactivated restaurant's staff have no access (is_member), so this is checked before the gate to give them MG018
  -- and not a bare 42501. deactivated_at is public data (anon can read it), so this reveals nothing.
  if exists (select 1 from public.tenants t where t.id = p_tenant_id and t.deactivated_at is not null) then
    perform private.manage_raise('tenant_deactivated');
  end if;
  v_actor := private.manage_require(p_tenant_id);
  -- the lock comes right after the gate, and the gate runs again after it: a caller who waited for another writer
  -- (who may have demoted, turned off or removed them) is checked against what that writer committed
  perform private.staff_lock(p_tenant_id);
  v_actor := private.manage_require(p_tenant_id);
  if v_email is null or length(v_email) not between 3 and 320 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    perform private.manage_raise('invalid_input', 'email');
  end if;
  if p_role is null or not private.is_staff_role(p_role) then perform private.manage_raise('invalid_input', 'role'); end if;
  select * into v_t from public.tenants t where t.id = p_tenant_id;
  if v_t.is_demo then perform private.manage_raise('demo_locked', 'invites'); end if;
  if p_role = 'owner' then perform private.manage_raise('forbidden', 'owner_invite'); end if;
  if not private.staff_can_manage(v_actor, p_role) then perform private.manage_raise('forbidden', 'role_rule'); end if;
  perform private.staff_plan_fit(p_tenant_id, p_role);
  -- a shared demo login never joins a real restaurant
  select u.id into v_user from auth.users u where lower(u.email) = v_email limit 1;
  if v_user is not null and private.is_demo_only_account(v_user) then
    perform private.manage_raise('demo_locked', 'demo_account');
  end if;

  if v_user is not null and exists (select 1 from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = v_user) then
    perform private.manage_raise('invalid_input', 'already_member');
  end if;
  if exists (select 1 from public.tenant_invites i
             where i.tenant_id = p_tenant_id and i.email = v_email and i.accepted_at is null and i.revoked_at is null
               and (i.expires_at is null or i.expires_at >= now())) then
    perform private.manage_raise('invite_exists');
  end if;
  perform private.staff_send_cap(p_tenant_id);
  v_limit := private.tenant_limit(p_tenant_id, 'max_staff');
  if v_limit is not null and private.staff_count(p_tenant_id) + 1 > v_limit then
    perform private.plan_raise('limit_reached', 'max_staff');
  end if;

  -- an expired open invite for this email holds the unique index: close it first (as admin_invite_owner does)
  with closed as (
    update public.tenant_invites i set revoked_at = now()
    where i.tenant_id = p_tenant_id and i.email = v_email and i.accepted_at is null and i.revoked_at is null
      and i.expires_at is not null and i.expires_at < now()
    returning i.id)
  select coalesce(array_agg(closed.id), '{}') into v_expired from closed;

  begin
    insert into public.tenant_invites (tenant_id, email, role, invited_by, sent_at, expires_at)
    values (p_tenant_id, v_email, p_role, (select auth.uid()), now(), now() + interval '7 days')
    returning * into v_inv;
  exception when unique_violation then
    -- the platform admin's admin_invite_owner takes no staff lock and may have just created one for this email
    perform private.manage_raise('invite_exists');
  end;

  perform private.staff_audit(p_tenant_id, 'invite_staff', jsonb_build_object(
    'invite_id', v_inv.id, 'email', v_email, 'role', p_role, 'revoked_expired_invite_ids', to_jsonb(v_expired)));
  perform private.staff_audit(p_tenant_id, 'send_invite', jsonb_build_object(
    'invite_id', v_inv.id, 'email', v_email, 'expires_at', v_inv.expires_at));
  return query select v_inv.id, v_inv.email, v_inv.role, v_t.slug, v_t.name, v_inv.sent_at, v_inv.expires_at;
end $$;

create or replace function public.accept_invite(p_invite_id uuid, p_display_name text)
 RETURNS TABLE(tenant_slug text, tenant_name text, member_role text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(p_display_name);
  v_email text;
  v_inv public.tenant_invites;
  v_tenant public.tenants;
  v_member public.tenant_members;
  v_limit int;
  v_role text;
  v_previous text;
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

  -- Lock order: tenant (share), staff lock, invite. admin_delete_tenant locks the tenant first, so a delete that
  -- races with us either wins (the invite is gone: invite_not_found) or waits for our commit and then sees
  -- a member row (tenant_not_empty). The staff lock comes before the invite row so that the staff functions,
  -- which take the staff lock and then the invite row, can never deadlock with us.
  select * into v_tenant from public.tenants t where t.id = v_inv.tenant_id for share;
  if not found then perform private.invite_raise('invite_not_found'); end if;
  perform private.staff_lock(v_inv.tenant_id);
  select * into v_inv from public.tenant_invites i where i.id = p_invite_id for update;
  if not found then perform private.invite_raise('invite_not_found'); end if;

  if v_inv.accepted_at is not null then perform private.invite_raise('invite_accepted'); end if;
  if v_inv.revoked_at is not null then perform private.invite_raise('invite_revoked'); end if;
  if v_inv.sent_at is null then perform private.invite_raise('invite_not_sent'); end if;
  if v_inv.expires_at < now() then perform private.invite_raise('invite_expired'); end if;
  if v_tenant.deactivated_at is not null then perform private.invite_raise('tenant_deactivated'); end if;  -- IV011
  if v_tenant.is_demo or private.is_demo_only_account(v_uid) then perform private.invite_raise('invite_demo'); end if;
  -- an invited user arrives through an email link with no password: they must set one before joining a restaurant
  if not private.has_password(v_uid) then perform private.invite_raise('invite_password_required'); end if;

  select * into v_member from public.tenant_members m
  where m.tenant_id = v_inv.tenant_id and m.user_id = v_uid for update;
  if not found then
    -- a new member takes a seat: (count without this invite) + 1 > max. This invite is open and unexpired (checked
    -- above), so it is inside staff_count and the count without it is staff_count - 1.
    v_limit := private.tenant_limit(v_inv.tenant_id, 'max_staff');
    if v_limit is not null and (private.staff_count(v_inv.tenant_id) - 1) + 1 > v_limit then
      perform private.plan_raise('limit_reached', 'max_staff');
    end if;
    if v_inv.role <> 'owner' then perform private.staff_plan_fit(v_inv.tenant_id, v_inv.role); end if;
    insert into public.tenant_members (tenant_id, user_id, role, display_name)
    values (v_inv.tenant_id, v_uid, v_inv.role::public.tenant_role, v_name);
    v_role := v_inv.role;
  elsif not v_member.active then
    -- a turned-off member is turned on by a manager, never by an invite
    perform private.invite_raise('member_turned_off');
  else
    v_previous := v_member.role::text;
    v_role := v_previous;
    -- an owner invite promotes an existing member; any other invite never changes an existing member's role
    if v_inv.role = 'owner' and v_previous <> 'owner' then
      update public.tenant_members m set role = 'owner' where m.id = v_member.id;
      v_role := 'owner';
      insert into private.admin_audit (admin_user_id, action, tenant_id, details)
      values (v_uid, 'promote_to_owner', v_inv.tenant_id, jsonb_build_object(
        'invite_id', v_inv.id, 'user_id', v_uid, 'role_from', v_previous, 'role_to', 'owner'));
    end if;
  end if;

  update public.tenant_invites i set accepted_at = now() where i.id = p_invite_id;
  -- the actor is the invitee, not an admin: admin_user_id holds the acting user id
  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (v_uid, 'accept_invite', v_inv.tenant_id, jsonb_build_object(
    'invite_id', v_inv.id, 'email', v_inv.email, 'user_id', v_uid, 'previous_role', v_previous, 'role', v_role));

  return query select v_tenant.slug, v_tenant.name, v_role;
end $$;

-- ================================================================== F. deactivate and reactivate
-- The tenant row is locked FOR NO KEY UPDATE: it does not block the foreign-key checks of inserts into the tenant's
-- other tables (a /manage write holding its manage_sessions row cannot deadlock with this function), and it still
-- conflicts with the FOR SHARE locks of the invite functions and manage_open_session.
-- One audit row per change (deactivate_tenant or reactivate_tenant, details: the optional reason, up to 200
-- characters); setting the current state again is a no-op with no row and no broadcast. Deactivating keeps every
-- row, revokes every live /manage session of the tenant in the same transaction (a reactivation does not bring them
-- back) and sends one plan broadcast: open /pos and /manage screens refresh and the gate answers. The demo tenant
-- is refused: the nightly reset owns it. Returns the new deactivated_at (null when active).
create function public.admin_set_tenant_active(p_admin_user_id uuid, p_tenant_id uuid, p_active boolean, p_reason text default null)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_t public.tenants;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if p_active is null then perform private.admin_raise('invalid_input', 'active'); end if;
  if v_reason is not null and length(v_reason) > 200 then perform private.admin_raise('invalid_input', 'reason'); end if;

  select * into v_t from public.tenants t where t.id = p_tenant_id for no key update;
  if not found then perform private.admin_raise('not_found'); end if;
  if v_t.is_demo then perform private.admin_raise('tenant_is_demo'); end if;

  if p_active then
    if v_t.deactivated_at is null then return null; end if;  -- already active: nothing to do
    update public.tenants t set deactivated_at = null where t.id = p_tenant_id;
  else
    if v_t.deactivated_at is not null then return v_t.deactivated_at; end if;  -- already deactivated
    update public.tenants t set deactivated_at = now() where t.id = p_tenant_id returning t.deactivated_at into v_t.deactivated_at;
    update private.manage_sessions s set revoked_at = now() where s.tenant_id = p_tenant_id and s.revoked_at is null;
  end if;
  perform private.notify_plan(p_tenant_id);
  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_admin_user_id, case when p_active then 'reactivate_tenant' else 'deactivate_tenant' end, p_tenant_id,
          case when v_reason is null then '{}'::jsonb else jsonb_build_object('reason', v_reason) end);
  return case when p_active then null else v_t.deactivated_at end;
end $$;

-- What a deactivation touches, for the confirmation dialog. Counts only, no names.
create function public.admin_tenant_deactivation_impact(p_admin_user_id uuid, p_tenant_id uuid)
returns table (open_orders bigint, upcoming_bookings bigint, waiting_queue bigint, active_staff bigint)
language plpgsql stable security definer set search_path = ''
as $$
declare v_tz text;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  select t.timezone into v_tz from public.tenants t where t.id = p_tenant_id;
  if not found then perform private.admin_raise('not_found'); end if;
  return query select
    (select count(*) from public.orders o where o.tenant_id = p_tenant_id and o.status = 'open'),
    -- from the start of today in the tenant's time zone
    (select count(*) from public.reservations r
      where r.tenant_id = p_tenant_id and r.status in ('requested', 'booked')
        and r.starts_at >= ((now() at time zone v_tz)::date::timestamp at time zone v_tz)),
    (select count(*) from public.queue_entries e
      where e.tenant_id = p_tenant_id and e.status = 'waiting' and e.expires_at > now()),
    (select count(*) from public.tenant_members m where m.tenant_id = p_tenant_id and m.active);
end $$;

-- ================================================================== G. readers
-- The tenant list: the old columns, then the billing fields, deactivated_at and the derived billing state.
-- p_status: active | deactivated | all. p_billing: all | due_soon | overdue | complimentary | not_set.
-- The defaults keep the old behaviour (everything); the admin page passes its own.
drop function public.admin_list_tenants(uuid, text, integer, integer);
create function public.admin_list_tenants(
  p_admin_user_id uuid, p_search text default null, p_limit integer default 50, p_offset integer default 0,
  p_status text default 'all', p_billing text default 'all')
returns table (
  id uuid, name text, slug text, timezone text, plan_code text, is_demo boolean, currency text, currency_symbol text,
  symbol_position text, symbol_space boolean, decimal_separator text, thousands_separator text,
  created_at timestamptz, owner_state text, total_count bigint,
  billing_period text, next_billing_on date, billing_anchor_day integer, complimentary boolean,
  deactivated_at timestamptz, billing_state text, billing_days integer)
language plpgsql stable security definer set search_path = ''
as $$
declare v_like text;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_limit is null or p_limit not between 1 and 200 then perform private.admin_raise('invalid_input', 'limit'); end if;
  if p_offset is null or p_offset < 0 then perform private.admin_raise('invalid_input', 'offset'); end if;
  if p_status is null or p_status not in ('active', 'deactivated', 'all') then perform private.admin_raise('invalid_input', 'status'); end if;
  if p_billing is null or p_billing not in ('all', 'due_soon', 'overdue', 'complimentary', 'not_set') then
    perform private.admin_raise('invalid_input', 'billing');
  end if;
  v_like := case when nullif(btrim(p_search), '') is null then null
    else '%' || replace(replace(replace(btrim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  return query
    select t.id, t.name, t.slug, t.timezone, t.plan_code::text, t.is_demo,
           t.currency, t.currency_symbol, t.symbol_position, t.symbol_space,
           t.decimal_separator, t.thousands_separator, t.created_at,
           -- an ACTIVE owner row in tenant_members, never accepted_at (spec 010 AC 10)
           case
             when exists (select 1 from public.tenant_members m where m.tenant_id = t.id and m.role = 'owner' and m.active) then 'has_owner'
             when exists (select 1 from public.tenant_invites i
                          where i.tenant_id = t.id and i.accepted_at is null and i.revoked_at is null
                            and (i.expires_at is null or i.expires_at >= now())) then 'invite_open'
             else 'no_owner' end,
           count(*) over (),
           t.billing_period, t.next_billing_on, t.billing_anchor_day, t.complimentary, t.deactivated_at,
           b.state, b.days
    from public.tenants t
    cross join lateral private.billing_state((now() at time zone t.timezone)::date, t.complimentary, t.next_billing_on) b
    where (v_like is null or t.name ilike v_like or t.slug ilike v_like)
      and (p_status = 'all' or (p_status = 'active') = (t.deactivated_at is null))
      and (p_billing = 'all' or b.state = p_billing)
    order by t.created_at, t.id
    limit p_limit offset p_offset;
end $$;

-- The detail page's reader: the fields no client may read (created_at, billing, deactivated_at), the derived billing
-- state and the latest "Mark as paid" from the audit log (who and when; there is no payment table).
create function public.admin_get_tenant(p_admin_user_id uuid, p_tenant_id uuid)
returns table (
  id uuid, slug text, name text, created_at timestamptz,
  billing_period text, next_billing_on date, billing_anchor_day integer, complimentary boolean,
  deactivated_at timestamptz, billing_state text, billing_days integer, last_paid_at timestamptz, last_paid_by uuid)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  return query
    select t.id, t.slug, t.name, t.created_at,
           t.billing_period, t.next_billing_on, t.billing_anchor_day, t.complimentary, t.deactivated_at,
           b.state, b.days, p.at, p.admin_user_id
    from public.tenants t
    cross join lateral private.billing_state((now() at time zone t.timezone)::date, t.complimentary, t.next_billing_on) b
    left join lateral (
      select a.at, a.admin_user_id from private.admin_audit a
      where a.tenant_id = t.id and a.action = 'mark_tenant_paid'
      order by a.at desc, a.id limit 1) p on true
    where t.id = p_tenant_id;
  if not found then perform private.admin_raise('not_found'); end if;
end $$;

-- ================================================================== grants (ADR 0011: service role only)
revoke all on function public.admin_set_tenant_active(uuid, uuid, boolean, text) from public, anon, authenticated;
revoke all on function public.admin_tenant_deactivation_impact(uuid, uuid) from public, anon, authenticated;
revoke all on function public.admin_list_tenants(uuid, text, integer, integer, text, text) from public, anon, authenticated;
revoke all on function public.admin_get_tenant(uuid, uuid) from public, anon, authenticated;
grant execute on function public.admin_set_tenant_active(uuid, uuid, boolean, text) to service_role;
grant execute on function public.admin_tenant_deactivation_impact(uuid, uuid) to service_role;
grant execute on function public.admin_list_tenants(uuid, text, integer, integer, text, text) to service_role;
grant execute on function public.admin_get_tenant(uuid, uuid) to service_role;
