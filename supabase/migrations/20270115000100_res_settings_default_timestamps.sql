-- #247: a restaurant with no reservation_settings row got a defaults record whose created_at and updated_at were
-- null, so the staff screen's loader (reservationSettingsSchema: both timestamps are not null) threw a ZodError and
-- the reserved-table badges silently came back empty. The row is still created lazily, on the first save, as the
-- reservations schema says; the defaults record now carries timestamps like a stored row, so every caller parses it.
create or replace function private.res_settings(p_tenant_id uuid) returns public.reservation_settings
language plpgsql stable set search_path = '' as $$
declare v public.reservation_settings;
begin
  select * into v from public.reservation_settings s where s.tenant_id = p_tenant_id;
  if not found then
    v.tenant_id := p_tenant_id;
    v.duration := 120;
    v.min_lead := 60;
    v.horizon_days := 14;
    v.max_party := 8;
    v.auto_confirm_max := 6;
    v.accepting := true;
    v.created_at := now();
    v.updated_at := now();
  end if;
  return v;
end $$;
revoke all on function private.res_settings(uuid) from public, anon, authenticated;
