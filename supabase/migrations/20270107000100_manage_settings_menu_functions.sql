-- Spec 006 (manage), part 006b, task B1, part 2 of 3: the definer functions of settings and menu.
--
-- Every function below is `security definer` with search_path '' and checks, first, the caller's role (owner or
-- manager, active) and the plan feature `menu_admin` (private.manage_require). The tenant is the p_tenant_id the
-- server derived from the route; it is never taken from a row the client names: a row of another tenant is
-- "not found" (MG010), the same answer as an unknown id.
--
--   function                       who               error codes (SQLSTATE; detail)                         changes (cache tag, AC 6-13)
--   manage_update_profile          owner, manager    42501 (timezone | country: owner only), 22023 (field), tenant:<slug>, tenant:<id>
--                                  (timezone and     MG008 (orders, reservations, queue: what blocks),
--                                  country: owner)   MG014 (profile: demo text is read-only)
--   set_tenant_money_display       owner, manager    22023 (symbol, position, space, decimal_separator,     tenant:<slug>, tenant:<id>
--                                                    thousands_separator, separators)
--   manage_replace_hours           owner, manager    22023 (rows, weekday, opens_at, closes_at),            tenant:<id>:hours
--                                                    MG001 (the weekday of the first overlap)
--   manage_upsert_category         owner, manager    22023 (name, station), MG010 (unknown category)        tenant:<id>:menu
--   manage_move_category           owner, manager    22023 (to_index), MG010                                tenant:<id>:menu
--   manage_delete_category         owner, manager    MG002 (items: it still has active items), MG010        tenant:<id>:menu
--   manage_upsert_item             owner, manager    22023 (name, description, price_minor, category_id,    tenant:<id>:menu
--                                                    allergens, dietary), MG010 (unknown or archived item)
--   manage_move_item               owner, manager    22023 (to_index), MG010                                tenant:<id>:menu
--   manage_delete_item             owner, manager    MG010; returns 'deleted' or 'archived'                 tenant:<id>:menu
-- PL001 (feature_not_in_plan) and 42501 (forbidden) come from the gate, as everywhere.

-- ============================================================ composite results
create type public.manage_profile as (
  id uuid, slug text, name text, description text, address text, phone text, timezone text, country text);
create type public.manage_money_display as (
  currency text, currency_symbol text, symbol_position text, symbol_space boolean,
  decimal_separator text, thousands_separator text);

-- ============================================================ small helpers
-- No control, zero-width or bidirectional-override characters (the text is shown on tickets and bills). p_multiline lets a line
-- break through (descriptions).
create function private.manage_text_ok(p_text text, p_multiline boolean default false) returns boolean
language sql immutable set search_path = '' as $$
  select p_text is not null and case when p_multiline
    then p_text !~ '[\u0001-\u0009\u000b\u000c\u000e-\u001f\u007f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]'
    else p_text !~ '[[:cntrl:]\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]' end;
$$;
revoke all on function private.manage_text_ok(text, boolean) from public, anon, authenticated;

-- The gate of the menu writers: role and feature, then the tenant-wide menu lock, then the gate again (a caller
-- who waited for another writer is checked against what that writer committed, as the staff writers do).
create function private.menu_begin(p_tenant_id uuid) returns public.tenant_role
language plpgsql security definer set search_path = '' as $$
begin
  perform private.manage_require(p_tenant_id);
  perform pg_advisory_xact_lock(hashtextextended('menu:' || p_tenant_id::text, 0));
  return private.manage_require(p_tenant_id);
end $$;
revoke all on function private.menu_begin(uuid) from public, anon, authenticated;

-- ============================================================ opening hours: periods (spec 004 and 005 amendments)
-- Rows are half-open [opens_at, closes_at). closes_at <= opens_at means the row ends after midnight, and a row that
-- ends at 00:00 ends at 24:00 of its own day. Rows that touch (one closes exactly when the next opens, across
-- midnight and from Sunday to Monday) are ONE open period.
--
-- hours_period_end_local(tenant, local time): the end of the period that contains that local wall-clock time.
--   * p_local itself when it lies in no row (the restaurant is closed: the period is empty),
--   * null when the touching rows cover the whole week (no end): the search stops after 7 days,
--   * else the local end of the last touching row.
create function private.hours_period_end_local(p_tenant_id uuid, p_local timestamp) returns timestamp
language plpgsql stable set search_path = '' as $$
declare
  v_end timestamp;
  v_next timestamp;
  v_limit timestamp := p_local + interval '7 days';
