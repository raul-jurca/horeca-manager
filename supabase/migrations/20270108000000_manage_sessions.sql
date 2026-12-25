-- Issue #167: the /manage re-auth is enforced in the database (ADR 0013 follow-up, ADR 0016).
--
-- Until now the password check lived only in the app's signed cookie, so a signed-in owner's or manager's own JWT
-- could call every manage_* definer directly. Now a definer of /manage runs only while the caller has a LIVE manage
-- session in private.manage_sessions: opened by a correct password (manage_open_session), bound to the user, the
-- tenant and the Supabase auth session (the JWT `session_id` claim), refused after 10 idle minutes, after 8 hours
-- whatever the activity, after it was closed, and after the member lost access. The hm_manage cookie stays the UX layer.
--
--   * private.manage_sessions      (user_id, tenant_id, session_id) PK; issued_at, last_seen_at, revoked_at. Private
--                                  schema, RLS on, no policies, no client grants: only the definers below touch it.
--   * public.manage_open_session(tenant, password)   password check (same limits as verify_my_password: PW001 after 5
--                                  wrong in 15 min) and open/refresh the session. Returns false on a wrong password.
--                                  Role and plan are checked FIRST, so a non-manager burns no attempts.
--   * public.manage_touch_session(tenant)            slides a live session; false (never an error) when there is none.
--   * public.manage_close_session(tenant)            Close now / revoke / leave: ends this JWT session's session.
--   * public.manage_close_my_sessions(all := false)  sign-out: ends this JWT session's sessions in every tenant
--                                  (all := true: every session of the user).
--   * private.manage_require(tenant, feature)        role and plan first (42501, PL001), THEN the live session: no live
--                                  session -> MG017 (message reauth_required, detail reauth). A live one slides.
--   * trigger on tenant_members      turning a member off, removing them, or a role below manager revokes their
--                                  sessions in that tenant (every path: manage_*, admin_*, demo reset, SQL).
--
-- Not covered by design: reads that never go through a definer (a page's own RLS select of public menu data).
-- A JWT stays valid until it expires (up to an hour) after a Supabase sign-out; the gate therefore also requires the
-- Auth session (auth.sessions) to exist and be unexpired, so a sign-out anywhere ends the manage session at once.
-- manage_close_my_sessions is still the app's explicit step on sign-out (it also covers a session id that is gone).
--
-- ERROR CODE added: reauth_required MG017 (detail `reauth`). MG015 and MG016 stay reserved for 006f.

-- ============================================================ table
create table private.manage_sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  session_id uuid not null,
  issued_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, tenant_id, session_id)
);
create index manage_sessions_tenant_idx on private.manage_sessions (tenant_id, user_id);
create index manage_sessions_issued_idx on private.manage_sessions (issued_at);
revoke all on private.manage_sessions from public, anon, authenticated;
alter table private.manage_sessions enable row level security;  -- no policies: nobody but the owner

-- ============================================================ helpers
-- The caller's Supabase Auth session id (JWT claim), null when absent or not a uuid.
create function private.jwt_session_id() returns uuid
language plpgsql stable set search_path = '' as $$
begin
  return nullif(auth.jwt() ->> 'session_id', '')::uuid;
exception when invalid_text_representation then
  return null;
end $$;
revoke all on function private.jwt_session_id() from public, anon, authenticated;

-- The error code of a session that is missing or over (SQLSTATE MG017).
create or replace function private.manage_raise(p_code text, p_detail text default null) returns void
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
        when 'reauth_required' then 'MG017'
        else 'MG099' end,
      hint = case p_code
        when 'forbidden' then 'Not allowed for your role'
        when 'last_owner' then 'A restaurant always keeps one active owner'
        when 'demo_locked' then 'Demo: this cannot be changed'
        when 'invite_rate_limited' then 'This invite was sent 5 times in the last hour'
        when 'reauth_required' then 'Enter your password to open the manage area'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.manage_raise(text, text) from public, anon, authenticated;

-- Role (owner or manager, active) and plan feature, the old manage_require. Returns the caller's role.
create function private.manage_access(p_tenant_id uuid, p_feature text default 'menu_admin')
returns public.tenant_role
language plpgsql security definer set search_path = '' as $$
declare v_role public.tenant_role;
begin
  perform private.pos_require_role(p_tenant_id, array['owner', 'manager']::public.tenant_role[], p_feature);
  select m.role into v_role from public.tenant_members m
  where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid()) and m.active;
  return v_role;
end $$;
revoke all on function private.manage_access(uuid, text) from public, anon, authenticated;

-- The Supabase Auth session behind a JWT still exists and has not expired. A JWT stays valid for up to an hour after
-- a sign-out (here or on another device), a global sign-out or a password change; its manage session must not.
create function private.auth_session_alive(p_user_id uuid, p_session_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.sessions a
                 where a.id = p_session_id and a.user_id = p_user_id and (a.not_after is null or a.not_after > now()));
$$;
revoke all on function private.auth_session_alive(uuid, uuid) from public, anon, authenticated;

