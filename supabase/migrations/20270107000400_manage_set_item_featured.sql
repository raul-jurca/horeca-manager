-- Spec 006 AC 10, part 006b: the Recommended star on its own. manage_upsert_item rewrites every field of an item, so a
-- star tap built on it could overwrite a concurrent edit of the name or price. This writes `featured` only.
-- Errors: PL001/42501 from the gate, 22023 (featured), MG010 (unknown, other tenant's or archived item).
-- Cache: tenant:<id>:menu.
create function public.manage_set_item_featured(p_tenant_id uuid, p_item_id uuid, p_featured boolean)
returns public.menu_items
language plpgsql security definer set search_path = '' as $$
declare v_row public.menu_items;
begin
  perform private.menu_begin(p_tenant_id);
  if p_featured is null then perform private.manage_raise('invalid_input', 'featured'); end if;
  update public.menu_items i set featured = p_featured
  where i.id = p_item_id and i.tenant_id = p_tenant_id and i.archived_at is null
  returning * into v_row;
  if not found then perform private.manage_raise('not_found'); end if;
  return v_row;
end $$;
revoke all on function public.manage_set_item_featured(uuid, uuid, boolean) from public, anon;
grant execute on function public.manage_set_item_featured(uuid, uuid, boolean) to authenticated;
