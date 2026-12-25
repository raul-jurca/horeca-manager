-- Spec 004 (reservations), task E1, part 1 of 3: the schema.
--
--   * btree_gist (schema `extensions`), for the exclusion constraint on reservations.
--   * tenants.country (one of the 16 countries of packages/shared PHONE_COUNTRIES, default 'RO') and
--     private.country_phone_rules: the default prefix when a guest types a national phone number. No client grant on the column; only definer
--     functions read it. admin_create_tenant / admin_update_tenant gain p_country (service_role only, as before).
--   * reservation_settings, reservations, reservation_events, notifications (the outbox, reused by spec 005).
--   * RLS: members with the roles owner, manager, host or waiter read, and only while the plan has the
--     feature `reservations`. Nobody writes directly: no insert/update/delete grant, no write policy. Every write
--     is a security definer function (migration 20270103000100). The kitchen/bar role of spec 006 sees nothing.
--   * service_role (the server-only `deliver` job) may read notifications and update exactly four columns of
--     them: status, attempts, last_error, sent_at. A trigger keeps the status moves legal (a `sent` row never
--     goes back, so a repeated claim cannot send twice).
--
-- Notes for readers of the data model
--   * `reservation_settings` has no row until a manager saves one; private.res_settings(tenant) returns the
--     defaults then (this keeps an untouched tenant "empty" for admin_delete_tenant).
--   * `reservations.manage_token_hash` is sha256 of the guest's private token. It is not in the clients' column
--     grant, so `select *` from a client is refused: list the columns.
--   * Foreign keys to dining_tables are `on delete restrict`, like orders: a table that ever had a booking
--     cannot be deleted. The exclusion constraint only covers `booked` and `seated` rows.
--   * reservation_events has `at` instead of created_at/updated_at: it is append-only.

create extension if not exists btree_gist with schema extensions;

-- ============================================================ tenants.country
-- The 16 countries of packages/shared/src/phone.ts (PHONE_COUNTRIES); a parity test in packages/shared keeps
-- this list, private.country_phone_rules and the TypeScript table equal.
alter table public.tenants
  add column country text not null default 'RO',
  add constraint tenants_country_valid check (country in (
    'RO', 'MD', 'BG', 'HU', 'PL', 'DE', 'AT', 'FR', 'ES', 'PT', 'IT', 'NL', 'BE', 'GR', 'IE', 'GB'));
-- No grant: the column-level select grants of earlier migrations do not cover it, and nobody updates it.

-- Phone rules per country, the SQL twin of PHONE_COUNTRIES: calling code, national trunk prefix dropped from
-- national numbers, and the allowed length of the national number (after the code, without the trunk prefix).
create table private.country_phone_rules (
  country text primary key,
  code text not null check (code ~ '^[1-9][0-9]{0,2}$'),
  trunk text not null check (trunk ~ '^[0-9]*$'),
  min_len int not null,
  max_len int not null,
  constraint country_phone_rules_len check (min_len > 0 and max_len >= min_len)
);
revoke all on private.country_phone_rules from public, anon, authenticated;
alter table private.country_phone_rules enable row level security;  -- no policies: definer functions only
insert into private.country_phone_rules (country, code, trunk, min_len, max_len) values
  ('RO', '40', '0', 9, 9), ('MD', '373', '0', 8, 8), ('BG', '359', '0', 8, 9), ('HU', '36', '06', 8, 9),
  ('PL', '48', '', 9, 9), ('DE', '49', '0', 7, 11), ('AT', '43', '0', 4, 13), ('FR', '33', '0', 9, 9),
  ('ES', '34', '', 9, 9), ('PT', '351', '', 9, 9), ('IT', '39', '', 6, 11), ('NL', '31', '0', 9, 9),
  ('BE', '32', '0', 8, 9), ('GR', '30', '', 10, 10), ('IE', '353', '0', 7, 9), ('GB', '44', '0', 9, 10);

-- E.164 from what a guest typed (digits, spaces and a leading "+" only, spec AC 5). The same rules as
-- normalizePhone in packages/shared/src/phone.ts. Null when the input is not an acceptable number.
create function private.normalize_phone(p_raw text, p_country text) returns text
language plpgsql stable set search_path = '' as $$
declare
  v_raw text := btrim(coalesce(p_raw, ''));
  v_digits text;
  v_intl boolean;
  v_rule private.country_phone_rules;
  v_national text;
  v_n int;