begin
  -- the row that contains p_local (a row of the day before may run past midnight): the latest end wins
  select max(r.l_close) into v_end
  from (
    select case when h.closes_at <= h.opens_at then (d.d + 1) + h.closes_at else d.d + h.closes_at end as l_close,
           d.d + h.opens_at as l_open
    from (values (p_local::date), (p_local::date - 1)) d(d)
    join public.opening_hours h on h.tenant_id = p_tenant_id and h.weekday = extract(isodow from d.d)::int - 1
  ) r
  where r.l_open <= p_local and p_local < r.l_close;
  if v_end is null then return p_local; end if;

  loop
    -- a period that runs 7 days from p_local covers the whole week and never ends
    if v_end >= v_limit then return null; end if;
    -- a row that opens exactly when this one closes (v_end may be 24:00, which is 00:00 of the next date)
    select max(case when h.closes_at <= h.opens_at then (v_end::date + 1) + h.closes_at else v_end::date + h.closes_at end)
      into v_next
    from public.opening_hours h
    where h.tenant_id = p_tenant_id
      and h.weekday = extract(isodow from v_end::date)::int - 1
      and h.opens_at = v_end::time;
    exit when v_next is null;
    v_end := v_next;
  end loop;
  return v_end;
end $$;
revoke all on function private.hours_period_end_local(uuid, timestamp) from public, anon, authenticated;

