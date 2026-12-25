-- Spec 006 (manage), part 006c, task C1, part 1 of 3: schema, grants and the Realtime topic for tables.
--
--   * dining_tables.archived_at (Q-W: a table with history is archived, never restorable in this phase).
--   * The label is unique among ACTIVE tables only: the full unique (tenant_id, label) becomes a partial unique index
--     where archived_at is null, so an archived table's label is free again.
--   * An archived table can outlive its area. area_id becomes nullable, with a check that keeps it set for every
--     ACTIVE table; manage_delete_area refuses (MG003) while the area has active tables and detaches the archived ones
--     (area_id = null) before it deletes the area. Without this, deleting an area after archiving one of its tables
--     would cascade into the history foreign keys (restrict) and fail, so such an area could never be deleted.
--     The foreign key keeps `on delete cascade`, so a service-role cleanup that deletes areas still takes the
--     tables of the area with it, as before.
--   * Q-X (AC 21), the part that belongs to 006c: insert, update (column-level grants included) and delete on areas,
--     dining_tables and map_elements are revoked from `authenticated`, and so are their write policies. Every write
--     is a definer function (migration 20270110000100). Reads and the member read policies stay: archived tables
--     stay readable on purpose (closed orders, stats and booking history show their label).
--   * The private Realtime topic tenant:<id>:tables (U13): every active member of the tenant may read it. The
--     payload is ids only ({ id, kind, action }), like :orders.

-- ============================================================ dining_tables
alter table public.dining_tables add column archived_at timestamptz;

alter table public.dining_tables drop constraint dining_tables_tenant_id_label_key;
create unique index dining_tables_active_label_key on public.dining_tables (tenant_id, label) where archived_at is null;

alter table public.dining_tables alter column area_id drop not null;
alter table public.dining_tables
  add constraint dining_tables_active_has_area check (archived_at is not null or area_id is not null);

-- the manage list and the editor read the active tables of an area
create index dining_tables_active_area_idx on public.dining_tables (tenant_id, area_id) where archived_at is null;

-- ============================================================ Q-X: definers only
drop policy areas_insert on public.areas;
drop policy areas_update on public.areas;
drop policy areas_delete on public.areas;
drop policy dining_tables_insert on public.dining_tables;
drop policy dining_tables_update on public.dining_tables;
drop policy dining_tables_delete on public.dining_tables;

-- Revoking the table privilege also removes every column-level grant of the same kind (hardening's update (name,
-- sort_order) and update (area_id, label, seats, pos_x, pos_y), phase 3's narrowed insert grants).
revoke insert, update, delete on public.areas, public.dining_tables, public.map_elements from authenticated;

-- ============================================================ the :tables topic
-- The policy of 20270104000100 plus :tables for every active member (is_member is false for a turned-off one).
-- Still no insert policy: clients cannot publish.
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
    else false
  end
);
