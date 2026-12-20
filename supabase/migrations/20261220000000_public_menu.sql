-- Public menu page: tenant profile fields, opening hours, allergen and dietary labels.

-- ------------------------------------------------------- tenants (profile)
alter table public.tenants
  add column description text,
  add column address text,
  add column phone text,
  add column og_image_url text,
  add constraint tenants_description_len check (length(description) <= 500),
  add constraint tenants_address_len check (length(address) <= 200),
  add constraint tenants_phone_format check (
    length(phone) <= 40 and phone ~ '^\+?[0-9][0-9 ().-]{4,38}[0-9]$'
  ),
  add constraint tenants_og_image_url_format check (
    length(og_image_url) <= 500 and og_image_url ~ '^https?://[^[:space:]]+$'
  );

-- tenants uses column-level grants (select * is denied): expose the new public columns.
grant select (description, address, phone, og_image_url) on public.tenants to anon, authenticated;

-- ----------------------------------------------------------- opening_hours
-- weekday: 0 = Monday .. 6 = Sunday. closes_at <= opens_at means the period ends after midnight.
create table public.opening_hours (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  opens_at time not null,
  closes_at time not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint opening_hours_nonempty check (opens_at <> closes_at),
  -- postgres accepts '24:00'; keep 00:00..23:59 so clients can always parse the value
  constraint opening_hours_time_range check (opens_at < time '24:00' and closes_at < time '24:00')
);
create index opening_hours_tenant_id_idx on public.opening_hours (tenant_id, weekday);

create trigger set_updated_at before update on public.opening_hours
  for each row execute function private.set_updated_at();

revoke all on public.opening_hours from anon, authenticated;
grant select on public.opening_hours to anon, authenticated;
grant insert on public.opening_hours to authenticated;
-- immutable keys: id, tenant_id, created_at, updated_at cannot be updated by clients
grant update (weekday, opens_at, closes_at) on public.opening_hours to authenticated;
grant delete on public.opening_hours to authenticated;

alter table public.opening_hours enable row level security;

-- public read is deliberate: hours are shown on the public page.
create policy opening_hours_select on public.opening_hours for select to anon, authenticated using (true);
create policy opening_hours_insert on public.opening_hours for insert to authenticated
  with check (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));
create policy opening_hours_update on public.opening_hours for update to authenticated
  using (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]))
  with check (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));
create policy opening_hours_delete on public.opening_hours for delete to authenticated
  using (private.has_role(tenant_id, array['owner','manager']::public.tenant_role[]));

-- -------------------------------------------------------------- menu_items
-- select is a table-level grant, so the new columns are readable by anon/authenticated already.
alter table public.menu_items
  add column allergens text[] not null default '{}',
  add column dietary text[] not null default '{}',
  add constraint menu_items_allergens_valid check (
    allergens <@ array['gluten','crustaceans','eggs','fish','peanuts','soybeans','milk','nuts',
                       'celery','mustard','sesame','sulphites','lupin','molluscs']::text[]
  ),
  add constraint menu_items_dietary_valid check (
    dietary <@ array['vegetarian','vegan','spicy']::text[]
  );

-- insert is table-level; managers may also update the labels (update is column-level).
grant update (allergens, dietary) on public.menu_items to authenticated;
