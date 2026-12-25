-- Spec 006 (manage), part 006a, task A1 of plan 006: staff. Turned-off members, staff roles on invites, the
-- max_staff limit with its lock, the staff definer functions and the demo rules.
--
--   * tenant_members.active (default true) and last_seen_at. private.is_member and private.has_role return false
--     for a turned-off member, in these two helpers only: every RLS policy, every definer (pos_require_role
--     included) and the realtime.messages policy follow. public.member_context returns no row for a turned-off
--     member (fail closed: the gate treats it as "not a member"); public.my_membership_off(tenant) tells the
--     gate which of the two it is, to show "Your access to <restaurant> is off".
--   * tenant_invites.role: owner (admin invites), manager, host, waiter. The allowed values live in ONE immutable
--     function, private.is_staff_role. Part 006k (kitchen) only has to replace three small functions:
--     private.is_staff_role, private.role_plan_feature, private.staff_can_manage and private.invitable_roles (and add
--     the enum value); on the TypeScript side INVITE_ROLES, STAFF_INVITE_ROLES, ROLE_PLAN_FEATURE and
--     MANAGER_MANAGED_ROLES in packages/shared/src/constants.ts.
--   * private.staff_lock / staff_count: one advisory lock per tenant, taken before the count by manage_invite_staff,
--     manage_resend_invite (of an expired invite), manage_set_member_active (turn on) and accept_invite. Every
--     other staff writer takes it too, so the last-owner rule cannot be raced. Each writer takes it right after
--     the first gate and runs the gate again after it, so a caller who waited is checked against what the other
--     writer committed. Lock order everywhere: tenant row (accept_invite only) -> staff lock -> invite or member
--     row. supabase/tests/concurrency/staff_lock.sh proves it with two sessions. The platform admin's invite
--     functions (admin_invite_owner, admin_send_invite, ...) take no staff lock and check no limit: an open owner
--     invite holds a seat in staff_count, but only accept_invite adds an active member, and it enforces max_staff
--     under the lock, so active seats cannot pass the limit.
--   * Staff definers, all authenticated, all through private.manage_require: owner or manager, plus the
--     `menu_admin` feature (a non-member and anon get 42501, a plan without the feature PL001):
--       manage_staff_summary(tenant)               plan, limit, counts and the roles the caller may invite
--       manage_list_staff(tenant)                  members with email, role, active, last_seen_at
--       manage_list_staff_invites(tenant)          open invites (not accepted, not revoked), with their state
--       manage_invite_staff(tenant, email, role)   creates the invite AND marks it sent (7 days)
--       manage_resend_invite(tenant, invite)       new sent_at/expires_at, at most 5 sends an hour
--       manage_revoke_invite(tenant, invite)
--       manage_set_member_role(tenant, member, role)
--       manage_set_member_active(tenant, member, active)
--       manage_remove_member(tenant, member)       deletes the membership; the account and history stay
--       manage_set_member_name(tenant, member, name)
--     and touch_member_seen(tenant): "Last active", written at most every 5 minutes, any active member.
--   * Q-Z rules (private.staff_can_manage): an owner manages every role; a manager manages host and waiter only.
--     Nobody changes their own role, turns themselves off or removes themselves (renaming yourself is allowed).
--     Only an owner invites or makes a manager. Nobody makes an owner here (owners come from the platform admin),
--     and a tenant owner can neither resend nor revoke an owner invite (forbidden, detail owner_invite).
--     The last active owner cannot be changed, turned off or removed (MG007); that check comes FIRST, so a
--     manager or the owner themselves get MG007 and not "forbidden" when the target is the only active owner.
--   * Roles offered fit the plan: manager needs menu_admin, host and waiter need pos (private.role_plan_feature).
--     Inviting, resending, accepting or changing to a role the plan cannot open gives PL001.
--   * max_staff (null = unlimited): count = active members (owners included) + open invites (not accepted, not
--     revoked, not expired). Invite refused when count + 1 > max; accept refused when (count without this invite)
--     + 1 > max; turn-on refused like an invite; all PL002 with detail max_staff.
--   * Demo tenant: invites, revokes, resends, role changes, turn-offs, removals and renames are refused with
--     demo_locked (MG014; detail members, invites or demo_account). Listing works. The demo reset restores
--     members (role, name, active, last_seen_at) and deletes invites.
--   * accept_invite takes the role from the invite (owner invites keep their promotion behaviour), never
--     re-activates a turned-off member (IV010 member_turned_off), enforces max_staff and the plan fit.
--
-- ERROR CODES (private.manage_raise; message, SQLSTATE, hint, detail). The spec's MG001..MG009 are all mapped
-- here so later parts only call the helper; this part raises MG007 and the codes marked +.
--
--   message                   SQLSTATE  meaning
--   forbidden                 42501     not allowed (detail: role_rule, self, owner_invite, owner_role)
--   invalid_input             22023     bad argument (detail: email, role, name, member_id, invite_id, active, already_member)
--   hours_overlap             MG001     (006b)
--   category_not_empty        MG002     (006b)
--   area_not_empty            MG003     (006c)
--   map_conflict              MG004     (006c)
--   stale_version             MG005     (006c)
--   table_in_use              MG006     (006c)
--   last_owner                MG007     the change would leave the tenant without an active owner
--   timezone_blocked          MG008     (006b)
--   too_many_public_dishes    MG009     (006e)
--   not_found                 MG010 +   no such member or invite in this tenant
--   invite_exists             MG011 +   an open, unexpired invite for this email exists
--   invite_not_open           MG012 +   the invite is accepted or revoked
--   invite_rate_limited       MG013 +   5 sends of this invite in the last hour, or (detail tenant) 20 sends by the tenant
--   demo_locked               MG014 +   the demo tenant's members and invites are read-only
-- and from the existing helpers: feature_not_in_plan PL001 and limit_reached PL002 (private.plan_raise),
-- member_turned_off IV010 (private.invite_raise, accept_invite).

