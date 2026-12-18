-- Foundation schema: tenants, staff membership, floor plan, menu. RLS everywhere.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create type public.tenant_role as enum ('owner', 'manager', 'waiter', 'host');

create function private.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end $$;
revoke all on function private.set_updated_at() from public;

-- ---------------------------------------------------------------- tenants
create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null check (length(btrim(name)) between 1 and 120),
  timezone text not null default 'Europe/Bucharest',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tenants_slug_format check (
    slug ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$' and length(slug) between 2 and 63
  ),
  constraint tenants_slug_not_reserved check (
    slug not in ('www', 'dashboard', 'api', 'admin', 'app')
  )
);

-- ---------------------------------------------------------- tenant_members
create table public.tenant_members (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.tenant_role not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, user_id)
);
create index tenant_members_user_id_idx on public.tenant_members (user_id);

-- RLS helpers. security definer so policies on tenant_members do not recurse.
create function private.is_member(p_tenant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_members m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
  );
$$;

create function private.has_role(p_tenant_id uuid, p_roles public.tenant_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.tenant_members m
    where m.tenant_id = p_tenant_id and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
  );
$$;

revoke all on function private.is_member(uuid) from public;
revoke all on function private.has_role(uuid, public.tenant_role[]) from public;
grant execute on function private.is_member(uuid) to authenticated;
grant execute on function private.has_role(uuid, public.tenant_role[]) to authenticated;

-- ------------------------------------------------------------------- areas
create table public.areas (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create index areas_tenant_id_idx on public.areas (tenant_id);

-- ----------------------------------------------------------- dining_tables
create table public.dining_tables (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  area_id uuid not null,
  label text not null check (length(btrim(label)) between 1 and 40),
  seats int not null check (seats > 0),
  pos_x int not null default 0,
  pos_y int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, label),
  foreign key (tenant_id, area_id) references public.areas (tenant_id, id) on delete cascade
);
create index dining_tables_tenant_id_idx on public.dining_tables (tenant_id, area_id);

-- ---------------------------------------------------------- menu_categories
create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create index menu_categories_tenant_id_idx on public.menu_categories (tenant_id, sort_order);

-- --------------------------------------------------------------- menu_items
create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  category_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 120),
  description text check (length(description) <= 1000),
  price_minor int not null check (price_minor >= 0),
  currency text not null default 'RON' check (currency ~ '^[A-Z]{3}$'),
  available boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, category_id) references public.menu_categories (tenant_id, id) on delete cascade
);
create index menu_items_tenant_id_idx on public.menu_items (tenant_id, category_id, sort_order);

-- updated_at triggers
create trigger set_updated_at before update on public.tenants for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.tenant_members for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.areas for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.dining_tables for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.menu_categories for each row execute function private.set_updated_at();
create trigger set_updated_at before update on public.menu_items for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------- grants
-- Supabase default privileges hand everything to anon/authenticated; start from zero.
revoke all on public.tenants, public.tenant_members, public.areas, public.dining_tables,
  public.menu_categories, public.menu_items from anon, authenticated;

-- tenants: only public columns are readable by clients (column-level grant).
grant select (id, slug, name, timezone) on public.tenants to anon, authenticated;
grant update (name, timezone) on public.tenants to authenticated;
-- tenant_members: read-only for clients in phase 1 (no insert/update/delete grants).
grant select on public.tenant_members to authenticated;
grant select on public.areas, public.dining_tables to authenticated;
grant insert, update, delete on public.areas, public.dining_tables to authenticated;
grant select on public.menu_categories, public.menu_items to anon, authenticated;
grant insert, update, delete on public.menu_categories, public.menu_items to authenticated;

-- -------------------------------------------------------------------- RLS
alter table public.tenants enable row level security;
alter table public.tenant_members enable row level security;
alter table public.areas enable row level security;
alter table public.dining_tables enable row level security;
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;

-- tenants: public identity is deliberately world-readable (columns limited by grant).
create policy tenants_select_public on public.tenants for select to anon, authenticated using (true);
create policy tenants_update_owner on public.tenants for update to authenticated
  using (private.has_role(id, array['owner']::public.tenant_role[]))
  with check (private.has_role(id, array['owner']::public.tenant_role[]));
-- no insert/delete policies or grants: tenants are provisioned by service role only.

create policy tenant_members_select on public.tenant_members for select to authenticated
  using (private.is_member(tenant_id));
-- no client writes in phase 1: no grants, no policies (membership managed by service role).

-- areas / dining_tables: members read; owner/manager write.
create policy areas_select on public.areas for select to authenticated using (private.is_member(tenant_id));
create policy areas_insert on public.areas for insert to authenticated
  with check (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));
create policy areas_update on public.areas for update to authenticated
  using (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]))
  with check (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));
create policy areas_delete on public.areas for delete to authenticated
  using (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));

create policy dining_tables_select on public.dining_tables for select to authenticated using (private.is_member(tenant_id));
create policy dining_tables_insert on public.dining_tables for insert to authenticated
  with check (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));
create policy dining_tables_update on public.dining_tables for update to authenticated
  using (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]))
  with check (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));
create policy dining_tables_delete on public.dining_tables for delete to authenticated
  using (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));

-- menu: public read (deliberate); owner/manager write.
create policy menu_categories_select on public.menu_categories for select to anon, authenticated using (true);
create policy menu_categories_insert on public.menu_categories for insert to authenticated
  with check (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));
create policy menu_categories_update on public.menu_categories for update to authenticated
  using (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]))
  with check (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));
create policy menu_categories_delete on public.menu_categories for delete to authenticated
  using (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));

create policy menu_items_select on public.menu_items for select to anon, authenticated using (true);
create policy menu_items_insert on public.menu_items for insert to authenticated
  with check (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));
create policy menu_items_update on public.menu_items for update to authenticated
  using (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]))
  with check (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));
create policy menu_items_delete on public.menu_items for delete to authenticated
  using (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));