begin
  if v_raw = '' or length(v_raw) > 40 or v_raw !~ '^\+?[0-9 ]+$' then return null; end if;
  v_digits := regexp_replace(v_raw, '[^0-9]', '', 'g');
  if v_digits = '' then return null; end if;

  v_intl := left(v_raw, 1) = '+';
  if not v_intl and left(v_digits, 2) = '00' then
    v_intl := true;
    v_digits := substr(v_digits, 3);
  end if;

  if v_intl then
    if left(v_digits, 1) = '0' then return null; end if;
    select r.* into v_rule from private.country_phone_rules r where left(v_digits, length(r.code)) = r.code
    order by r.country limit 1;
    if found then
      v_national := substr(v_digits, length(v_rule.code) + 1);
      if v_rule.trunk <> '' and left(v_national, length(v_rule.trunk)) = v_rule.trunk then
        v_national := substr(v_national, length(v_rule.trunk) + 1);
      end if;
      v_digits := v_rule.code || v_national;
    end if;
  else
    select r.* into v_rule from private.country_phone_rules r where r.country = upper(coalesce(p_country, ''));
    if not found then return null; end if;
    v_national := v_digits;
    if v_rule.trunk <> '' and left(v_national, length(v_rule.trunk)) = v_rule.trunk then
      v_national := substr(v_national, length(v_rule.trunk) + 1);
    end if;
    v_digits := v_rule.code || v_national;
  end if;

  if length(v_digits) < 8 or length(v_digits) > 15 then return null; end if;
  if v_rule.code is not null then
    v_n := length(v_digits) - length(v_rule.code);
    if v_n < v_rule.min_len or v_n > v_rule.max_len then return null; end if;
  end if;
  return '+' || v_digits;
end $$;
revoke all on function private.normalize_phone(text, text) from public, anon, authenticated;

-- ============================================================ reservation_settings
create table public.reservation_settings (
  tenant_id uuid primary key references public.tenants(id) on delete restrict,
  duration int not null default 120 check (duration between 30 and 300),
  min_lead int not null default 60 check (min_lead between 0 and 2880),
  horizon_days int not null default 14 check (horizon_days between 1 and 60),
  max_party int not null default 8 check (max_party between 1 and 50),
  auto_confirm_max int not null default 6 check (auto_confirm_max between 0 and 50),
  accepting boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger set_updated_at before update on public.reservation_settings
  for each row execute function private.set_updated_at();

-- ============================================================ reservations
create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  party int not null check (party between 1 and 99),
  name text not null check (name = btrim(name) and length(name) between 1 and 60 and name !~ '[[:cntrl:]]'),
  -- E.164, normalised by private.normalize_phone
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email text check (email = lower(btrim(email)) and length(email) <= 254
                    and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  notify_channel text not null default 'email' check (notify_channel in ('email', 'phone')),
  -- a note may have line breaks and tabs, no other control characters
  note text check (length(note) between 1 and 300 and translate(note, E'\n\r\t', '') !~ '[[:cntrl:]]'),
  status text not null check (status in ('requested', 'booked', 'seated', 'cancelled', 'declined', 'no_show')),
  table_id uuid,
  source text not null check (source in ('online', 'staff')),
  -- sha256 of the private token; the token itself is never stored
  manage_token_hash bytea not null check (octet_length(manage_token_hash) = 32),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, manage_token_hash),
  foreign key (tenant_id, table_id) references public.dining_tables (tenant_id, id) on delete restrict,
  -- duration 30 to 300 real minutes (spec AC 2)
  constraint reservations_duration_valid check (
    ends_at - starts_at between interval '30 minutes' and interval '300 minutes'),
  -- booked and seated hold a table; a request holds none (spec AC 1, AC 6)
  constraint reservations_table_required check (status not in ('booked', 'seated') or table_id is not null),
  constraint reservations_request_has_no_table check (status <> 'requested' or table_id is null),
  -- email is the default channel and then needs an address
  constraint reservations_email_channel_has_email check (notify_channel <> 'email' or email is not null),
  -- Backstop of the advisory lock (spec AC 3a): no two booked/seated rows on one table overlap in time.
  -- Violations are SQLSTATE 23P01.
  constraint reservations_no_overlap exclude using gist (
    tenant_id with =, table_id with =, tstzrange(starts_at, ends_at) with &&
  ) where (status in ('booked', 'seated'))
);
-- the abuse caps of private.res_create count recent online creates per tenant
create index reservations_tenant_online_created_idx on public.reservations (tenant_id, created_at) where source = 'online';
create index reservations_tenant_starts_idx on public.reservations (tenant_id, starts_at);
create index reservations_tenant_table_idx on public.reservations (tenant_id, table_id) where table_id is not null;
-- the abuse limit counts active bookings per phone and per email
create index reservations_tenant_phone_idx on public.reservations (tenant_id, phone) where status in ('requested', 'booked');
create index reservations_tenant_email_idx on public.reservations (tenant_id, email)
  where status in ('requested', 'booked') and email is not null;
