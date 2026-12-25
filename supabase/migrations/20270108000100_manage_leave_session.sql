-- Issue #167 (app wiring): the leave grace of /manage, in the database.
--
-- The `pagehide` beacon of /manage cannot close the manage session: pagehide also fires on a reload, and the next
-- page's "stay" call must still find the session alive. The cookie therefore shortens its token to 20 seconds of idle
-- instead of clearing it. This is the same thing for the database: `manage_leave_session` moves last_seen_at back so
-- the session idles out 20 seconds from now (never later than it already would), and `manage_touch_session` (the
-- stay call) slides it back to the full 10 minutes. A closed tab ends both clocks within the grace.
-- Never an error, never creates or revives a session.

create function public.manage_leave_session(p_tenant_id uuid) returns void
language sql security definer set search_path = '' as $$
  update private.manage_sessions s
  set last_seen_at = least(s.last_seen_at, now() - interval '10 minutes' + interval '20 seconds')
  where s.user_id = (select auth.uid()) and s.tenant_id = p_tenant_id
    and s.session_id = private.jwt_session_id() and s.revoked_at is null;
$$;
revoke all on function public.manage_leave_session(uuid) from public, anon;
grant execute on function public.manage_leave_session(uuid) to authenticated;