-- The SQL twin of periodEnd(rows, instant) in apps/web/lib/domain/hours/periods.ts (B2), checked against the shared
-- case table packages/shared/src/hours-cases.ts. null = no end; the instant itself = closed at that instant.
-- A local closing time inside the spring gap closes one hour earlier and one in the repeated autumn hour is the
-- first occurrence, like private.res_slots always did.
create function private.hours_period_end(p_tenant_id uuid, p_at timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  v_tz text;
  v_local timestamp;
  v_end timestamp;
  v_utc timestamptz;
begin
  select t.timezone into v_tz from public.tenants t where t.id = p_tenant_id;
  if not found then return p_at; end if;
  v_local := p_at at time zone v_tz;
  v_end := private.hours_period_end_local(p_tenant_id, v_local);
  if v_end is null then return null; end if;
  if v_end = v_local then return p_at; end if;
  v_utc := coalesce(private.res_local_to_utc(v_end, v_tz), (v_end at time zone v_tz) - interval '1 hour');
  -- p_at in the repeated autumn hour (its second occurrence) with a closing time inside that hour: the first
  -- occurrence is already behind p_at, so the later one is the end
  if v_utc <= p_at then v_utc := v_end at time zone v_tz; end if;
  return v_utc;
end $$;
revoke all on function private.hours_period_end(uuid, timestamptz) from public, anon, authenticated;

-- ============================================================ opening hours: validation
-- The weekday (0 = Monday) of the row that starts first in the first overlapping pair of the week, or null when no
-- two rows overlap. The week is a cycle of 10080 minutes, so Sunday's overnight row is compared with Monday's rows
-- (b is also tried one week earlier and later). Touching is not an overlap.
create function private.hours_overlap_weekday(p_tenant_id uuid) returns int
language sql stable set search_path = '' as $$
  with r as (
    select h.id, h.weekday,
      h.weekday * 1440 + extract(epoch from h.opens_at) / 60 as s,
      case when h.closes_at <= h.opens_at then 1440 else 0 end
        + (extract(epoch from h.closes_at) - extract(epoch from h.opens_at)) / 60 as len
    from public.opening_hours h where h.tenant_id = p_tenant_id)
  select case when a.s <= b.s + o.off then a.weekday else b.weekday end
  from r a
  join r b on a.id < b.id
  cross join (values (-10080), (0), (10080)) o(off)
  where a.s < b.s + o.off + b.len and b.s + o.off < a.s + a.len
  order by 1
  limit 1;
$$;
revoke all on function private.hours_overlap_weekday(uuid) from public, anon, authenticated;

-- MG001 (detail: the weekday) when the week of the tenant has an overlap. Called once, after the whole week is in.
create function private.hours_validate(p_tenant_id uuid) returns void
language plpgsql stable set search_path = '' as $$
declare v_weekday int := private.hours_overlap_weekday(p_tenant_id);
begin
  if v_weekday is not null then perform private.manage_raise('hours_overlap', v_weekday::text); end if;
end $$;
revoke all on function private.hours_validate(uuid) from public, anon, authenticated;

-- ============================================================ profile
create function public.manage_update_profile(
  p_tenant_id uuid, p_name text, p_description text, p_address text, p_phone text,
  p_timezone text default null, p_country text default null)
returns public.manage_profile
language plpgsql security definer set search_path = '' as $$
declare
  v_role public.tenant_role;
  v_old public.tenants;
  v_name text := btrim(p_name);
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_tz text;
  v_country text;
  v_blockers text[];
begin
  v_role := private.manage_require(p_tenant_id);
  select * into v_old from public.tenants t where t.id = p_tenant_id;

  if v_name is null or length(v_name) not between 1 and 120 or not private.manage_text_ok(v_name) then
    perform private.manage_raise('invalid_input', 'name');
  end if;
  if v_description is not null and (length(v_description) > 500 or not private.manage_text_ok(v_description, true)) then
    perform private.manage_raise('invalid_input', 'description');
  end if;
  if v_address is not null and (length(v_address) > 200 or not private.manage_text_ok(v_address)) then
    perform private.manage_raise('invalid_input', 'address');
  end if;
  if v_phone is not null and (length(v_phone) > 40 or v_phone !~ '^\+?[0-9][0-9 ().-]{4,38}[0-9]$') then
    perform private.manage_raise('invalid_input', 'phone');
  end if;

  -- null means "leave as it is"; a value equal to the stored one is not a change (a manager's form can send both)
  v_tz := case when p_timezone is not distinct from v_old.timezone then null else p_timezone end;
  v_country := case when p_country is not distinct from v_old.country then null else p_country end;
  if v_tz is not null and v_role <> 'owner' then perform private.manage_raise('forbidden', 'timezone'); end if;
  if v_country is not null and v_role <> 'owner' then perform private.manage_raise('forbidden', 'country'); end if;
  if v_tz is not null and not private.is_valid_timezone(v_tz) then perform private.manage_raise('invalid_input', 'timezone'); end if;
  if v_country is not null and not exists (select 1 from private.country_phone_rules c where c.country = v_country) then
    perform private.manage_raise('invalid_input', 'country');
  end if;

  -- Q-Y: the demo's name, description, address and phone are read-only (saving what is already there is fine)
  if v_old.is_demo and (v_name is distinct from v_old.name or v_description is distinct from v_old.description
      or v_address is distinct from v_old.address or v_phone is distinct from v_old.phone) then
    perform private.manage_raise('demo_locked', 'profile');
  end if;

  if v_tz is not null then
    -- Lock order of the queue and reservation writers: queue (1), reservations (2); then the tenant row, taken
    -- `for no key update` so a writer holding a key-share lock through its foreign key cannot deadlock with us.
    perform private.qu_lock(p_tenant_id);
    perform private.res_lock(p_tenant_id);
    -- (3) the order-counter row, the lock pos_open_order takes before it opens an order: an order being opened right
    -- now either commits before the check below or waits until the timezone is saved
    insert into private.order_counters (tenant_id, last_number) values (p_tenant_id, 0)
    on conflict (tenant_id) do update set last_number = private.order_counters.last_number;
    v_blockers := array_remove(array[
      case when exists (select 1 from public.orders o where o.tenant_id = p_tenant_id and o.status = 'open')
           then 'orders' end,
      case when exists (select 1 from public.reservations r where r.tenant_id = p_tenant_id
                        and r.status in ('requested', 'booked') and r.starts_at > now())
           then 'reservations' end,
      -- an entry past its expiry is only waiting on the lazy write that persists it: it does not block
      case when exists (select 1 from public.queue_entries q where q.tenant_id = p_tenant_id
                        and q.status in ('waiting', 'called') and q.expires_at > now())
           then 'queue' end], null);
    if cardinality(v_blockers) > 0 then
      perform private.manage_raise('timezone_blocked', array_to_string(v_blockers, ','));
    end if;
  end if;

  perform 1 from public.tenants t where t.id = p_tenant_id for no key update;
  update public.tenants t
  set name = v_name, description = v_description, address = v_address, phone = v_phone,
      timezone = coalesce(v_tz, t.timezone), country = coalesce(v_country, t.country)
  where t.id = p_tenant_id;

  return (select row(t.id, t.slug, t.name, t.description, t.address, t.phone, t.timezone, t.country)::public.manage_profile
          from public.tenants t where t.id = p_tenant_id);
end $$;
revoke all on function public.manage_update_profile(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.manage_update_profile(uuid, text, text, text, text, text, text) to authenticated;

-- ============================================================ money display
-- The currency itself stays platform-admin only (set_tenant_currency). thousands_separator: '.', ',', U+00A0 or ''.
create function public.set_tenant_money_display(
  p_tenant_id uuid, p_symbol text, p_position text, p_space boolean, p_decimal_separator text, p_thousands_separator text)
returns public.manage_money_display
language plpgsql security definer set search_path = '' as $$
declare v_symbol text := btrim(p_symbol);
begin
  perform private.manage_require(p_tenant_id);
  if v_symbol is null or length(v_symbol) not between 1 and 8 or not private.manage_text_ok(v_symbol) then
    perform private.manage_raise('invalid_input', 'symbol');
  end if;
  if p_position is null or p_position not in ('prefix', 'suffix') then perform private.manage_raise('invalid_input', 'position'); end if;
  if p_space is null then perform private.manage_raise('invalid_input', 'space'); end if;
  if p_decimal_separator is null or p_decimal_separator not in (',', '.') then
    perform private.manage_raise('invalid_input', 'decimal_separator');
  end if;
  if p_thousands_separator is null or p_thousands_separator not in ('.', ',', E'\u00a0', '') then
    perform private.manage_raise('invalid_input', 'thousands_separator');
  end if;
  if p_decimal_separator = p_thousands_separator then perform private.manage_raise('invalid_input', 'separators'); end if;

  update public.tenants t
  set currency_symbol = v_symbol, symbol_position = p_position, symbol_space = p_space,
      decimal_separator = p_decimal_separator, thousands_separator = p_thousands_separator
  where t.id = p_tenant_id;
  return (select row(t.currency, t.currency_symbol, t.symbol_position, t.symbol_space, t.decimal_separator, t.thousands_separator)::public.manage_money_display
          from public.tenants t where t.id = p_tenant_id);
end $$;
revoke all on function public.set_tenant_money_display(uuid, text, text, boolean, text, text) from public, anon;
grant execute on function public.set_tenant_money_display(uuid, text, text, boolean, text, text) to authenticated;

-- ============================================================ opening hours: the writer
-- Replaces the whole week: p_rows is [{"weekday": 0..6 (0 = Monday), "opens_at": "HH:MM", "closes_at": "HH:MM"}, ...],
-- 15-minute steps, closes_at <= opens_at means after midnight, "Open all day" is two touching rows
-- (00:00-12:00 and 12:00-00:00). The old rows are deleted and the new ones inserted (new ids every time: nothing
-- may reference an opening_hours id), then the WHOLE week is validated once (MG001). An empty array is a week of
-- "Closed".
create function public.manage_replace_hours(p_tenant_id uuid, p_rows jsonb)
returns setof public.opening_hours
language plpgsql security definer set search_path = '' as $$
declare
  v_el jsonb;
  v_time text := '^([01][0-9]|2[0-3]):(00|15|30|45)(:00)?$';
begin
  perform private.manage_require(p_tenant_id);
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 70 then
    perform private.manage_raise('invalid_input', 'rows');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hours:' || p_tenant_id::text, 0));
  perform private.manage_require(p_tenant_id);

  for v_el in select e from jsonb_array_elements(p_rows) e loop
    if jsonb_typeof(v_el) <> 'object' then perform private.manage_raise('invalid_input', 'rows'); end if;
    if coalesce(jsonb_typeof(v_el->'weekday'), '') <> 'number' or (v_el->>'weekday') !~ '^[0-6]$' then
      perform private.manage_raise('invalid_input', 'weekday');
    end if;
    if coalesce(jsonb_typeof(v_el->'opens_at'), '') <> 'string' or (v_el->>'opens_at') !~ v_time then
      perform private.manage_raise('invalid_input', 'opens_at');
    end if;
    if coalesce(jsonb_typeof(v_el->'closes_at'), '') <> 'string' or (v_el->>'closes_at') !~ v_time
       or (v_el->>'closes_at')::time = (v_el->>'opens_at')::time then
      perform private.manage_raise('invalid_input', 'closes_at');
    end if;
  end loop;

  delete from public.opening_hours h where h.tenant_id = p_tenant_id;
  insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
  select p_tenant_id, (e->>'weekday')::smallint, (e->>'opens_at')::time, (e->>'closes_at')::time
  from jsonb_array_elements(p_rows) e;
  perform private.hours_validate(p_tenant_id);

  return query select h.* from public.opening_hours h where h.tenant_id = p_tenant_id order by h.weekday, h.opens_at;
end $$;
revoke all on function public.manage_replace_hours(uuid, jsonb) from public, anon;
grant execute on function public.manage_replace_hours(uuid, jsonb) to authenticated;

-- ============================================================ menu categories
create function public.manage_upsert_category(p_tenant_id uuid, p_category_id uuid, p_name text, p_station text)
returns public.menu_categories
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(p_name);
  v_row public.menu_categories;
begin
  perform private.menu_begin(p_tenant_id);
  if v_name is null or length(v_name) not between 1 and 120 or not private.manage_text_ok(v_name) then
    perform private.manage_raise('invalid_input', 'name');
  end if;
  if p_station is null or p_station not in ('kitchen', 'bar') then perform private.manage_raise('invalid_input', 'station'); end if;

  if p_category_id is null then
    insert into public.menu_categories (tenant_id, name, station, sort_order)
    values (p_tenant_id, v_name, p_station,
            (select coalesce(max(c.sort_order), 0) + 1 from public.menu_categories c where c.tenant_id = p_tenant_id))
    returning * into v_row;
  else
    -- a station change reaches only lines added later: order_lines keep the station they were added with
    update public.menu_categories c set name = v_name, station = p_station
    where c.id = p_category_id and c.tenant_id = p_tenant_id returning * into v_row;
    if not found then perform private.manage_raise('not_found'); end if;
  end if;
  return v_row;
end $$;

-- p_to_index: the 0-based place in the tenant's order (drag, or up/down = one less or more); clamped to the list.
-- Renumbers 1..n and returns the list in its new order.
create function public.manage_move_category(p_tenant_id uuid, p_category_id uuid, p_to_index int)
returns setof public.menu_categories
language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_to int;
begin
  perform private.menu_begin(p_tenant_id);
  if p_to_index is null then perform private.manage_raise('invalid_input', 'to_index'); end if;
  select array_agg(c.id order by c.sort_order, c.created_at, c.id) into v_ids
  from public.menu_categories c where c.tenant_id = p_tenant_id;
  if v_ids is null or array_position(v_ids, p_category_id) is null then perform private.manage_raise('not_found'); end if;
  v_to := least(greatest(p_to_index, 0), cardinality(v_ids) - 1);
  v_ids := array_remove(v_ids, p_category_id);
  v_ids := v_ids[1:v_to] || p_category_id || v_ids[v_to + 1:cardinality(v_ids)];
  update public.menu_categories c set sort_order = o.n
  from unnest(v_ids) with ordinality o(id, n)
  where c.id = o.id and c.tenant_id = p_tenant_id and c.sort_order <> o.n;
  return query select c.* from public.menu_categories c where c.tenant_id = p_tenant_id order by c.sort_order, c.created_at, c.id;
end $$;

-- MG002 (detail: items) while the category has active items. Its archived items go with it (the foreign key cascades;
-- their order lines keep the name, price and station they were added with, only the link is cleared).
create function public.manage_delete_category(p_tenant_id uuid, p_category_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform private.menu_begin(p_tenant_id);
  perform 1 from public.menu_categories c where c.id = p_category_id and c.tenant_id = p_tenant_id for update;
  if not found then perform private.manage_raise('not_found'); end if;
  if exists (select 1 from public.menu_items i
             where i.tenant_id = p_tenant_id and i.category_id = p_category_id and i.archived_at is null) then
    perform private.manage_raise('category_not_empty', 'items');
  end if;
  delete from public.menu_categories c where c.id = p_category_id and c.tenant_id = p_tenant_id;
  return p_category_id;
end $$;

-- ============================================================ menu items
-- p_item_id null creates. The price is in minor units of the TENANT's currency (the currency column is never an
-- argument: it is read from the tenant, and the existing trigger enforces it). p_available null is true on create and
-- "unchanged" on update; p_featured null is false on create and "unchanged" on update. An archived item is not found.
create function public.manage_upsert_item(
  p_tenant_id uuid, p_item_id uuid, p_category_id uuid, p_name text, p_description text, p_price_minor int,
  p_allergens text[], p_dietary text[], p_available boolean, p_featured boolean)
returns public.menu_items
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(p_name);
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_allergens text[];
  v_dietary text[];
  v_old public.menu_items;
  v_row public.menu_items;
begin
  perform private.menu_begin(p_tenant_id);
  if v_name is null or length(v_name) not between 1 and 120 or not private.manage_text_ok(v_name) then
    perform private.manage_raise('invalid_input', 'name');
  end if;
  if v_description is not null and (length(v_description) > 1000 or not private.manage_text_ok(v_description, true)) then
    perform private.manage_raise('invalid_input', 'description');
  end if;
  if p_price_minor is null or p_price_minor not between 0 and 100000000 then perform private.manage_raise('invalid_input', 'price_minor'); end if;
  if p_category_id is null or not exists (select 1 from public.menu_categories c where c.id = p_category_id and c.tenant_id = p_tenant_id) then
    perform private.manage_raise('invalid_input', 'category_id');
  end if;
  select coalesce(array_agg(distinct a order by a), '{}') into v_allergens from unnest(coalesce(p_allergens, '{}')) a;
  select coalesce(array_agg(distinct d order by d), '{}') into v_dietary from unnest(coalesce(p_dietary, '{}')) d;
  if not v_allergens <@ array['gluten','crustaceans','eggs','fish','peanuts','soybeans','milk','nuts','celery',
                              'mustard','sesame','sulphites','lupin','molluscs']::text[] then
    perform private.manage_raise('invalid_input', 'allergens');
  end if;
  if not v_dietary <@ array['vegetarian','vegan','spicy']::text[] then perform private.manage_raise('invalid_input', 'dietary'); end if;

  if p_item_id is null then
    insert into public.menu_items (tenant_id, category_id, name, description, price_minor, currency, available, featured,
                                   allergens, dietary, sort_order)
    values (p_tenant_id, p_category_id, v_name, v_description, p_price_minor,
            (select t.currency from public.tenants t where t.id = p_tenant_id),
            coalesce(p_available, true), coalesce(p_featured, false), v_allergens, v_dietary,
            (select coalesce(max(i.sort_order), 0) + 1 from public.menu_items i
             where i.tenant_id = p_tenant_id and i.category_id = p_category_id and i.archived_at is null))
    returning * into v_row;
  else
    select * into v_old from public.menu_items i
    where i.id = p_item_id and i.tenant_id = p_tenant_id and i.archived_at is null for no key update;
    if not found then perform private.manage_raise('not_found'); end if;
    update public.menu_items i
    set category_id = p_category_id, name = v_name, description = v_description, price_minor = p_price_minor,
        available = coalesce(p_available, i.available), featured = coalesce(p_featured, i.featured),
        allergens = v_allergens, dietary = v_dietary,
        -- moved to another category: last place there
        sort_order = case when v_old.category_id = p_category_id then i.sort_order else
          (select coalesce(max(j.sort_order), 0) + 1 from public.menu_items j
           where j.tenant_id = p_tenant_id and j.category_id = p_category_id and j.archived_at is null) end
    where i.id = v_old.id and i.tenant_id = p_tenant_id returning * into v_row;
  end if;
  return v_row;
end $$;

-- Reorders an item inside its category (active items only); returns the category's active items in the new order.
create function public.manage_move_item(p_tenant_id uuid, p_item_id uuid, p_to_index int)
returns setof public.menu_items
language plpgsql security definer set search_path = '' as $$
declare
  v_category uuid;
  v_ids uuid[];
  v_to int;
begin
  perform private.menu_begin(p_tenant_id);
  if p_to_index is null then perform private.manage_raise('invalid_input', 'to_index'); end if;
  select i.category_id into v_category from public.menu_items i
  where i.id = p_item_id and i.tenant_id = p_tenant_id and i.archived_at is null;
  if not found then perform private.manage_raise('not_found'); end if;
  select array_agg(i.id order by i.sort_order, i.created_at, i.id) into v_ids
  from public.menu_items i where i.tenant_id = p_tenant_id and i.category_id = v_category and i.archived_at is null;
  v_to := least(greatest(p_to_index, 0), cardinality(v_ids) - 1);
  v_ids := array_remove(v_ids, p_item_id);
  v_ids := v_ids[1:v_to] || p_item_id || v_ids[v_to + 1:cardinality(v_ids)];
  update public.menu_items i set sort_order = o.n
  from unnest(v_ids) with ordinality o(id, n)
  where i.id = o.id and i.tenant_id = p_tenant_id and i.sort_order <> o.n;
  return query select i.* from public.menu_items i
    where i.tenant_id = p_tenant_id and i.category_id = v_category and i.archived_at is null
    order by i.sort_order, i.created_at, i.id;
end $$;

-- Q-W: an item that any order line references is ARCHIVED (archived_at set, never restorable, hidden from every
-- client read, refused by pos_add_line); one that no line references is deleted. Returns 'archived' or 'deleted'.
-- The row is locked first, so a line being added right now (its foreign key takes a key-share lock) is either
-- seen here or waits for this transaction.
create function public.manage_delete_item(p_tenant_id uuid, p_item_id uuid)
returns text
language plpgsql security definer set search_path = '' as $$
begin
  perform private.menu_begin(p_tenant_id);
  perform 1 from public.menu_items i
  where i.id = p_item_id and i.tenant_id = p_tenant_id and i.archived_at is null for update;
  if not found then perform private.manage_raise('not_found'); end if;
  if exists (select 1 from public.order_lines l where l.tenant_id = p_tenant_id and l.menu_item_id = p_item_id) then
    update public.menu_items i set archived_at = now(), featured = false
    where i.id = p_item_id and i.tenant_id = p_tenant_id;
    return 'archived';
  end if;
  delete from public.menu_items i where i.id = p_item_id and i.tenant_id = p_tenant_id;
  return 'deleted';
end $$;

revoke all on function
  public.manage_upsert_category(uuid, uuid, text, text), public.manage_move_category(uuid, uuid, int),
  public.manage_delete_category(uuid, uuid),
  public.manage_upsert_item(uuid, uuid, uuid, text, text, int, text[], text[], boolean, boolean),
  public.manage_move_item(uuid, uuid, int), public.manage_delete_item(uuid, uuid)
  from public, anon;
grant execute on function
  public.manage_upsert_category(uuid, uuid, text, text), public.manage_move_category(uuid, uuid, int),
  public.manage_delete_category(uuid, uuid),
  public.manage_upsert_item(uuid, uuid, uuid, text, text, int, text[], text[], boolean, boolean),
  public.manage_move_item(uuid, uuid, int), public.manage_delete_item(uuid, uuid)
  to authenticated;

-- ============================================================ spec 004 amendment 1: the end-by-close rule uses the period
-- private.res_slots as before (see 20270103000100), except the closing check: a booking must end by the end of the
-- OPEN PERIOD its start falls in, not by the end of its row (an 11:00 booking of 120 minutes is offered on an
-- all-day restaurant). A period without an end (touching rows all week long) only asks the booking to fit its
-- duration. The slot grid and the service day still belong to the row the slot starts in.
create or replace function private.res_slots(
  p_tenant_id uuid, p_day date, p_party int, p_now timestamptz, p_enforce_lead boolean, p_exclude uuid default null)
returns table (starts_at timestamptz, ends_at timestamptz, reason text)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
declare
  v_tz text;
  v_set public.reservation_settings;
  v_dur interval;
  v_biggest int;
  v_weekday int := extract(isodow from p_day)::int - 1;  -- 0 = Monday, like opening_hours.weekday
  v_today date;
begin
  select t.timezone into v_tz from public.tenants t where t.id = p_tenant_id;
  if not found then return; end if;
  v_set := private.res_settings(p_tenant_id);
  v_dur := make_interval(mins => v_set.duration);
  v_today := (p_now at time zone v_tz)::date;
  select coalesce(max(d.seats), 0) into v_biggest from public.dining_tables d where d.tenant_id = p_tenant_id;

  return query
  with hours as (
    select p_day + h.opens_at as l_open,
           case when h.closes_at <= h.opens_at then (p_day + 1) + h.closes_at else p_day + h.closes_at end as l_close,
           -- the end of the open period the row belongs to (touching rows merge, spec 006 AC 7); null = no end
           private.hours_period_end_local(p_tenant_id, p_day + h.opens_at) as l_pclose
    from public.opening_hours h
    where h.tenant_id = p_tenant_id and h.weekday = v_weekday
  ), steps as (
    select g.l_start, h.l_close, h.l_pclose
    from hours h
    cross join lateral (
      select h.l_open + n * interval '15 minutes' as l_start from generate_series(0, 95) n
    ) g
    where g.l_start < h.l_close
  ), slots as (
    select distinct on (u.s_utc) u.s_utc, u.c_utc
    from (
      select private.res_local_to_utc(st.l_start, v_tz) as s_utc,
             case when st.l_pclose is null then 'infinity'::timestamptz
                  else coalesce(private.res_local_to_utc(st.l_pclose, v_tz), (st.l_pclose at time zone v_tz) - interval '1 hour') end as c_utc
      from steps st
    ) u
    where u.s_utc is not null
    order by u.s_utc, u.c_utc desc
  )
  select sl.s_utc, sl.s_utc + v_dur,
    case
      when sl.s_utc < p_now then 'past'
      when p_enforce_lead and sl.s_utc < p_now + make_interval(mins => v_set.min_lead) then 'too_soon'
      when sl.s_utc + v_dur > sl.c_utc or (sl.s_utc at time zone v_tz)::date > v_today + v_set.horizon_days then 'closed'
      when v_biggest < p_party or not exists (
        select 1 from public.dining_tables d
        where d.tenant_id = p_tenant_id and d.seats >= p_party
          and not exists (
            select 1 from public.reservations r
            where r.tenant_id = p_tenant_id and r.table_id = d.id and r.status in ('booked', 'seated')
              and r.id is distinct from p_exclude
              and tstzrange(r.starts_at, r.ends_at) && tstzrange(sl.s_utc, sl.s_utc + v_dur))
      ) then 'full'
    end
  from slots sl
  order by sl.s_utc;
end $$;
revoke all on function private.res_slots(uuid, date, int, timestamptz, boolean, uuid) from public, anon, authenticated;

-- ============================================================ spec 005 amendment 1: the stored end of an entry
-- The end of the open period that contains p_at, or null when p_at is outside every row (closed). A whole week of
-- touching rows has no end: p_at + 12 hours. queue_entries.expires_at (set at join from this, and read by the lazy
-- expiry; the spec calls it service_ends_at) therefore never points at an opening_hours id.
create or replace function private.qu_service_end(p_tenant_id uuid, p_at timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare v_end timestamptz := private.hours_period_end(p_tenant_id, p_at);
begin
  if v_end is null then return p_at + interval '12 hours'; end if;
  if v_end <= p_at then return null; end if;
  return v_end;
end $$;
revoke all on function private.qu_service_end(uuid, timestamptz) from public, anon, authenticated;

-- ============================================================ spec 003 amendment 6: archived items
-- pos_add_line as in 20261224000000, plus the archived refusal (POS08, detail archived) and a key-share lock on the item.
create or replace function public.pos_add_line(
  p_tenant_id uuid, p_order_id uuid, p_menu_item_id uuid, p_quantity int, p_note text, p_client_key uuid)
returns public.order_lines language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_line public.order_lines;
  v_item record;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.pos_require_role(p_tenant_id, array['owner','manager','waiter']::public.tenant_role[]);
  if p_quantity is null or p_quantity not between 1 and 99 then perform private.pos_raise('invalid_input', 'quantity'); end if;
  if length(v_note) > 140 then perform private.pos_raise('invalid_input', 'note'); end if;
  if p_client_key is null or p_menu_item_id is null then perform private.pos_raise('invalid_input', 'client_key'); end if;

  v_order := private.pos_lock_order(p_tenant_id, p_order_id);

  select * into v_line from public.order_lines where tenant_id = p_tenant_id and client_key = p_client_key;
  if found then
    -- menu_item_id is null once the item was deleted: then compare the rest only
    if v_line.order_id <> v_order.id
       or (v_line.menu_item_id is not null and v_line.menu_item_id <> p_menu_item_id)
       or v_line.quantity <> p_quantity or v_line.note is distinct from v_note then
      perform private.pos_raise('idempotency_conflict');
    end if;
    return v_line;
  end if;

  if v_order.status <> 'open' then perform private.pos_raise('order_not_open', v_order.status); end if;

  select i.id, i.tenant_id, i.name, i.price_minor, i.currency, i.available, i.archived_at, c.station
  into v_item
  from public.menu_items i
  join public.menu_categories c on c.tenant_id = i.tenant_id and c.id = i.category_id
  where i.id = p_menu_item_id and i.tenant_id = p_tenant_id
  for key share of i;  -- manage_delete_item locks the row first, so an archive cannot slip past this line
  if not found then perform private.pos_raise('not_found'); end if;
  -- spec 003 amendment 6 AC 1: an archived item cannot be added (lines already on an order keep their snapshot)
  if v_item.archived_at is not null then perform private.pos_raise('unavailable_item', 'archived'); end if;
  if not v_item.available then perform private.pos_raise('unavailable_item'); end if;

  begin
    insert into public.order_lines (tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station, quantity, note, client_key)
    values (v_order.tenant_id, v_order.id, v_item.id, v_item.name, v_item.price_minor, v_item.currency, v_item.station, p_quantity, v_note, p_client_key)
    returning * into v_line;
  exception when unique_violation then
    -- the same key was used at the same moment on another order
    perform private.pos_raise('idempotency_conflict');
  end;
  perform private.pos_bump_version(v_order.id);
  return v_line;
end $$;

-- The sold-out switch (as in 20270106000100) never touches an archived item: it is answered like an unknown one.
create or replace function public.set_menu_item_available(p_item_id uuid, p_available boolean)
returns public.menu_items
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant_id uuid;
  v_item public.menu_items;
begin
  select tenant_id into v_tenant_id from public.menu_items where id = p_item_id and archived_at is null;
  -- an unknown (or archived) item is answered like a foreign one (forbidden), so the id cannot be probed
  if not found then perform private.pos_raise('forbidden'); end if;
  perform private.pos_require_role(v_tenant_id, array['owner','manager','host','waiter']::public.tenant_role[]);
  if p_available is null then perform private.pos_raise('invalid_input', 'available'); end if;
  update public.menu_items set available = p_available where id = p_item_id and tenant_id = v_tenant_id
  returning * into v_item;
  return v_item;
end $$;