-- ============================================================ columns
alter table public.tenant_members
  add column active boolean not null default true,
  add column last_seen_at timestamptz;

-- ============================================================ the one place: is_member / has_role
create or replace function private.is_member(p_tenant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_members m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.active
  );
$$;

create or replace function private.has_role(p_tenant_id uuid, p_roles public.tenant_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_members m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
      and m.active and m.role = any (p_roles)
  );
$$;

-- The gate's one call: no row for a turned-off member (fail closed), so every existing caller treats it as a
-- non-member. The gate asks my_membership_off to tell "off" from "never a member".
create or replace function public.member_context(p_tenant_id uuid)
returns table (role public.tenant_role, display_name text, plan_code text, features text[])
language sql stable security definer set search_path = '' as $$
  select m.role, m.display_name, t.plan_code,
    coalesce((select array_agg(f.feature order by f.feature) from public.plan_features f where f.plan_code = t.plan_code),
             '{}'::text[])
  from public.tenant_members m
  join public.tenants t on t.id = m.tenant_id
  where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.active;
$$;

-- True only for the caller's own membership of this tenant when it is turned off. False for anon, for a
-- non-member and for an active member: it reveals nothing about anyone else.
create function public.my_membership_off(p_tenant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_members m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and not m.active);
$$;
revoke all on function public.my_membership_off(uuid) from public, anon;
grant execute on function public.my_membership_off(uuid) to authenticated;

-- ============================================================ error helper
create function private.manage_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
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
        else 'MG099' end,
      hint = case p_code
        when 'forbidden' then 'Not allowed for your role'
        when 'last_owner' then 'A restaurant always keeps one active owner'
        when 'demo_locked' then 'Demo: this cannot be changed'
        when 'invite_rate_limited' then 'This invite was sent 5 times in the last hour'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.manage_raise(text, text) from public, anon, authenticated;

create or replace function private.invite_raise(p_code text, p_detail text default null) returns void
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
        when 'member_turned_off' then 'IV010'
        end,
      hint = case p_code when 'forbidden' then 'Not allowed' when 'invalid_input' then 'invalid input'
        else 'This invitation cannot be used' end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.invite_raise(text, text) from public, anon, authenticated;

