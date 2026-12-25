-- Spec 010 (accounts), task C1 of plan 010 (010a): the database side of "My account" and the demo protections.
--
--   * public.user_settings: one row per user (theme). A user reads and writes only their own row.
--   * public.update_my_display_name(tenant, name): the only way a member changes their own display name.
--   * public.verify_my_password(p) / private.verify_my_password(p): checks the caller's current password without
--     a second session, with an attempt limit (private.password_checks).
--   * private.demo_password_hashes: ONE bcrypt hash of the shared demo password per seeded demo user (plan N1).
--     private.seed_demo_tenant fills it; private.reset_demo_tenant restores passwords from it (no re-hashing).
--   * private.guard_demo_password + trigger on auth.users (plan N2): a demo-only account cannot change its
--     password, not even straight against Supabase Auth, except through the two reset paths.
--
-- ERROR CODES (raise exception '<message>' using errcode):
--
--   message               SQLSTATE  raised by                 meaning
--   forbidden             42501     update_my_display_name,   no session, or not a member of that tenant
--                                   verify_my_password
--   invalid_input         22023     update_my_display_name    name null, empty after trim, or over 40 characters
--   demo_account_locked   AC001     update_my_display_name    the caller belongs only to demo restaurants
--   demo_account_locked   42501     the auth.users trigger    password change refused for a demo-only account
--   too_many_attempts     PW001     verify_my_password        5 wrong passwords in 15 minutes; checked BEFORE the
--                                                             password is compared. A wrong password is never an error.
--
-- Hosted check (plan 010 risks, spec 013 L5): creating a trigger on auth.users and updating auth.users from this
-- migration must be verified on hosted Supabase before launch.