-- Slides the caller's live session: not revoked, last seen within 10 minutes, issued within 8 hours. True when it
-- slid. One atomic update, so the check and the slide cannot race.
create function private.manage_session_slide(p_tenant_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_sid uuid := private.jwt_session_id();
begin
  if v_sid is null or (select auth.uid()) is null then return false; end if;
  update private.manage_sessions s set last_seen_at = now()
  where s.user_id = (select auth.uid()) and s.tenant_id = p_tenant_id and s.session_id = v_sid
    and s.revoked_at is null
    and s.last_seen_at > now() - interval '10 minutes'
    and s.issued_at > now() - interval '8 hours'
    and private.auth_session_alive(s.user_id, s.session_id);
  return found;
end $$;
revoke all on function private.manage_session_slide(uuid) from public, anon, authenticated;

-- The gate of every manage definer. Same order as before (role, then plan), then the live manage session.
create or replace function private.manage_require(p_tenant_id uuid, p_feature text default 'menu_admin')
returns public.tenant_role
language plpgsql security definer set search_path = '' as $$
declare v_role public.tenant_role;
begin
  v_role := private.manage_access(p_tenant_id, p_feature);
  if not private.manage_session_slide(p_tenant_id) then
    perform private.manage_raise('reauth_required', 'reauth');
  end if;
  return v_role;
end $$;
revoke all on function private.manage_require(uuid, text) from public, anon, authenticated;

-- manage_require now writes (the slide): the readers that call it cannot stay `stable`.
alter function public.manage_get_profile(uuid) volatile;
alter function public.manage_staff_summary(uuid) volatile;
alter function public.manage_list_staff(uuid) volatile;
alter function public.manage_list_staff_invites(uuid) volatile;

-- ============================================================ the app's definers
create function public.manage_open_session(p_tenant_id uuid, p_password text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_sid uuid := private.jwt_session_id();
begin
  perform private.manage_access(p_tenant_id);       -- 42501 / PL001 before any attempt is counted
  if v_uid is null or v_sid is null or not private.auth_session_alive(v_uid, v_sid) then
    perform private.manage_raise('forbidden', 'session');
  end if;
  -- Lock the membership (shared) so a turn-off or demotion cannot slip between this check and the insert below:
  -- its trigger then runs after this transaction and revokes the new row too. Same order as the trigger (member, session).
  perform 1 from public.tenant_members m
  where m.tenant_id = p_tenant_id and m.user_id = v_uid and m.active and m.role in ('owner', 'manager') for share;
  if not found then perform private.manage_raise('forbidden'); end if;  -- turned off or demoted since the check above
  if not private.verify_my_password(p_password) then return false; end if;  -- PW001 after 5 wrong in 15 min
  delete from private.manage_sessions where issued_at < now() - interval '8 hours';
  insert into private.manage_sessions (user_id, tenant_id, session_id, issued_at, last_seen_at, revoked_at)
  values (v_uid, p_tenant_id, v_sid, now(), now(), null)
  on conflict (user_id, tenant_id, session_id)
    do update set issued_at = now(), last_seen_at = now(), revoked_at = null;
  return true;
end $$;
revoke all on function public.manage_open_session(uuid, text) from public, anon;
grant execute on function public.manage_open_session(uuid, text) to authenticated;

create function public.manage_touch_session(p_tenant_id uuid) returns boolean
language sql security definer set search_path = '' as $$
  select private.manage_session_slide(p_tenant_id);
$$;
revoke all on function public.manage_touch_session(uuid) from public, anon;
grant execute on function public.manage_touch_session(uuid) to authenticated;

create function public.manage_close_session(p_tenant_id uuid) returns void
language sql security definer set search_path = '' as $$
  update private.manage_sessions s set revoked_at = now()
  where s.user_id = (select auth.uid()) and s.tenant_id = p_tenant_id
    and s.session_id = private.jwt_session_id() and s.revoked_at is null;
$$;
revoke all on function public.manage_close_session(uuid) from public, anon;
grant execute on function public.manage_close_session(uuid) to authenticated;

create function public.manage_close_my_sessions(p_all boolean default false) returns void
language sql security definer set search_path = '' as $$
  update private.manage_sessions s set revoked_at = now()
  where s.user_id = (select auth.uid()) and s.revoked_at is null
    and (coalesce(p_all, false) or s.session_id = private.jwt_session_id());
$$;
revoke all on function public.manage_close_my_sessions(boolean) from public, anon;
grant execute on function public.manage_close_my_sessions(boolean) to authenticated;

-- ============================================================ membership changes end the sessions
-- Data integrity of the gate: a member who is turned off, removed or below manager must not keep, or get back
-- (turned on again), a session that was opened before. Fires for every path that changes a membership.
create function private.manage_sessions_revoke() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or not (new.active and new.role in ('owner', 'manager'))
     or new.user_id <> old.user_id or new.tenant_id <> old.tenant_id then
    update private.manage_sessions s set revoked_at = now()
    where s.user_id = old.user_id and s.tenant_id = old.tenant_id and s.revoked_at is null;
  end if;
  return null;
end $$;
revoke all on function private.manage_sessions_revoke() from public, anon, authenticated;
create trigger manage_sessions_revoke after update of role, active, user_id, tenant_id or delete on public.tenant_members
  for each row execute function private.manage_sessions_revoke();
