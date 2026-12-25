-- Spec 006 (manage), part 006b, task B1 addendum: the settings page reads the stored profile.
-- tenants.country has no client select grant (only definers read it), so owner and manager read it here, with the
-- rest of the profile the form shows and is_demo (which makes the text fields read-only, Q-Y). The money display
-- columns, description, address and phone are already client-readable (column grants), so they are not repeated.
create type public.manage_profile_view as (
  id uuid, slug text, name text, description text, address text, phone text, timezone text, country text, is_demo boolean);

create function public.manage_get_profile(p_tenant_id uuid)
returns public.manage_profile_view
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.manage_require(p_tenant_id);
  return (select row(t.id, t.slug, t.name, t.description, t.address, t.phone, t.timezone, t.country, t.is_demo)::public.manage_profile_view
          from public.tenants t where t.id = p_tenant_id);
end $$;
revoke all on function public.manage_get_profile(uuid) from public, anon;
grant execute on function public.manage_get_profile(uuid) to authenticated;
