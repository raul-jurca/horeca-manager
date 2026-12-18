-- Hardening carried over from the T2 review.

-- 1. Immutable keys: clients may no longer update id, tenant_id, created_at, updated_at.
--    Table-level UPDATE is replaced by column-level UPDATE grants. area_id / category_id
--    stay updatable; the composite (tenant_id, x_id) foreign keys keep them in-tenant.
revoke update on public.areas, public.dining_tables, public.menu_categories, public.menu_items from authenticated;
grant update (name, sort_order) on public.areas to authenticated;
grant update (area_id, label, seats, pos_x, pos_y) on public.dining_tables to authenticated;
grant update (name, sort_order) on public.menu_categories to authenticated;
grant update (category_id, name, description, price_minor, currency, available, sort_order)
  on public.menu_items to authenticated;

-- 2. Slugs become DNS labels: also reject IDNA/punycode-style labels (xn--, any ab--).
alter table public.tenants
  add constraint tenants_slug_no_idna check (slug !~ '^[a-z0-9]{2}--');

-- 3. TRUNCATE is not covered by RLS; make sure clients never hold it.
revoke truncate on public.tenants, public.tenant_members, public.areas, public.dining_tables,
  public.menu_categories, public.menu_items from anon, authenticated;

-- 4. Safe defaults for future objects: a new table/sequence/function created by a
--    migration is NOT reachable by anon/authenticated until it is granted explicitly.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated, public;
