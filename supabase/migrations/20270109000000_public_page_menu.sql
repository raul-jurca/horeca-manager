-- Spec 006 (manage), part 006e, task E1: the menu on the public page (AC 13a, 13b).
--
-- One published section per restaurant: shown or hidden, a title (at most 30 characters, null shows "From the menu"
-- in the app) and an ordered list of at most 4 menu item ids. Q16: it is separate from the Recommended star.
--
--   * public.public_page_menu: RLS on, no policy and no client grant. Every read and write is a definer (ADR 0015).
--   * item_ids has no foreign key (an array cannot have one). The publish definer accepts only ids of the tenant's own
--     non-archived items (MG010 otherwise), and both reads join menu_items on id AND tenant_id and skip archived or
--     missing items, so a foreign or stale id never renders. Archiving or deleting an item does NOT rewrite item_ids:
--     the reads skip it (AC 9), and the next publish replaces the whole list.
--   * An unavailable item stays in item_ids. The public read skips it (AC 6) and it returns by itself when it is
--     available again; the admin read flags it.
--   * Writers go through private.menu_begin (role, plan feature menu_admin, the manage session of #167, then the menu
--     lock), so they serialise with manage_delete_item: an item cannot be archived between the check and the upsert.
--   * The public read is feature public_page (every plan) and needs no session: anon may call it.
--   * Demo (AC 12): private.seed_demo_manage_state seeds the section of the bistro; private.reset_demo_tenant already
--     calls it after re-seeding, so the nightly reset restores it.

create table public.public_page_menu (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  shown boolean not null default true,
  title text check (title is null or (char_length(title) between 1 and 30)),
  item_ids uuid[] not null default '{}' check (cardinality(item_ids) <= 4),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.public_page_menu enable row level security;
revoke all on public.public_page_menu from anon, authenticated;
-- No policy: a direct select, insert, update or delete by a client is refused (no grant, and RLS would hide every row).
-- The primary key starts with tenant_id, so it is the tenant index.

-- ============================================================ shared builder
-- The picked items of a tenant, in the published order, as jsonb. Joins on id AND tenant_id; archived and missing items
-- are dropped. p_only_available also drops unavailable ones (the public read); the admin read keeps them, flagged.
create function private.ppm_items(p_tenant_id uuid, p_item_ids uuid[], p_only_available boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'name', i.name, 'description', i.description, 'price_minor', i.price_minor, 'currency', i.currency,
      'allergens', to_jsonb(i.allergens), 'dietary', to_jsonb(i.dietary), 'featured', i.featured,
      'available', i.available, 'category_id', i.category_id) order by p.ord), '[]'::jsonb)
  from unnest(p_item_ids) with ordinality as p(id, ord)
  join public.menu_items i on i.id = p.id and i.tenant_id = p_tenant_id and i.archived_at is null
  where (not p_only_available) or i.available;
$$;
revoke all on function private.ppm_items(uuid, uuid[], boolean) from public, anon, authenticated;