create trigger set_updated_at before update on public.reservations
  for each row execute function private.set_updated_at();

-- ============================================================ reservation_events
create table public.reservation_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  reservation_id uuid not null,
  -- the user id of the staff member, or 'guest'
  actor text not null check (actor = 'guest'
    or actor ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  action text not null check (action in (
    'created', 'confirmed', 'declined', 'table_assigned', 'changed', 'arrived', 'no_show', 'cancelled')),
  -- never the guest's name, phone, email or note
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  at timestamptz not null default now(),
  foreign key (tenant_id, reservation_id) references public.reservations (tenant_id, id) on delete restrict
);
create index reservation_events_reservation_idx on public.reservation_events (tenant_id, reservation_id, at);

-- ============================================================ notifications (the outbox)
-- Written by the definer functions that commit the booking change; sent by `deliver` (server-only, service
-- role). The text is rendered in the app from `template` and `params` plus the reservation row: the SQL stores
-- no body and no copy of the guest's name or note. `params` holds only what the reservation row lacks (a
-- decline or cancel reason, the previous time, what changed).
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete restrict,
  reservation_id uuid not null,
  channel text not null check (channel in ('email', 'phone')),
  recipient text not null check (length(recipient) between 3 and 254),
  template text not null check (template in (
    'reservation_confirmed', 'reservation_requested', 'reservation_declined',
    'reservation_cancelled', 'reservation_changed')),
  params jsonb not null default '{}' check (jsonb_typeof(params) = 'object' and length(params::text) <= 1000),
  status text not null default 'queued' check (status in ('queued', 'sending', 'held', 'sent', 'failed')),
  attempts int not null default 0 check (attempts >= 0),
  last_error text check (length(last_error) <= 500),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, reservation_id) references public.reservations (tenant_id, id) on delete restrict,
  constraint notifications_sent_at_matches_status check ((status = 'sent') = (sent_at is not null))
);
create index notifications_tenant_status_idx on public.notifications (tenant_id, status, created_at);
create index notifications_reservation_idx on public.notifications (tenant_id, reservation_id);
create trigger set_updated_at before update on public.notifications
  for each row execute function private.set_updated_at();

-- Legal status moves. `sent` is final. A held or failed row may be claimed again (the phase 10 job, or a
-- provider that arrives later). Protects the "never sends twice" rule even from a buggy caller.
create function private.notifications_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status and not (
    (old.status = 'queued' and new.status in ('sending', 'held', 'failed'))
    or (old.status = 'sending' and new.status in ('sent', 'failed', 'held'))
    or (old.status in ('failed', 'held') and new.status in ('queued', 'sending'))
  ) then
    raise exception 'illegal notification status change % -> %', old.status, new.status using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.notifications_guard() from public, anon, authenticated;
create trigger notifications_guard before update on public.notifications
  for each row execute function private.notifications_guard();

-- ============================================================ grants and RLS
revoke all on public.reservation_settings, public.reservations, public.reservation_events, public.notifications
  from anon, authenticated;

grant select on public.reservation_settings, public.reservation_events, public.notifications to authenticated;
-- everything except manage_token_hash
grant select (id, tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, note, status,
              table_id, source, created_by, created_at, updated_at)
  on public.reservations to authenticated;

-- service_role (the `deliver` job): read the outbox and the reservation (never the token hash), update the four
-- delivery columns of notifications, nothing else. Supabase's default privileges give service_role everything on
-- a new table, so each table is revoked first.
revoke all on public.notifications, public.reservations, public.reservation_events, public.reservation_settings
  from service_role;
grant select on public.notifications to service_role;
grant update (status, attempts, last_error, sent_at) on public.notifications to service_role;
grant select (id, tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, note, status,
              table_id, source, created_by, created_at, updated_at)
  on public.reservations to service_role;

alter table public.reservation_settings enable row level security;
alter table public.reservations enable row level security;
alter table public.reservation_events enable row level security;
alter table public.notifications enable row level security;

-- Select only: owner, manager, host and waiter of the tenant, while its plan has `reservations` (spec AC 15).
-- There are deliberately no insert, update or delete policies: writes are definer functions.
create policy reservation_settings_select on public.reservation_settings for select to authenticated
using (private.has_role(tenant_id, array['owner','manager','host','waiter']::public.tenant_role[])
  and (select private.tenant_has_feature(tenant_id, 'reservations')));
create policy reservations_select on public.reservations for select to authenticated
using (private.has_role(tenant_id, array['owner','manager','host','waiter']::public.tenant_role[])
  and (select private.tenant_has_feature(tenant_id, 'reservations')));