-- ============================================================ error helper
create function private.account_raise(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', p_code
    using errcode = case p_code
        when 'forbidden' then '42501'
        when 'invalid_input' then '22023'
        when 'demo_account_locked' then 'AC001'
        when 'too_many_attempts' then 'PW001'
        end,
      hint = case p_code
        when 'forbidden' then 'Not allowed'
        else replace(p_code, '_', ' ') end,
      detail = coalesce(p_detail, '');
end $$;
revoke all on function private.account_raise(text, text) from public, anon, authenticated;

-- "Demo-only account": the user has at least one membership and every membership is in an is_demo tenant.
create function private.is_demo_only_account(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tenant_members m where m.user_id = p_user_id)
     and not exists (
       select 1 from public.tenant_members m
       join public.tenants t on t.id = m.tenant_id
       where m.user_id = p_user_id and not t.is_demo);
$$;
revoke all on function private.is_demo_only_account(uuid) from public, anon, authenticated;

-- ============================================================ user_settings (AC 4)
-- Not tenant-owned: a user's setting follows them across restaurants. Phase 13 adds the display language here.
create table public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger set_updated_at before update on public.user_settings
  for each row execute function private.set_updated_at();
alter table public.user_settings enable row level security;
revoke all on public.user_settings from public, anon, authenticated;
grant select, insert, update on public.user_settings to authenticated;
create policy user_settings_select_own on public.user_settings for select to authenticated
  using (user_id = (select auth.uid()));
create policy user_settings_insert_own on public.user_settings for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy user_settings_update_own on public.user_settings for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- no delete policy and no delete grant: the row goes with the user (on delete cascade)

-- ============================================================ display name (AC 2, AC 7)
create function public.update_my_display_name(p_tenant_id uuid, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_name text := btrim(p_name);
begin
  if v_uid is null or p_tenant_id is null
     or not exists (select 1 from public.tenant_members m where m.tenant_id = p_tenant_id and m.user_id = v_uid) then
    perform private.account_raise('forbidden');
  end if;
  -- a demo-only account, or the demo tenant's row of any account: demo profiles are shared (spec 013 AC 5)
  if private.is_demo_only_account(v_uid)
     or exists (select 1 from public.tenants t where t.id = p_tenant_id and t.is_demo) then
    perform private.account_raise('demo_account_locked');
  end if;
  -- no control or bidirectional-override characters: the name is shown to colleagues on tickets and bills
  if v_name is null or length(v_name) not between 1 and 40
     or v_name ~ '[[:cntrl:]\u200e\u200f\u202a-\u202e\u2066-\u2069]' then
    perform private.account_raise('invalid_input', 'name');
  end if;
  update public.tenant_members set display_name = v_name
  where tenant_id = p_tenant_id and user_id = v_uid;
  return v_name;
end $$;
revoke all on function public.update_my_display_name(uuid, text) from public, anon;
grant execute on function public.update_my_display_name(uuid, text) to authenticated;

-- ============================================================ verify password (AC 3, plan N5)
create table private.password_checks (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now(),
  ok boolean not null
);
create index password_checks_user_idx on private.password_checks (user_id, at desc);
revoke all on private.password_checks from public, anon, authenticated;
alter table private.password_checks enable row level security;  -- no policies: nobody but the owner

create function private.verify_my_password(p text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_hash text;
  v_ok boolean;
begin
  if v_uid is null then
    perform private.account_raise('forbidden');
  end if;
  -- one check at a time per user, so parallel guesses cannot slip past the limit
  perform pg_advisory_xact_lock(hashtextextended('verify_my_password:' || v_uid::text, 0));
  delete from private.password_checks where user_id = v_uid and at < now() - interval '1 day';
  -- the limit comes first: a locked-out caller never learns whether the password was right
  if (select count(*) from private.password_checks
      where user_id = v_uid and not ok and at > now() - interval '15 minutes') >= 5 then
    perform private.account_raise('too_many_attempts');
  end if;

  select u.encrypted_password into v_hash from auth.users u where u.id = v_uid;
  -- no stored password (a passwordless account) or an absurd input: simply wrong. bcrypt reads 72 bytes.
  v_ok := coalesce(v_hash, '') <> '' and p is not null and length(p) between 1 and 1024
          and v_hash = extensions.crypt(p, v_hash);

  if v_ok then
    delete from private.password_checks where user_id = v_uid and not ok;
  end if;
  -- A wrong password returns false instead of raising: a raise would roll this insert back.
  insert into private.password_checks (user_id, ok) values (v_uid, v_ok);
  return v_ok;
end $$;
revoke all on function private.verify_my_password(text) from public, anon, authenticated;

create function public.verify_my_password(p text) returns boolean
language sql security definer set search_path = '' as $$
  select private.verify_my_password(p);
$$;
revoke all on function public.verify_my_password(text) from public, anon;
grant execute on function public.verify_my_password(text) to authenticated;

-- ============================================================ demo passwords (plan N1, N2)
create table private.demo_password_hashes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  hash text not null
);
revoke all on private.demo_password_hashes from public, anon, authenticated;
alter table private.demo_password_hashes enable row level security;  -- no policies: nobody but the owner

-- Cost 10 on purpose: it is Supabase Auth's default. Auth could re-hash a cheaper hash at sign-in with an
-- `update auth.users set encrypted_password`, which the trigger below would refuse for a demo account.
-- (Checked on the local stack in December 2026: it does not, but a version that does would break demo logins.)
-- Backfill for a database that already holds the demo users (seed_demo_tenant does the same for a new one).
with h as (select extensions.crypt('Password@123!', extensions.gen_salt('bf', 10)) as hash)
insert into private.demo_password_hashes (user_id, hash)
select u.id, h.hash
from auth.users u, h
where u.id in ('11111111-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002',
               '11111111-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000008')
  and exists (select 1 from public.tenant_members m where m.user_id = u.id)
on conflict (user_id) do nothing;

create function private.guard_demo_password() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.encrypted_password is not distinct from old.encrypted_password then
    return new;
  end if;
  if not private.is_demo_only_account(new.id) then
    return new;  -- real accounts change their password freely
  end if;
  -- path 1: the SQL reset (private.reset_demo_tenant), which sets the transaction-local flag
  if coalesce(current_setting('app.demo_reset', true), '') = 'on' then
    return new;
  end if;
  -- path 2: the Auth admin API reset, which sends the seeded hash as password_hash
  if exists (select 1 from private.demo_password_hashes h where h.user_id = new.id and h.hash = new.encrypted_password) then
    return new;
  end if;
  raise exception 'demo_account_locked' using errcode = '42501', hint = 'Demo accounts share one password';
end $$;
revoke all on function private.guard_demo_password() from public, anon, authenticated;

create trigger guard_demo_password before update of encrypted_password on auth.users
  for each row execute function private.guard_demo_password();


-- ============================================================ seed and reset (plan N1)
-- Copies of the functions from 20261228000000 with two changes: seed_demo_tenant hashes the demo password once
-- (cost 10) and stores it; reset_demo_tenant restores passwords from the stored hash with the flag set.
create or replace function private.seed_demo_tenant() returns void
language plpgsql security definer set search_path = '' as $$
declare
  -- ONE hash for every demo user (cost 10, see above), kept in private.demo_password_hashes for the reset
  v_hash text := extensions.crypt('Password@123!', extensions.gen_salt('bf', 10));
begin
  -- Never write demo data into a tenant that is not the demo.
  if exists (select 1 from public.tenants where slug = 'bistro' and not is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

  -- bistro is the demo tenant (is_demo), on the Full plan.
  insert into public.tenants (id, slug, name, timezone, is_demo, plan_code) values
    ('10000000-0000-0000-0000-000000000001', 'bistro', 'Bistro Central', 'Europe/Bucharest', true, 'full')
  on conflict (id) do update set name = excluded.name, timezone = excluded.timezone, og_image_url = null
  where public.tenants.slug = 'bistro' and public.tenants.is_demo;  -- the reset restores the profile
  if not exists (select 1 from public.tenants where id = '10000000-0000-0000-0000-000000000001' and slug = 'bistro' and is_demo) then
    perform private.plan_raise('not_demo_tenant');  -- the id is taken by another tenant
  end if;


  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'manager@bistro.demo', v_hash, now(),
     '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''),
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'waiter@bistro.demo', v_hash, now(),
     '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
  on conflict (id) do nothing;


  insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
    ('11111111-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'email', '11111111-0000-0000-0000-000000000001', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000001', 'email', 'manager@bistro.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now()),
    ('11111111-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000002', 'email', '11111111-0000-0000-0000-000000000002', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000002', 'email', 'waiter@bistro.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now())
  on conflict do nothing;


  insert into public.tenant_members (tenant_id, user_id, role, display_name) values
    ('10000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000001', 'manager', 'Andrei Popa'),
    ('10000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002', 'waiter', 'Ioana Marin')
  on conflict do nothing;


  insert into public.areas (id, tenant_id, name, sort_order, grid_width, grid_height) values
    ('a0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 'Salon', 1, 20, 13),
    ('a0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 'Terasă', 2, 12, 8)
  on conflict do nothing;


  -- Grid units: pos_x / pos_y is the top-left corner, width / height the size (spec 003 amendment 3).
  -- Rooms are drawn to fit the POS map viewport at 44 px per unit (at most 20x13 units); no overlaps.
  insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y) values
    ('d0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S1', 2, 'square', 2, 2, 2, 2),
    ('d0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S2', 2, 'square', 2, 2, 5, 2),
    ('d0000000-0000-0000-0001-000000000003', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S3', 4, 'square', 2, 2, 8, 2),
    ('d0000000-0000-0000-0001-000000000004', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S4', 4, 'square', 2, 2, 11, 2),
    ('d0000000-0000-0000-0001-000000000005', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S5', 6, 'rectangle', 3, 2, 2, 6),
    ('d0000000-0000-0000-0001-000000000006', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'S6', 8, 'rectangle', 4, 2, 6, 6),
    ('d0000000-0000-0000-0001-000000000007', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'T1', 2, 'square', 2, 2, 1, 1),
    ('d0000000-0000-0000-0001-000000000008', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'T2', 4, 'square', 2, 2, 4, 1),
    ('d0000000-0000-0000-0001-000000000009', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'T3', 4, 'square', 2, 2, 7, 1),
    ('d0000000-0000-0000-0001-000000000010', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'T4', 6, 'rectangle', 4, 2, 2, 4)
  on conflict do nothing;


  -- Prices in bani (RON minor units).
  insert into public.menu_categories (id, tenant_id, name, sort_order) values
    ('c0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 'Ciorbe și supe', 1),
    ('c0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 'Feluri principale', 2),
    ('c0000000-0000-0000-0001-000000000003', '10000000-0000-0000-0000-000000000001', 'Salate', 3),
    ('c0000000-0000-0000-0001-000000000004', '10000000-0000-0000-0000-000000000001', 'Desert', 4),
    ('c0000000-0000-0000-0001-000000000005', '10000000-0000-0000-0000-000000000001', 'Băuturi', 5)
  on conflict do nothing;


  insert into public.menu_items (id, tenant_id, category_id, name, description, price_minor, currency, available, sort_order) values
    ('e0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000001', 'Ciorbă de burtă', 'Ciorbă tradițională cu smântână și ardei iute', 2800, 'RON', true, 1),
    ('e0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000001', 'Ciorbă de perișoare', 'Cu legume și tarhon', 2200, 'RON', true, 2),
    ('e0000000-0000-0000-0001-000000000003', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000001', 'Supă cremă de ciuperci', 'Cu crutoane de usturoi', 2000, 'RON', true, 3),
    ('e0000000-0000-0000-0001-000000000004', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000001', 'Ciorbă de legume', 'Ciorbă de post, cu legume de sezon', 1800, 'RON', true, 4),
    ('e0000000-0000-0000-0001-000000000005', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000001', 'Supă de pui cu tăiței', 'Rețeta casei', 1900, 'RON', true, 5),
    ('e0000000-0000-0000-0001-000000000006', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Șnițel de pui', 'Cu piure de cartofi și salată de varză', 3800, 'RON', true, 1),
    ('e0000000-0000-0000-0001-000000000007', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Sarmale cu mămăligă', 'Trei sarmale în foi de varză, smântână', 3600, 'RON', true, 2),
    ('e0000000-0000-0000-0001-000000000008', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Mici cu muștar', 'Cinci mici la grătar, cartofi prăjiți', 3200, 'RON', true, 3),
    ('e0000000-0000-0000-0001-000000000009', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Cotlet de porc la grătar', 'Cu legume la grătar', 4200, 'RON', true, 4),
    ('e0000000-0000-0000-0001-000000000010', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Papanași cu smântână', 'Papanași prăjiți cu dulceață de vișine', 2800, 'RON', false, 5),
    ('e0000000-0000-0000-0001-000000000011', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Păstrăv la grătar', 'Cu cartofi natur și lămâie', 4600, 'RON', true, 6),
    ('e0000000-0000-0000-0001-000000000012', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000002', 'Paste carbonara', 'Cu guanciale și parmezan', 3400, 'RON', true, 7),
    ('e0000000-0000-0000-0001-000000000013', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000003', 'Salată de vinete', 'Cu ceapă și roșii', 1800, 'RON', true, 1),
    ('e0000000-0000-0000-0001-000000000014', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000003', 'Salată caprese', 'Roșii, mozzarella, busuioc', 2400, 'RON', true, 2),
    ('e0000000-0000-0000-0001-000000000015', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000003', 'Salată Caesar', 'Cu piept de pui și parmezan', 2800, 'RON', true, 3),
    ('e0000000-0000-0000-0001-000000000016', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000003', 'Salată de boeuf', 'Cu maioneză de casă', 2200, 'RON', true, 4),
    ('e0000000-0000-0000-0001-000000000017', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000004', 'Papanași', 'Cu smântână și dulceață de afine', 2600, 'RON', true, 1),
    ('e0000000-0000-0000-0001-000000000018', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000004', 'Clătite cu dulceață', 'Trei clătite cu dulceață de caise', 1800, 'RON', true, 2),
    ('e0000000-0000-0000-0001-000000000019', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000004', 'Tort de ciocolată', 'O felie de tort cu ganache', 2000, 'RON', true, 3),
    ('e0000000-0000-0000-0001-000000000020', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000004', 'Cheesecake', 'Cu sos de fructe de pădure', 2200, 'RON', false, 4),
    ('e0000000-0000-0000-0001-000000000021', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Apă plată 0.5L', null, 600, 'RON', true, 1),
    ('e0000000-0000-0000-0001-000000000022', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Apă minerală 0.5L', null, 600, 'RON', true, 2),
    ('e0000000-0000-0000-0001-000000000023', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Limonadă de casă', 'Cu mentă și lămâie', 1400, 'RON', true, 3),
    ('e0000000-0000-0000-0001-000000000024', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Cafea espresso', null, 900, 'RON', true, 4),
    ('e0000000-0000-0000-0001-000000000025', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Cappuccino', null, 1200, 'RON', true, 5),
    ('e0000000-0000-0000-0001-000000000026', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Bere Ursus 0.5L', 'Bere la sticlă', 1100, 'RON', true, 6),
    ('e0000000-0000-0000-0001-000000000027', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Vin roșu casa 150ml', 'Fetească neagră', 1500, 'RON', true, 7),
    ('e0000000-0000-0000-0001-000000000028', '10000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0001-000000000005', 'Suc natural de portocale', null, 1600, 'RON', true, 8)
  on conflict do nothing;


  -- ---------------------------------------------------------------- public page (spec 002)
  update public.tenants set
    description = 'Bucătărie românească modernă în inima orașului, cu ingrediente de la producători locali.',
    address = 'Strada Lipscani 12, București',
    phone = '+40 21 555 0101'
  where slug = 'bistro' and is_demo;


  -- weekday: 0 = Monday. closes_at <= opens_at means the period ends after midnight.
  insert into public.opening_hours (id, tenant_id, weekday, opens_at, closes_at) values
    ('f0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 0, '11:00', '23:00'),
    ('f0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 1, '11:00', '23:00'),
    ('f0000000-0000-0000-0001-000000000003', '10000000-0000-0000-0000-000000000001', 2, '11:00', '23:00'),
    ('f0000000-0000-0000-0001-000000000004', '10000000-0000-0000-0000-000000000001', 3, '11:00', '23:00'),
    ('f0000000-0000-0000-0001-000000000005', '10000000-0000-0000-0000-000000000001', 4, '12:00', '01:00'),
    ('f0000000-0000-0000-0001-000000000006', '10000000-0000-0000-0000-000000000001', 5, '12:00', '01:00'),
    ('f0000000-0000-0000-0001-000000000007', '10000000-0000-0000-0000-000000000001', 6, '12:00', '22:00')
  on conflict do nothing;


  -- Allergen and dietary labels (items not listed have none).
  update public.menu_items m set allergens = v.allergens::text[], dietary = v.dietary::text[]
  from (values
    ('e0000000-0000-0000-0001-000000000001', '{milk}', '{spicy}'),
    ('e0000000-0000-0000-0001-000000000002', '{gluten,eggs,celery}', '{}'),
    ('e0000000-0000-0000-0001-000000000003', '{gluten,milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000004', '{celery}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000005', '{gluten,eggs,celery}', '{}'),
    ('e0000000-0000-0000-0001-000000000006', '{gluten,eggs}', '{}'),
    ('e0000000-0000-0000-0001-000000000007', '{milk}', '{}'),
    ('e0000000-0000-0000-0001-000000000008', '{mustard}', '{spicy}'),
    ('e0000000-0000-0000-0001-000000000010', '{gluten,eggs,milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000011', '{fish}', '{}'),
    ('e0000000-0000-0000-0001-000000000012', '{gluten,eggs,milk}', '{}'),
    ('e0000000-0000-0000-0001-000000000013', '{}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000014', '{milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000015', '{gluten,eggs,fish,milk,mustard}', '{}'),
    ('e0000000-0000-0000-0001-000000000016', '{eggs,mustard,celery}', '{}'),
    ('e0000000-0000-0000-0001-000000000017', '{gluten,eggs,milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000018', '{gluten,eggs,milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000019', '{gluten,eggs,milk,soybeans}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000020', '{gluten,eggs,milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000021', '{}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000022', '{}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000023', '{}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000024', '{}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000025', '{milk}', '{vegetarian}'),
    ('e0000000-0000-0000-0001-000000000026', '{gluten}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000027', '{sulphites}', '{vegetarian,vegan}'),
    ('e0000000-0000-0000-0001-000000000028', '{}', '{vegetarian,vegan}')
  ) as v(id, allergens, dietary)
  where m.id = v.id::uuid and m.tenant_id = '10000000-0000-0000-0000-000000000001';


  -- ---------------------------------------------------------------- POS (spec 003)
  -- Drinks go to the bar display, everything else to the kitchen (the column default).
  update public.menu_categories set station = 'bar'
  where tenant_id = '10000000-0000-0000-0000-000000000001' and name = 'Băuturi';


  -- Kitchen tablets log in with a waiter account (spec AC 1). Same password as the other demo users.
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000006', 'authenticated', 'authenticated', 'kitchen@bistro.demo', v_hash, now(),
     '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
  on conflict (id) do nothing;


  insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
    ('11111111-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000006', 'email', '11111111-0000-0000-0000-000000000006', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000006', 'email', 'kitchen@bistro.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now())
  on conflict do nothing;


  insert into public.tenant_members (tenant_id, user_id, role, display_name) values
    ('10000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000006', 'waiter', 'Vlad Constantin')
  on conflict do nothing;


  -- Read-only demo users (role host) so /pos read-only behaviour is provable (spec 003 AC 2, AC 35).
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
    ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000008', 'authenticated', 'authenticated', 'host@bistro.demo', v_hash, now(),
     '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
  on conflict (id) do nothing;


  insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
    ('11111111-0000-0000-0000-000000000008', '11111111-0000-0000-0000-000000000008', 'email', '11111111-0000-0000-0000-000000000008', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000008', 'email', 'host@bistro.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now())
  on conflict do nothing;


  insert into public.tenant_members (tenant_id, user_id, role, display_name) values
    ('10000000-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000008', 'host', 'Daria Neagu')
  on conflict do nothing;


  -- Bar stools: 1x1 stools beside the bar element, one open order each like any table.
  insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y) values
    ('d0000000-0000-0000-0001-000000000021', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'B1', 1, 'stool', 1, 1, 15, 2),
    ('d0000000-0000-0000-0001-000000000022', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'B2', 1, 'stool', 1, 1, 15, 4),
    ('d0000000-0000-0000-0001-000000000023', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'B3', 1, 'stool', 1, 1, 15, 6),
    ('d0000000-0000-0000-0001-000000000024', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'B4', 1, 'stool', 1, 1, 15, 8),
    ('d0000000-0000-0000-0001-000000000025', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'B5', 1, 'stool', 1, 1, 15, 10)
  on conflict do nothing;


  -- Map elements: walls along the room edges, an entrance and the bar counter (drawn under the tables).
  insert into public.map_elements (id, tenant_id, area_id, kind, pos_x, pos_y, width, height, label) values
    ('e0000000-0000-0000-0001-000000000001', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'wall', 0, 0, 20, 1, null),
    ('e0000000-0000-0000-0001-000000000002', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'wall', 0, 1, 1, 12, null),
    ('e0000000-0000-0000-0001-000000000003', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'wall', 19, 1, 1, 12, null),
    ('e0000000-0000-0000-0001-000000000004', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'wall', 1, 12, 8, 1, null),
    ('e0000000-0000-0000-0001-000000000005', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'wall', 12, 12, 7, 1, null),
    ('e0000000-0000-0000-0001-000000000006', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'entrance', 9, 12, 3, 1, 'Entrance'),
    ('e0000000-0000-0000-0001-000000000007', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000001', 'bar', 16, 2, 2, 9, 'Bar'),
    ('e0000000-0000-0000-0001-000000000008', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'wall', 0, 0, 12, 1, null),
    ('e0000000-0000-0000-0001-000000000009', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'wall', 0, 7, 12, 1, null),
    ('e0000000-0000-0000-0001-000000000010', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000002', 'entrance', 11, 3, 1, 2, 'Entrance')
  on conflict do nothing;

  -- The hash the reset restores. A stored hash is kept (on conflict do nothing); the reset converges every user to it.
  insert into private.demo_password_hashes (user_id, hash)
  select u.id, v_hash from auth.users u
  where u.id in ('11111111-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002',
                 '11111111-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000008')
  on conflict (user_id) do nothing;
end $$;
revoke all on function private.seed_demo_tenant() from public, anon, authenticated;
grant execute on function private.seed_demo_tenant() to service_role;

create or replace function private.reset_demo_tenant(p_tenant_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_tenant_id is null or not exists (select 1 from public.tenants where id = p_tenant_id and is_demo) then
    perform private.plan_raise('not_demo_tenant');
  end if;

  delete from public.payment_lines where tenant_id = p_tenant_id;
  delete from public.payments where tenant_id = p_tenant_id;
  delete from public.order_lines where tenant_id = p_tenant_id;
  delete from public.orders where tenant_id = p_tenant_id;
  -- Every order is gone, so order numbers start again at 1 (pos_open_order recreates a missing row).
  update private.order_counters set last_number = 0 where tenant_id = p_tenant_id;
  delete from private.demo_plan_changes where tenant_id = p_tenant_id;

  if p_tenant_id = '10000000-0000-0000-0000-000000000001' then
    -- children before parents; areas last (dining_tables and map_elements cascade from it, but be explicit)
    delete from public.map_elements where tenant_id = p_tenant_id;
    delete from public.dining_tables where tenant_id = p_tenant_id;
    delete from public.areas where tenant_id = p_tenant_id;
    delete from public.menu_items where tenant_id = p_tenant_id;
    delete from public.menu_categories where tenant_id = p_tenant_id;
    delete from public.opening_hours where tenant_id = p_tenant_id;
  end if;

  update public.tenants
  set plan_code = 'full', currency = 'RON', currency_symbol = 'lei', symbol_position = 'suffix',
      symbol_space = true, decimal_separator = ',', thousands_separator = '.'
  where id = p_tenant_id;
  if p_tenant_id = '10000000-0000-0000-0000-000000000001' then
    perform private.seed_demo_tenant();  -- re-inserts the rows deleted above and the profile (name, public fields)
  end if;
  update public.menu_items set currency = 'RON' where tenant_id = p_tenant_id and currency <> 'RON';
  if p_tenant_id <> '10000000-0000-0000-0000-000000000001' then
    -- the demo restaurant keeps its seeded availability (two items are unavailable on purpose)
    update public.menu_items set available = true where tenant_id = p_tenant_id and not available;
  end if;

  -- Members' display names: back to the names in supabase/seed.sql (keyed by the fixed demo user ids).
  -- Same guard as the passwords: a user who also belongs to a real tenant is left alone.
  update public.tenant_members m
  set display_name = d.display_name
  from (values
    ('11111111-0000-0000-0000-000000000001'::uuid, 'Andrei Popa'),
    ('11111111-0000-0000-0000-000000000002'::uuid, 'Ioana Marin'),
    ('11111111-0000-0000-0000-000000000003'::uuid, 'Elena Dumitrescu'),
    ('11111111-0000-0000-0000-000000000004'::uuid, 'Mihai Stan'),
    ('11111111-0000-0000-0000-000000000005'::uuid, 'Corina Radu'),
    ('11111111-0000-0000-0000-000000000006'::uuid, 'Vlad Constantin'),
    ('11111111-0000-0000-0000-000000000007'::uuid, 'Radu Ionescu'),
    ('11111111-0000-0000-0000-000000000008'::uuid, 'Daria Neagu'),
    ('11111111-0000-0000-0000-000000000009'::uuid, 'Sorin Matei')
  ) as d(user_id, display_name)
  where m.tenant_id = p_tenant_id and m.user_id = d.user_id and m.display_name <> d.display_name
    and not exists (
      select 1 from public.tenant_members m2
      join public.tenants t2 on t2.id = m2.tenant_id
      where m2.user_id = m.user_id and not t2.is_demo);

  -- Demo accounts' passwords: the demo seed password (see supabase/seed.sql), for the fixed seeded demo
  -- accounts only. Never add a real person to a demo tenant; the real-tenant guard below is a second safeguard.
  -- The stored hash (private.demo_password_hashes) is copied, never re-hashed. The transaction-local flag lets
  -- private.guard_demo_password allow this one update; it is switched off again right after.
  perform set_config('app.demo_reset', 'on', true);
  update auth.users u
  set encrypted_password = h.hash
  from private.demo_password_hashes h
  where h.user_id = u.id and u.encrypted_password is distinct from h.hash
    and u.id in (select m.user_id from public.tenant_members m where m.tenant_id = p_tenant_id)
    -- only the fixed seeded demo accounts (supabase/seed.sql): never a member added later
    -- (seeding a new demo user: its id must match this pattern, or its password is not restored)
    and u.id::text ~ '^11111111-0000-0000-0000-0000000000[0-9a-f]{2}$'
    -- never touch a user who also belongs to a real tenant (their password is not a demo password)
    and not exists (
      select 1 from public.tenant_members m2
      join public.tenants t2 on t2.id = m2.tenant_id
      where m2.user_id = u.id and not t2.is_demo);
  perform set_config('app.demo_reset', 'off', true);

  -- The sample floor (spec AC 6): last, because it needs the restored counter, plan and menu.
  perform private.seed_demo_orders(p_tenant_id);
end $$;
revoke all on function private.reset_demo_tenant(uuid) from public, anon, authenticated;
grant execute on function private.reset_demo_tenant(uuid) to service_role;