-- ============================================================ staff roles (006k replaces these three)
-- Deliberately executable by everyone (the default): tenant_invites' CHECK calls it as whoever inserts.
create function private.is_staff_role(p_role text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_role in ('owner', 'manager', 'host', 'waiter'), false);
$$;

-- The plan feature a role needs to open anything. null = no feature rule (owner, unknown).
create function private.role_plan_feature(p_role text) returns text
language sql immutable set search_path = '' as $$
  select case p_role
    when 'manager' then 'menu_admin'
    when 'host' then 'pos'
    when 'waiter' then 'pos'
  end;
$$;

-- The roles a tenant manager or owner may pick from, in display order (manage_staff_summary filters them by plan and
-- by who is asking). Never contains owner.
create function private.invitable_roles() returns text[]
language sql immutable set search_path = '' as $$
  select array['manager', 'host', 'waiter'];
$$;

-- Q-Z: may a member with role p_actor change (invite, set the role of, turn off, remove) a target of role p_target?
create function private.staff_can_manage(p_actor public.tenant_role, p_target text) returns boolean
language sql immutable set search_path = '' as $$
  select case p_actor::text
    when 'owner' then private.is_staff_role(p_target)
    when 'manager' then p_target in ('host', 'waiter')
    else false
  end;
$$;
revoke all on function private.role_plan_feature(text), private.staff_can_manage(public.tenant_role, text),
  private.invitable_roles() from public, anon, authenticated;

alter table public.tenant_invites drop constraint tenant_invites_role_check;
alter table public.tenant_invites add constraint tenant_invites_role_check check (private.is_staff_role(role));

-- ============================================================ staff lock and count
create function private.staff_lock(p_tenant_id uuid) returns void
language sql security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('staff:' || p_tenant_id::text, 0));
$$;

