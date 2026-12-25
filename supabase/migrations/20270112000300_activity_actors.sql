-- Spec 006 amendment 1 (part 006f), AC 8: the staff filter of the activity log lists removed members too, from the
-- snapshots. Added in its own migration so 20270112000000 to 20270112000200 stay as approved.
--
-- public.manage_activity_actors(p_tenant_id) returns jsonb: { actors: [ { user_id, name, role, active } ] }
--   - the distinct member actors of the last 12 months: from tenant_activity (kind member, a user id), and, when the plan has
--     the feature (reservations, queue), the user ids that acted in reservation_events and queue_events;
--   - name and role: the current membership's for an active member (a rename or a change of role shows at once); for a removed
--     or turned-off member the latest snapshot of their activity rows, else the membership row if it is still there (null for a
--     removed member with no snapshot: the UI says "Former staff");
--   - active: the user is still an active member of the tenant;
--   - ordered active first, then by name (nulls last), then by id. No guests, no system, no platform admins.
-- Same guards as the feed: private.manage_require (active owner or manager, feature pos, live manage session): 42501, PL001
-- (detail pos), MG017. Every read is filtered by the tenant that was checked. The existing indexes serve it
-- (tenant_activity_actor_idx; the tenant/time indexes of the event tables).
create function public.manage_activity_actors(p_tenant_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_lo constant timestamptz := now() - interval '12 months';
  v_res boolean;
  v_qu boolean;
  v_actors jsonb;
begin
  perform private.manage_require(p_tenant_id, 'pos');
  v_res := private.tenant_has_feature(p_tenant_id, 'reservations');
  v_qu := private.tenant_has_feature(p_tenant_id, 'queue');

  with snap as (
    select distinct on (t.actor_user_id) t.actor_user_id as uid, t.actor_name, t.actor_role
    from public.tenant_activity t
    where t.tenant_id = p_tenant_id and t.actor_kind = 'member' and t.actor_user_id is not null and t.occurred_at >= v_lo
    order by t.actor_user_id, t.occurred_at desc, t.id desc),
  ev as (
    select private.activity_uuid(to_jsonb(e.actor)) as uid
    from public.reservation_events e
    where v_res and e.tenant_id = p_tenant_id and e.at >= v_lo and e.actor <> 'guest'
    union
    select private.activity_uuid(to_jsonb(e.actor))
    from public.queue_events e
    where v_qu and e.tenant_id = p_tenant_id and e.at >= v_lo and e.actor not in ('guest', 'system')),
  users as (select uid from snap union select uid from ev where uid is not null),
  rows_ as (
    -- an active member shows the name and role they have now (what the staff page shows); a removed or turned-off one shows
    -- the latest snapshot of their log rows (the membership row, when it still exists, is the fallback)
    select u.uid,
           case when m.active then m.display_name else coalesce(s.actor_name, m.display_name) end as name,
           case when m.active then m.role::text else coalesce(s.actor_role, m.role::text) end as role,
           coalesce(m.active, false) as active
    from users u
    left join snap s on s.uid = u.uid
    left join public.tenant_members m on m.tenant_id = p_tenant_id and m.user_id = u.uid)
  select coalesce(jsonb_agg(jsonb_build_object('user_id', uid, 'name', name, 'role', role, 'active', active)
                            order by active desc, name nulls last, uid), '[]'::jsonb)
  into v_actors
  from rows_;

  return jsonb_build_object('actors', v_actors);
end $$;
revoke all on function public.manage_activity_actors(uuid) from public, anon;
grant execute on function public.manage_activity_actors(uuid) to authenticated;