create policy reservation_events_select on public.reservation_events for select to authenticated
using (private.has_role(tenant_id, array['owner','manager','host','waiter']::public.tenant_role[])
  and (select private.tenant_has_feature(tenant_id, 'reservations')));
create policy notifications_select on public.notifications for select to authenticated
using (private.has_role(tenant_id, array['owner','manager','host','waiter']::public.tenant_role[])
  and (select private.tenant_has_feature(tenant_id, 'reservations')));

-- ============================================================ admin functions: p_country
-- Same bodies as in 20270101000000_invites.sql plus the country. The grants are repeated at the end:
-- service_role only, and every function still takes the admin's user id first.
drop function public.admin_create_tenant(uuid, text, text, text, text, text);
drop function public.admin_update_tenant(uuid, uuid, text, text);

create function public.admin_create_tenant(
  p_admin_user_id uuid, p_name text, p_slug text, p_timezone text, p_currency text, p_plan_code text,
  p_country text default 'RO')
returns public.tenants
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(p_name);
  v_row public.tenants;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if v_name is null or length(v_name) not between 1 and 80 then perform private.admin_raise('invalid_input', 'name'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(p_slug) not between 3 and 40 then
    perform private.admin_raise('invalid_input', 'slug');
  end if;
  if not private.is_valid_timezone(p_timezone) then
    perform private.admin_raise('invalid_input', 'timezone');
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$'
     or not exists (select 1 from private.iso_currencies c where c.code = p_currency) then
    perform private.admin_raise('invalid_input', 'currency');
  end if;
  if p_plan_code is null or not exists (select 1 from public.plans p where p.code = p_plan_code) then
    perform private.admin_raise('invalid_input', 'plan_code');
  end if;
  if p_country is null or not exists (select 1 from private.country_phone_rules c where c.country = p_country) then
    perform private.admin_raise('invalid_input', 'country');
  end if;
  if private.is_reserved_slug(p_slug) then perform private.admin_raise('slug_reserved'); end if;
  if exists (select 1 from public.tenants t where t.slug = p_slug) then perform private.admin_raise('slug_taken'); end if;

  begin
    insert into public.tenants (slug, name, timezone, plan_code, is_demo, currency, currency_symbol, country)
    values (p_slug, v_name, p_timezone, p_plan_code, false, p_currency,
            case p_currency when 'RON' then 'lei' else p_currency end, p_country)
    returning * into v_row;
  exception when unique_violation then
    perform private.admin_raise('slug_taken');
  end;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_admin_user_id, 'create_tenant', v_row.id, jsonb_build_object(
    'slug', v_row.slug, 'name', v_row.name, 'timezone', v_row.timezone, 'currency', p_currency,
    'plan_code', p_plan_code, 'country', p_country));
  return v_row;
end $$;

-- p_country is optional here: null keeps the current country (an omitted argument never resets it to RO).
create function public.admin_update_tenant(
  p_admin_user_id uuid, p_tenant_id uuid, p_name text, p_timezone text, p_country text default null)
returns public.tenants
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(p_name);
  v_old public.tenants;
  v_row public.tenants;
begin
  if not private.is_platform_admin(p_admin_user_id) then perform private.admin_raise('forbidden'); end if;
  if p_tenant_id is null then perform private.admin_raise('invalid_input', 'tenant_id'); end if;
  if v_name is null or length(v_name) not between 1 and 80 then perform private.admin_raise('invalid_input', 'name'); end if;
  if not private.is_valid_timezone(p_timezone) then
    perform private.admin_raise('invalid_input', 'timezone');
  end if;
  if p_country is not null and not exists (select 1 from private.country_phone_rules c where c.country = p_country) then
    perform private.admin_raise('invalid_input', 'country');
  end if;

  select * into v_old from public.tenants where id = p_tenant_id for update;
  if not found then perform private.admin_raise('not_found'); end if;

  update public.tenants t set name = v_name, timezone = p_timezone, country = coalesce(p_country, t.country)
  where t.id = p_tenant_id returning * into v_row;

  insert into private.admin_audit (admin_user_id, action, tenant_id, details)
  values (p_admin_user_id, 'update_tenant', p_tenant_id, jsonb_build_object(
    'slug', v_row.slug, 'name_from', v_old.name, 'name_to', v_row.name,
    'timezone_from', v_old.timezone, 'timezone_to', v_row.timezone,
    'country_from', v_old.country, 'country_to', v_row.country));
  return v_row;
end $$;

revoke all on function public.admin_create_tenant(uuid, text, text, text, text, text, text),
  public.admin_update_tenant(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.admin_create_tenant(uuid, text, text, text, text, text, text),
  public.admin_update_tenant(uuid, uuid, text, text, text) to service_role;