create function private.staff_active_members(p_tenant_id uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.tenant_members m where m.tenant_id = p_tenant_id and m.active;
$$;

-- Open = not accepted, not revoked, not expired (an unsent one has no expiry yet and counts).
create function private.staff_open_invites(p_tenant_id uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.tenant_invites i
  where i.tenant_id = p_tenant_id and i.accepted_at is null and i.revoked_at is null
    and (i.expires_at is null or i.expires_at >= now());
$$;

create function private.staff_count(p_tenant_id uuid) returns int
language sql stable security definer set search_path = '' as $$
  select private.staff_active_members(p_tenant_id) + private.staff_open_invites(p_tenant_id);
$$;
revoke all on function private.staff_lock(uuid), private.staff_active_members(uuid), private.staff_open_invites(uuid),
  private.staff_count(uuid) from public, anon, authenticated;

-- ============================================================ the gate of every staff definer
-- Role (owner or manager, active) first, then the plan feature (PL001), as pos_require_role does. Returns the
-- caller's role.
create function private.manage_require(p_tenant_id uuid, p_feature text default 'menu_admin')
returns public.tenant_role
language plpgsql security definer set search_path = '' as $$
declare v_role public.tenant_role;
begin
  perform private.pos_require_role(p_tenant_id, array['owner', 'manager']::public.tenant_role[], p_feature);
  select m.role into v_role from public.tenant_members m
  where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.active;
  return v_role;
end $$;
revoke all on function private.manage_require(uuid, text) from public, anon, authenticated;

-- The member a writer acts on, locked, after the rules every change of a member shares: last active owner
-- (MG007, first), then self, then Q-Z. p_deactivates: the change takes the member out of the active owners.
create function private.staff_target(
  p_tenant_id uuid, p_member_id uuid, p_actor public.tenant_role, p_deactivates boolean, p_allow_self boolean default false)
returns public.tenant_members
language plpgsql security definer set search_path = '' as $$
declare v_t public.tenant_members;
begin
  if p_member_id is null then perform private.manage_raise('invalid_input', 'member_id'); end if;
  select * into v_t from public.tenant_members m where m.id = p_member_id and m.tenant_id = p_tenant_id for update;
  if not found then perform private.manage_raise('not_found'); end if;
  if p_deactivates and v_t.role = 'owner' and v_t.active
     and not exists (select 1 from public.tenant_members o
                     where o.tenant_id = p_tenant_id and o.role = 'owner' and o.active and o.id <> v_t.id) then
    perform private.manage_raise('last_owner');
  end if;
  if v_t.user_id = (select auth.uid()) then
    if not p_allow_self then perform private.manage_raise('forbidden', 'self'); end if;
  elsif not private.staff_can_manage(p_actor, v_t.role::text) then
    perform private.manage_raise('forbidden', 'role_rule');
  end if;
  return v_t;
end $$;
revoke all on function private.staff_target(uuid, uuid, public.tenant_role, boolean, boolean) from public, anon, authenticated;

-- PL001 when the plan cannot open anything with this role.
create function private.staff_plan_fit(p_tenant_id uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_feature text := private.role_plan_feature(p_role);
begin
  if v_feature is not null and not private.tenant_has_feature(p_tenant_id, v_feature) then
    perform private.plan_raise('feature_not_in_plan', v_feature);
  end if;
end $$;
revoke all on function private.staff_plan_fit(uuid, text) from public, anon, authenticated;

-- At most 20 invite emails per tenant per rolling hour (new invites and resends; revoked invites still count, the
-- count comes from the audit rows, not the invite rows). Protects the shared Auth email quota from
-- invite, revoke, invite loops. Call under the staff lock.
create function private.staff_send_cap(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from private.admin_audit a
      where a.tenant_id = p_tenant_id and a.action = 'send_invite' and a.at > now() - interval '1 hour') >= 20 then
    perform private.manage_raise('invite_rate_limited', 'tenant');
  end if;
end $$;
revoke all on function private.staff_send_cap(uuid) from public, anon, authenticated;

create function private.staff_audit(p_tenant_id uuid, p_action text, p_details jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values ((select auth.uid()), p_action, p_tenant_id, p_details);
$$;
revoke all on function private.staff_audit(uuid, text, jsonb) from public, anon, authenticated;

-- A display name as accept_invite and update_my_display_name validate it (the column allows 60).
create function private.valid_member_name(p_name text) returns boolean
language sql immutable set search_path = '' as $$
  select p_name is not null and length(p_name) between 1 and 60
     and p_name !~ '[[:cntrl:]\u200e\u200f\u202a-\u202e\u2066-\u2069]';
$$;
revoke all on function private.valid_member_name(text) from public, anon, authenticated;

-- ============================================================ readers
create function public.manage_staff_summary(p_tenant_id uuid)
returns table (
  plan_code text, is_demo boolean, max_staff int, active_members int, open_invites int, invitable_roles text[])
language plpgsql stable security definer set search_path = '' as $$
declare
  v_actor public.tenant_role;
  v_t public.tenants;
begin
  v_actor := private.manage_require(p_tenant_id);
  select * into v_t from public.tenants t where t.id = p_tenant_id;
  return query select
    v_t.plan_code, v_t.is_demo, private.tenant_limit(p_tenant_id, 'max_staff'),
    private.staff_active_members(p_tenant_id), private.staff_open_invites(p_tenant_id),
    case when v_t.is_demo then '{}'::text[] else coalesce((
      select array_agg(x.r order by x.o)
      from unnest(private.invitable_roles()) with ordinality as x(r, o)
      where private.staff_can_manage(v_actor, x.r)
        and private.tenant_has_feature(p_tenant_id, private.role_plan_feature(x.r))), '{}'::text[]) end;
end $$;

create function public.manage_list_staff(p_tenant_id uuid)
returns table (
  member_id uuid, user_id uuid, display_name text, email text, role text, active boolean,
  last_seen_at timestamptz, joined_at timestamptz, is_self boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.manage_require(p_tenant_id);
  return query
    select m.id, m.user_id, m.display_name, u.email::text, m.role::text, m.active, m.last_seen_at, m.created_at,
           m.user_id = (select auth.uid())
    from public.tenant_members m
    join auth.users u on u.id = m.user_id
    where m.tenant_id = p_tenant_id
    order by m.created_at, m.id;
end $$;

create function public.manage_list_staff_invites(p_tenant_id uuid)
returns table (
  invite_id uuid, email text, role text, state text, created_at timestamptz, sent_at timestamptz, expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.manage_require(p_tenant_id);
  return query
    select i.id, i.email, i.role,
      case when i.expires_at is not null and i.expires_at < now() then 'expired'
           when i.sent_at is not null then 'open_sent' else 'open_unsent' end,
      i.created_at, i.sent_at, i.expires_at
    from public.tenant_invites i
    where i.tenant_id = p_tenant_id and i.accepted_at is null and i.revoked_at is null
    order by i.created_at desc, i.id;
end $$;

-- ============================================================ invites
-- Creates the invite and marks it sent in one step (7 days, like admin_send_invite), and returns what the server
-- needs to send the email (service role, behind the manage guards). If the email then fails, Resend tries again.
create function public.manage_invite_staff(p_tenant_id uuid, p_email text, p_role text)
returns table (
  invite_id uuid, email text, role text, tenant_slug text, tenant_name text, sent_at timestamptz, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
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

-- The invite of this tenant, or MG010 (an invite of another tenant is "not found", never "forbidden").
create function private.staff_invite_of(p_tenant_id uuid, p_invite_id uuid) returns public.tenant_invites
language plpgsql security definer set search_path = '' as $$
declare v_inv public.tenant_invites;
begin
  if p_invite_id is null then perform private.manage_raise('invalid_input', 'invite_id'); end if;
  select * into v_inv from public.tenant_invites i where i.id = p_invite_id and i.tenant_id = p_tenant_id;
  if not found then perform private.manage_raise('not_found'); end if;
  return v_inv;
end $$;
revoke all on function private.staff_invite_of(uuid, uuid) from public, anon, authenticated;

create function public.manage_resend_invite(p_tenant_id uuid, p_invite_id uuid)
returns table (
  invite_id uuid, email text, role text, tenant_slug text, tenant_name text, sent_at timestamptz, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_actor public.tenant_role;
  v_t public.tenants;
  v_inv public.tenant_invites;
  v_limit int;
begin
  v_actor := private.manage_require(p_tenant_id);
  -- the lock comes right after the gate, and the gate runs again after it: a caller who waited for another writer
  -- (who may have demoted, turned off or removed them) is checked against what that writer committed
  perform private.staff_lock(p_tenant_id);
  v_actor := private.manage_require(p_tenant_id);
  v_inv := private.staff_invite_of(p_tenant_id, p_invite_id);
  select * into v_t from public.tenants t where t.id = p_tenant_id;
  if v_t.is_demo then perform private.manage_raise('demo_locked', 'invites'); end if;
  -- owner invites are the platform admin's: a tenant owner can neither send nor resend one
  if v_inv.role = 'owner' then perform private.manage_raise('forbidden', 'owner_invite'); end if;
  if not private.staff_can_manage(v_actor, v_inv.role) then perform private.manage_raise('forbidden', 'role_rule'); end if;

  select * into v_inv from public.tenant_invites i where i.id = p_invite_id and i.tenant_id = p_tenant_id for update;
  if not found then perform private.manage_raise('not_found'); end if;
  if v_inv.accepted_at is not null or v_inv.revoked_at is not null then perform private.manage_raise('invite_not_open'); end if;
  perform private.staff_plan_fit(p_tenant_id, v_inv.role);
  if (select count(*) from private.admin_audit a
      where a.tenant_id = p_tenant_id and a.action = 'send_invite'
        and a.details ->> 'invite_id' = p_invite_id::text and a.at > now() - interval '1 hour') >= 5 then
    perform private.manage_raise('invite_rate_limited');
  end if;
  perform private.staff_send_cap(p_tenant_id);
  -- an expired invite no longer holds a seat: sending it again takes one, like a new invite
  if v_inv.expires_at is not null and v_inv.expires_at < now() then
    v_limit := private.tenant_limit(p_tenant_id, 'max_staff');
    if v_limit is not null and private.staff_count(p_tenant_id) + 1 > v_limit then
      perform private.plan_raise('limit_reached', 'max_staff');
    end if;
  end if;

  update public.tenant_invites i set sent_at = now(), expires_at = now() + interval '7 days'
  where i.id = p_invite_id returning * into v_inv;
  perform private.staff_audit(p_tenant_id, 'send_invite', jsonb_build_object(
    'invite_id', v_inv.id, 'email', v_inv.email, 'expires_at', v_inv.expires_at));
  return query select v_inv.id, v_inv.email, v_inv.role, v_t.slug, v_t.name, v_inv.sent_at, v_inv.expires_at;
end $$;

create function public.manage_revoke_invite(p_tenant_id uuid, p_invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.tenant_role;
  v_inv public.tenant_invites;
begin
  v_actor := private.manage_require(p_tenant_id);
  -- the lock comes right after the gate, and the gate runs again after it: a caller who waited for another writer
  -- (who may have demoted, turned off or removed them) is checked against what that writer committed
  perform private.staff_lock(p_tenant_id);
  v_actor := private.manage_require(p_tenant_id);
  v_inv := private.staff_invite_of(p_tenant_id, p_invite_id);
  if (select t.is_demo from public.tenants t where t.id = p_tenant_id) then
    perform private.manage_raise('demo_locked', 'invites');
  end if;
  if v_inv.role = 'owner' then perform private.manage_raise('forbidden', 'owner_invite'); end if;
  if not private.staff_can_manage(v_actor, v_inv.role) then perform private.manage_raise('forbidden', 'role_rule'); end if;

  select * into v_inv from public.tenant_invites i where i.id = p_invite_id and i.tenant_id = p_tenant_id for update;
  if not found then perform private.manage_raise('not_found'); end if;
  if v_inv.accepted_at is not null or v_inv.revoked_at is not null then perform private.manage_raise('invite_not_open'); end if;
  update public.tenant_invites i set revoked_at = now() where i.id = p_invite_id;
  perform private.staff_audit(p_tenant_id, 'revoke_staff_invite', jsonb_build_object(
    'invite_id', v_inv.id, 'email', v_inv.email, 'role', v_inv.role));
end $$;

-- ============================================================ members
create function public.manage_set_member_role(p_tenant_id uuid, p_member_id uuid, p_role text)
returns public.tenant_members
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.tenant_role;
  v_t public.tenant_members;
  v_from text;
begin
  v_actor := private.manage_require(p_tenant_id);
  -- the lock comes right after the gate, and the gate runs again after it: a caller who waited for another writer
  -- (who may have demoted, turned off or removed them) is checked against what that writer committed
  perform private.staff_lock(p_tenant_id);
  v_actor := private.manage_require(p_tenant_id);
  if p_role is null or not private.is_staff_role(p_role) then perform private.manage_raise('invalid_input', 'role'); end if;
  if (select t.is_demo from public.tenants t where t.id = p_tenant_id) then
    perform private.manage_raise('demo_locked', 'members');
  end if;
  if p_role = 'owner' then perform private.manage_raise('forbidden', 'owner_role'); end if;

  v_t := private.staff_target(p_tenant_id, p_member_id, v_actor, true);
  if v_t.role::text = p_role then return v_t; end if;
  if not private.staff_can_manage(v_actor, p_role) then perform private.manage_raise('forbidden', 'role_rule'); end if;
  perform private.staff_plan_fit(p_tenant_id, p_role);

  v_from := v_t.role::text;
  update public.tenant_members m set role = p_role::public.tenant_role where m.id = v_t.id returning * into v_t;
  perform private.staff_audit(p_tenant_id, 'set_member_role', jsonb_build_object(
    'member_id', v_t.id, 'user_id', v_t.user_id, 'role_from', v_from, 'role_to', p_role));
  return v_t;
end $$;

create function public.manage_set_member_active(p_tenant_id uuid, p_member_id uuid, p_active boolean)
returns public.tenant_members
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.tenant_role;
  v_t public.tenant_members;
  v_limit int;
begin
  v_actor := private.manage_require(p_tenant_id);
  -- the lock comes right after the gate, and the gate runs again after it: a caller who waited for another writer
  -- (who may have demoted, turned off or removed them) is checked against what that writer committed
  perform private.staff_lock(p_tenant_id);
  v_actor := private.manage_require(p_tenant_id);
  if p_active is null then perform private.manage_raise('invalid_input', 'active'); end if;
  if (select t.is_demo from public.tenants t where t.id = p_tenant_id) then
    perform private.manage_raise('demo_locked', 'members');
  end if;

  v_t := private.staff_target(p_tenant_id, p_member_id, v_actor, not p_active);
  if v_t.active = p_active then return v_t; end if;
  if p_active then
    v_limit := private.tenant_limit(p_tenant_id, 'max_staff');
    if v_limit is not null and private.staff_count(p_tenant_id) + 1 > v_limit then
      perform private.plan_raise('limit_reached', 'max_staff');
    end if;
  end if;

  update public.tenant_members m set active = p_active where m.id = v_t.id returning * into v_t;
  perform private.staff_audit(p_tenant_id, 'set_member_active', jsonb_build_object(
    'member_id', v_t.id, 'user_id', v_t.user_id, 'active', p_active));
  return v_t;
end $$;

-- Deletes the membership only. The Auth account and the person's history (orders, payments, voids reference the
-- user id, not the membership) stay.
create function public.manage_remove_member(p_tenant_id uuid, p_member_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.tenant_role;
  v_t public.tenant_members;
begin
  v_actor := private.manage_require(p_tenant_id);
  -- the lock comes right after the gate, and the gate runs again after it: a caller who waited for another writer
  -- (who may have demoted, turned off or removed them) is checked against what that writer committed
  perform private.staff_lock(p_tenant_id);
  v_actor := private.manage_require(p_tenant_id);
  if (select t.is_demo from public.tenants t where t.id = p_tenant_id) then
    perform private.manage_raise('demo_locked', 'members');
  end if;

  v_t := private.staff_target(p_tenant_id, p_member_id, v_actor, true);
  delete from public.tenant_members m where m.id = v_t.id;
  perform private.staff_audit(p_tenant_id, 'remove_member', jsonb_build_object(
    'member_id', v_t.id, 'user_id', v_t.user_id, 'role', v_t.role));
end $$;

create function public.manage_set_member_name(p_tenant_id uuid, p_member_id uuid, p_name text)
returns public.tenant_members
language plpgsql security definer set search_path = '' as $$
declare
  v_actor public.tenant_role;
  v_t public.tenant_members;
  v_name text := btrim(p_name);
begin
  v_actor := private.manage_require(p_tenant_id);
  -- the lock comes right after the gate, and the gate runs again after it: a caller who waited for another writer
  -- (who may have demoted, turned off or removed them) is checked against what that writer committed
  perform private.staff_lock(p_tenant_id);
  v_actor := private.manage_require(p_tenant_id);
  if not private.valid_member_name(v_name) then perform private.manage_raise('invalid_input', 'name'); end if;
  if (select t.is_demo from public.tenants t where t.id = p_tenant_id) then
    perform private.manage_raise('demo_locked', 'members');
  end if;

  v_t := private.staff_target(p_tenant_id, p_member_id, v_actor, false, true);
  update public.tenant_members m set display_name = v_name where m.id = v_t.id returning * into v_t;
  perform private.staff_audit(p_tenant_id, 'set_member_name', jsonb_build_object('member_id', v_t.id, 'user_id', v_t.user_id));
  return v_t;
end $$;

-- "Last active": any active member, their own row, only when the stored value is older than 5 minutes (or null).
-- No error for a non-member: a gate that touches must never fail the request.
create function public.touch_member_seen(p_tenant_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.tenant_members m set last_seen_at = now()
  where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.active
    and (m.last_seen_at is null or m.last_seen_at < now() - interval '5 minutes');
$$;

-- ============================================================ accept_invite
-- The 20270101000000 version with: the role from the invite, the staff lock, max_staff, the plan fit, and no
-- re-activation of a turned-off member. Lock order: tenant (share), staff lock, invite (update), member (update).
create or replace function public.accept_invite(p_invite_id uuid, p_display_name text)
returns table (tenant_slug text, tenant_name text, member_role text)
language plpgsql security definer set search_path = '' as $$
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

-- ============================================================ grants
-- Supabase's default privileges hand every new function to anon, authenticated and service_role: revoke, then grant
-- the one role that may call each.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'manage\_%' or p.proname = 'touch_member_seen')
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;
end $$;

-- ============================================================ update_my_display_name: active members only
-- The 20261231000000 version with `and m.active`: a turned-off member grants nothing, so they cannot rename
-- themselves on the staff list either (spec 006 AC 26).
create or replace function public.update_my_display_name(p_tenant_id uuid, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(p_name);
begin
  if v_uid is null or p_tenant_id is null
     or not exists (select 1 from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = v_uid and m.active) then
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

-- ============================================================ admin_plan_usage: active members only

create or replace function public.admin_plan_usage(p_admin_user_id uuid, p_tenant_id uuid)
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
  -- turned-off members do not count toward max_staff (spec 006 AC 26)
  select count(*) into v_staff from public.tenant_members m where m.tenant_id = p_tenant_id and m.active;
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

-- ============================================================ demo "Last active"
-- Staggered, realistic "Last active" times for the fixed demo members, so the demo staff page is not empty. Called by
-- the demo reset and by the seeds (supabase/seed.sql, seed-fixtures.sql). Demo tenants only.
create function private.demo_last_seen(p_tenant_id uuid) returns void
language sql security definer set search_path = '' as $$
  update public.tenant_members m set last_seen_at = now() - make_interval(mins => d.mins)
  from (values
    ('11111111-0000-0000-0000-000000000001'::uuid, 3),
    ('11111111-0000-0000-0000-000000000002'::uuid, 8),
    ('11111111-0000-0000-0000-000000000003'::uuid, 25),
    ('11111111-0000-0000-0000-000000000004'::uuid, 90),
    ('11111111-0000-0000-0000-000000000005'::uuid, 240),
    ('11111111-0000-0000-0000-000000000006'::uuid, 12),
    ('11111111-0000-0000-0000-000000000007'::uuid, 1500),
    ('11111111-0000-0000-0000-000000000008'::uuid, 60),
    ('11111111-0000-0000-0000-000000000009'::uuid, 600)
  ) as d(user_id, mins)
  where m.tenant_id = p_tenant_id and m.user_id = d.user_id
    and exists (select 1 from public.tenants t where t.id = p_tenant_id and t.is_demo);
$$;
revoke all on function private.demo_last_seen(uuid) from public, anon, authenticated;

-- ============================================================ demo reset: members restored, invites deleted
-- The 20270104000200 version, with two changes: tenant_invites are deleted, and the members' role, name and
-- active are restored (it used to restore the display name only), and "Last active" is re-staggered.
create or replace function private.reset_demo_tenant(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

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
  set plan_code = 'full', currency = 'RON', currency_symbol = 'lei', symbol_position = 'suffix',
      symbol_space = true, decimal_separator = ',', thousands_separator = '.'
  where id = p_tenant_id;
  if p_tenant_id = '10000000-0000-0000-0000-000000000001' then
    perform private.seed_demo_tenant();  -- re-inserts the rows deleted above and the profile (name, public fields)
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
    ('11111111-0000-0000-0000-000000000006'::uuid, 'Vlad Constantin', 'waiter'),
    ('11111111-0000-0000-0000-000000000007'::uuid, 'Radu Ionescu', 'waiter'),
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
  -- The stored hash (private.demo_password_hashes) is copied, never re-hashed. The transaction-local flag lets
  -- private.guard_demo_password allow this one update; it is switched off again right after.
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
end $$;
revoke all on function private.reset_demo_tenant(uuid) from public, anon, authenticated;
grant execute on function private.reset_demo_tenant(uuid) to service_role;
