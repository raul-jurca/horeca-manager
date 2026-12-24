-- Spec 003 amendment 3: table shapes and sizes, area canvas, map elements (bar, wall, entrance).
--
-- Phase 3 writes none of this from the client: the new columns get no update (or insert) grant and
-- map_elements has select only. Only seed and migrations write them; the phase 6 editor (S13) adds
-- owner/manager write paths. Whether a table or element fits inside its area's canvas cannot be a
-- check constraint (it spans two tables); it is asserted in pgTAP (006) and the editor will enforce it.

-- ------------------------------------------------------------------- areas
-- Canvas size in grid units. Defaults fit the seeded rooms.
alter table public.areas
  add column grid_width int not null default 20,
  add column grid_height int not null default 14,
  add constraint areas_grid_width_range check (grid_width between 4 and 200),
  add constraint areas_grid_height_range check (grid_height between 4 and 200);

-- ----------------------------------------------------------- dining_tables
alter table public.dining_tables
  add column shape text not null default 'square',
  add column width int not null default 2,
  add column height int not null default 2,
  add constraint dining_tables_shape_valid check (shape in ('square', 'rectangle', 'stool')),
  add constraint dining_tables_width_range check (width between 1 and 20),
  add constraint dining_tables_height_range check (height between 1 and 20),
  add constraint dining_tables_square_equal_sides check (shape <> 'square' or width = height),
  add constraint dining_tables_stool_one_seat_1x1 check (shape <> 'stool' or (width = 1 and height = 1 and seats = 1));

-- ------------------------------------------------------------ map_elements
create table public.map_elements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  area_id uuid not null,
  kind text not null check (kind in ('bar', 'wall', 'entrance')),
  pos_x int not null check (pos_x >= 0),
  pos_y int not null check (pos_y >= 0),
  width int not null check (width between 1 and 200),
  height int not null check (height between 1 and 200),
  label text check (length(btrim(label)) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  -- cascade matches dining_tables: deleting an area removes its elements
  foreign key (tenant_id, area_id) references public.areas (tenant_id, id) on delete cascade
);
create index map_elements_tenant_area_idx on public.map_elements (tenant_id, area_id);

create trigger set_updated_at before update on public.map_elements
  for each row execute function private.set_updated_at();

revoke all on public.map_elements from anon, authenticated, public;
grant select on public.map_elements to authenticated;

alter table public.map_elements enable row level security;
-- Members read. No insert/update/delete policies and no grants: seed and migrations only (phase 3).
create policy map_elements_select on public.map_elements for select to authenticated
  using (private.is_member(tenant_id));

-- ------------------------------------------- no client writes of the new columns
-- Update is already column-level (hardening) and does not list the new columns. Insert is
-- table-level, so narrow it to the old columns; the new ones take their defaults. A column added
-- later is not client-insertable until a migration grants it on purpose (phase 6 editor, S13).
revoke insert on public.areas, public.dining_tables from authenticated;
grant insert (id, tenant_id, name, sort_order, created_at, updated_at) on public.areas to authenticated;
grant insert (id, tenant_id, area_id, label, seats, pos_x, pos_y, created_at, updated_at)
  on public.dining_tables to authenticated;