-- ============================================================ public read
-- {shown, title, items:[{id, name, description, price_minor, currency, allergens, dietary, featured}]}.
-- No row, shown = false, a plan without public_page or an unknown tenant: shown false and no items. The app shows
-- "From the menu" for a null title and no section for an empty list.
create function public.public_page_menu_section(p_tenant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.public_page_menu;
begin
  if p_tenant_id is null or not private.tenant_has_feature(p_tenant_id, 'public_page') then
    return jsonb_build_object('shown', false, 'title', null, 'items', '[]'::jsonb);
  end if;
  select * into v from public.public_page_menu where tenant_id = p_tenant_id;
  if not found or not v.shown then
    return jsonb_build_object('shown', false, 'title', null, 'items', '[]'::jsonb);  -- a hidden title is not published either
  end if;
  return jsonb_build_object('shown', true, 'title', to_jsonb(v.title),
    'items', (select coalesce(jsonb_agg(e - 'available' - 'category_id'), '[]'::jsonb)
              from jsonb_array_elements(private.ppm_items(p_tenant_id, v.item_ids, true)) e));
end $$;
revoke all on function public.public_page_menu_section(uuid) from public;
grant execute on function public.public_page_menu_section(uuid) to anon, authenticated;

-- ============================================================ admin read and publish
-- The admin view: {shown, title, updated_at, items:[... with available and category_id]}: every picked item that still
-- exists and is not archived, in the published order, unavailable ones included (flagged).
create function private.ppm_admin_view(p_tenant_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v public.public_page_menu;
begin
  select * into v from public.public_page_menu where tenant_id = p_tenant_id;
  if not found then
    -- shown is true like the column default: the screen starts with the switch on, so a first publish shows the section
    return jsonb_build_object('shown', true, 'title', null, 'updated_at', null, 'items', '[]'::jsonb);
  end if;
  return jsonb_build_object('shown', v.shown, 'title', to_jsonb(v.title), 'updated_at', v.updated_at,
                            'items', private.ppm_items(p_tenant_id, v.item_ids, false));
end $$;
revoke all on function private.ppm_admin_view(uuid) from public, anon, authenticated;

-- volatile: the gate slides the manage session
create function public.manage_get_public_page_menu(p_tenant_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.manage_require(p_tenant_id);
  return private.ppm_admin_view(p_tenant_id);
end $$;
revoke all on function public.manage_get_public_page_menu(uuid) from public, anon;
grant execute on function public.manage_get_public_page_menu(uuid) to authenticated;

-- Errors: 42501 (role, plan), MG017 (no manage session), 22023 (shown, title, item_ids: null or duplicate ids), MG009
-- (more than 4 ids), MG010 (an id is not a non-archived item of this tenant; detail item_ids). Cache: tenant:<id>:menu.
create function public.manage_publish_public_page_menu(p_tenant_id uuid, p_shown boolean, p_title text, p_item_ids uuid[])
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_title text;
begin
  perform private.menu_begin(p_tenant_id);
  if p_shown is null then perform private.manage_raise('invalid_input', 'shown'); end if;
  if p_item_ids is null or array_ndims(p_item_ids) > 1 or array_position(p_item_ids, null) is not null then
    perform private.manage_raise('invalid_input', 'item_ids');
  end if;
  if cardinality(p_item_ids) > 4 then perform private.manage_raise('too_many_public_dishes', 'item_ids'); end if;
  if (select count(distinct x) from unnest(p_item_ids) x) <> cardinality(p_item_ids) then
    perform private.manage_raise('invalid_input', 'item_ids');
  end if;
  v_title := nullif(btrim(p_title), '');
  if v_title is not null and (char_length(v_title) > 30 or not private.manage_text_ok(v_title)) then
    perform private.manage_raise('invalid_input', 'title');
  end if;
  if (select count(*) from public.menu_items i
      where i.id = any (p_item_ids) and i.tenant_id = p_tenant_id and i.archived_at is null) <> cardinality(p_item_ids) then
    perform private.manage_raise('not_found', 'item_ids');
  end if;
  insert into public.public_page_menu (tenant_id, shown, title, item_ids, updated_by)
  values (p_tenant_id, p_shown, v_title, p_item_ids, (select auth.uid()))
  on conflict (tenant_id) do update
    set shown = excluded.shown, title = excluded.title, item_ids = excluded.item_ids,
        updated_at = now(), updated_by = excluded.updated_by;
  return private.ppm_admin_view(p_tenant_id);
end $$;
revoke all on function public.manage_publish_public_page_menu(uuid, boolean, text, uuid[]) from public, anon;
grant execute on function public.manage_publish_public_page_menu(uuid, boolean, text, uuid[]) to authenticated;

-- ============================================================ demo (AC 12)
-- The 20270107000200 version plus the section of the bistro: four dishes in a fixed order. Safe to repeat.
create or replace function private.seed_demo_manage_state(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;
  update public.tenants set country = 'RO' where id = p_tenant_id;
  -- only the bistro has the seeded menu
  if p_tenant_id <> '10000000-0000-0000-0000-000000000001' then return; end if;
  update public.menu_items set featured = (id in (
      'e0000000-0000-0000-0001-000000000001',   -- Ciorbă de burtă
      'e0000000-0000-0000-0001-000000000007',   -- Sarmale cu mămăligă
      'e0000000-0000-0000-0001-000000000017'))  -- Papanași
  where tenant_id = p_tenant_id;
  -- a retired dish: archived, so it shows nowhere and cannot be added to an order (a fixed time: a reset restores the same row)
  insert into public.menu_items (id, tenant_id, category_id, name, description, price_minor, currency, available, sort_order,
                                 archived_at)
  values ('e0000000-0000-0000-0001-000000000029', p_tenant_id, 'c0000000-0000-0000-0001-000000000002',
          'Tocăniță de vițel', 'Scoasă din meniu', 4400, 'RON', false, 99, timestamptz '2026-11-25 09:00+00')
  on conflict (id) do update set archived_at = excluded.archived_at, featured = false
  where public.menu_items.tenant_id = p_tenant_id;
  -- the section on the public page (spec 006 AC 12)
  insert into public.public_page_menu (tenant_id, shown, title, item_ids, updated_by)
  values (p_tenant_id, true, 'Our recommendations', array[
      'e0000000-0000-0000-0001-000000000001',   -- Ciorbă de burtă
      'e0000000-0000-0000-0001-000000000007',   -- Sarmale cu mămăligă
      'e0000000-0000-0000-0001-000000000008',   -- Mici cu muștar
      'e0000000-0000-0000-0001-000000000017'    -- Papanași
    ]::uuid[], null)
  on conflict (tenant_id) do update
    set shown = excluded.shown, title = excluded.title, item_ids = excluded.item_ids, updated_by = null, updated_at = now();
end $$;
revoke all on function private.seed_demo_manage_state(uuid) from public, anon, authenticated;
grant execute on function private.seed_demo_manage_state(uuid) to service_role;
