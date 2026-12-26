-- Test fixtures: loaded by local `pnpm db:reset` and CI only (supabase/config.jsonc, seed.sql_paths), never in a
-- real deployment, so a real sitemap and admin list never show test tenants (spec 013 AC 23).
-- Runs after supabase/seed.sql (the demo tenant, bistro). Contents:
--   * barul-vechi: a normal (non-demo) restaurant with seeded passwords and its own sample orders;
--   * bistro's "E2E" area: tables that the Playwright POS project owns;
--   * e2e-menu and e2e-service: tenants on a fixed plan, so plan tests never depend on the demo tenant.
-- NEVER load this into a real deployment (not with `supabase db push --include-seed` either): it creates normal
-- tenants whose manager passwords are in the repository.
-- All data is fictional. Every password is 'Password@123!'. Same fixed ids as before the split.

-- Spec 006 amendment 1: the activity log's triggers do not write while this flag is on (honoured only for a trusted role,
-- never anon or authenticated). barul-vechi's log is written by private.seed_activity_log at the end of this file.
select set_config('app.seeding', 'on', false);

insert into public.tenants (id, slug, name, timezone, is_demo, plan_code) values
  ('10000000-0000-0000-0000-000000000002', 'barul-vechi', 'Barul Vechi', 'Europe/Bucharest', false, 'full')
on conflict do nothing;


insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
  ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'manager@barul-vechi.demo', crypt('Password@123!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'waiter@barul-vechi.demo', crypt('Password@123!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000005', 'authenticated', 'authenticated', 'staff@barul-vechi.demo', crypt('Password@123!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
on conflict do nothing;


insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
  ('11111111-0000-0000-0000-000000000003', '11111111-0000-0000-0000-000000000003', 'email', '11111111-0000-0000-0000-000000000003', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000003', 'email', 'manager@barul-vechi.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now()),
  ('11111111-0000-0000-0000-000000000004', '11111111-0000-0000-0000-000000000004', 'email', '11111111-0000-0000-0000-000000000004', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000004', 'email', 'waiter@barul-vechi.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now()),
  ('11111111-0000-0000-0000-000000000005', '11111111-0000-0000-0000-000000000005', 'email', '11111111-0000-0000-0000-000000000005', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000005', 'email', 'staff@barul-vechi.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now())
on conflict do nothing;


insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000003', 'manager', 'Elena Dumitrescu'),
  ('10000000-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000004', 'waiter', 'Mihai Stan'),
  ('10000000-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000005', 'host', 'Corina Radu')
on conflict do nothing;


insert into public.areas (id, tenant_id, name, sort_order, grid_width, grid_height) values
  ('a0000000-0000-0000-0002-000000000001', '10000000-0000-0000-0000-000000000002', 'Sala mare', 1, 20, 13),
  ('a0000000-0000-0000-0002-000000000002', '10000000-0000-0000-0000-000000000002', 'Grădina', 2, 16, 8)
on conflict do nothing;


-- Grid units: pos_x / pos_y is the top-left corner, width / height the size (spec 003 amendment 3).
-- Rooms are drawn to fit the POS map viewport at 44 px per unit (at most 20x13 units); no overlaps.
insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y) values
  ('d0000000-0000-0000-0002-000000000001', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', '1', 2, 'square', 2, 2, 2, 2),
  ('d0000000-0000-0000-0002-000000000002', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', '2', 2, 'square', 2, 2, 5, 2),
  ('d0000000-0000-0000-0002-000000000003', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', '3', 4, 'square', 2, 2, 8, 2),
  ('d0000000-0000-0000-0002-000000000004', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', '4', 4, 'square', 2, 2, 11, 2),
  ('d0000000-0000-0000-0002-000000000005', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', '5', 4, 'rectangle', 3, 2, 14, 2),
  ('d0000000-0000-0000-0002-000000000006', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', '6', 6, 'rectangle', 4, 2, 3, 5),
  ('d0000000-0000-0000-0002-000000000007', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', '7', 8, 'rectangle', 5, 2, 9, 5),
  ('d0000000-0000-0000-0002-000000000008', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000002', 'G1', 2, 'square', 2, 2, 1, 1),
  ('d0000000-0000-0000-0002-000000000009', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000002', 'G2', 4, 'square', 2, 2, 4, 1),
  ('d0000000-0000-0000-0002-000000000010', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000002', 'G3', 4, 'square', 2, 2, 7, 1),
  ('d0000000-0000-0000-0002-000000000011', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000002', 'G4', 6, 'rectangle', 4, 2, 10, 1),
  ('d0000000-0000-0000-0002-000000000012', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000002', 'G5', 10, 'rectangle', 6, 2, 2, 4)
on conflict do nothing;


-- Prices in bani (RON minor units).
insert into public.menu_categories (id, tenant_id, name, sort_order) values
  ('c0000000-0000-0000-0002-000000000001', '10000000-0000-0000-0000-000000000002', 'Gustări', 1),
  ('c0000000-0000-0000-0002-000000000002', '10000000-0000-0000-0000-000000000002', 'Ciorbe', 2),
  ('c0000000-0000-0000-0002-000000000003', '10000000-0000-0000-0000-000000000002', 'Specialități', 3),
  ('c0000000-0000-0000-0002-000000000004', '10000000-0000-0000-0000-000000000002', 'Desert', 4),
  ('c0000000-0000-0000-0002-000000000005', '10000000-0000-0000-0000-000000000002', 'Băuturi', 5)
on conflict do nothing;


insert into public.menu_items (id, tenant_id, category_id, name, description, price_minor, currency, available, sort_order) values
  ('e0000000-0000-0000-0002-000000000001', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000001', 'Platou de brânzeturi', 'Brânză de burduf, telemea, caș, nuci', 3800, 'RON', true, 1),
  ('e0000000-0000-0000-0002-000000000002', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000001', 'Zacuscă cu pâine prăjită', 'Zacuscă de casă', 1600, 'RON', true, 2),
  ('e0000000-0000-0000-0002-000000000003', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000001', 'Salată de icre', 'Cu ceapă și pâine', 1800, 'RON', true, 3),
  ('e0000000-0000-0000-0002-000000000004', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000001', 'Tobă și jumări', 'Platou tradițional', 2800, 'RON', true, 4),
  ('e0000000-0000-0000-0002-000000000005', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000001', 'Ardei copți cu usturoi', null, 1500, 'RON', true, 5),
  ('e0000000-0000-0000-0002-000000000006', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000002', 'Ciorbă de fasole în pâine', 'Cu afumătură', 2400, 'RON', true, 1),
  ('e0000000-0000-0000-0002-000000000007', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000002', 'Ciorbă țărănească de vacă', 'Cu smântână și tarhon', 2500, 'RON', true, 2),
  ('e0000000-0000-0000-0002-000000000008', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000002', 'Ciorbă de văcuță', 'Acrită cu borș', 2600, 'RON', true, 3),
  ('e0000000-0000-0000-0002-000000000009', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000002', 'Supă de găluște', 'Cu găluște de gris', 1900, 'RON', true, 4),
  ('e0000000-0000-0000-0002-000000000010', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000003', 'Tochitură moldovenească', 'Cu mămăligă, ou și brânză', 4200, 'RON', true, 1),
  ('e0000000-0000-0000-0002-000000000011', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000003', 'Ciolan de porc la cuptor', 'Cu varză călită', 4800, 'RON', true, 2),
  ('e0000000-0000-0000-0002-000000000012', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000003', 'Cartofi țărănești cu ou', 'Cartofi cu ceapă și ou ochi', 2400, 'RON', true, 3),
  ('e0000000-0000-0000-0002-000000000013', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000003', 'Fasole cu ciolan', 'Fasole bătută cu ciolan afumat', 3400, 'RON', true, 4),
  ('e0000000-0000-0000-0002-000000000014', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000003', 'Pastramă de berbecuț', 'Cu mămăligă', 4400, 'RON', true, 5),
  ('e0000000-0000-0000-0002-000000000015', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000003', 'Mămăligă cu brânză și smântână', null, 2200, 'RON', true, 6),
  ('e0000000-0000-0000-0002-000000000016', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000004', 'Papanași cu dulceață', 'Cu smântână, dulceață de vișine', 2600, 'RON', true, 1),
  ('e0000000-0000-0000-0002-000000000017', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000004', 'Plăcintă cu brânză dulce', 'Porție caldă', 1800, 'RON', true, 2),
  ('e0000000-0000-0000-0002-000000000018', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000004', 'Gogoși cu magiun', 'Trei bucăți', 1500, 'RON', false, 3),
  ('e0000000-0000-0000-0002-000000000019', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000004', 'Savarină', 'Cu frișcă', 1900, 'RON', true, 4),
  ('e0000000-0000-0000-0002-000000000020', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000005', 'Țuică de prună 50ml', 'Distilat de casă', 1200, 'RON', true, 1),
  ('e0000000-0000-0000-0002-000000000021', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000005', 'Pălincă 50ml', null, 1400, 'RON', true, 2),
  ('e0000000-0000-0000-0002-000000000022', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000005', 'Vin alb Tămâioasă 150ml', null, 1500, 'RON', true, 3),
  ('e0000000-0000-0000-0002-000000000023', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000005', 'Bere artizanală 0.5L', null, 1500, 'RON', true, 4),
  ('e0000000-0000-0000-0002-000000000024', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000005', 'Compot de casă 0.4L', null, 900, 'RON', true, 5),
  ('e0000000-0000-0000-0002-000000000025', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000005', 'Cafea la ibric', null, 1000, 'RON', true, 6),
  ('e0000000-0000-0000-0002-000000000026', '10000000-0000-0000-0000-000000000002', 'c0000000-0000-0000-0002-000000000005', 'Apă plată 0.5L', null, 600, 'RON', true, 7)
on conflict do nothing;

update public.tenants set
  description = 'Cârciumă tradițională cu specialități moldovenești, țuică de casă și grădină de vară.',
  address = 'Strada Cuza Vodă 5, Iași',
  phone = '+40 232 555 0102'
where slug = 'barul-vechi';


-- weekday: 0 = Monday. closes_at <= opens_at means the period ends after midnight.
insert into public.opening_hours (id, tenant_id, weekday, opens_at, closes_at) values
  ('f0000000-0000-0000-0002-000000000001', '10000000-0000-0000-0000-000000000002', 1, '12:00', '16:00'),
  ('f0000000-0000-0000-0002-000000000002', '10000000-0000-0000-0000-000000000002', 1, '18:00', '23:00'),
  ('f0000000-0000-0000-0002-000000000003', '10000000-0000-0000-0000-000000000002', 2, '12:00', '16:00'),
  ('f0000000-0000-0000-0002-000000000004', '10000000-0000-0000-0000-000000000002', 2, '18:00', '23:00'),
  ('f0000000-0000-0000-0002-000000000005', '10000000-0000-0000-0000-000000000002', 3, '12:00', '16:00'),
  ('f0000000-0000-0000-0002-000000000006', '10000000-0000-0000-0000-000000000002', 3, '18:00', '23:00'),
  ('f0000000-0000-0000-0002-000000000007', '10000000-0000-0000-0000-000000000002', 4, '12:00', '16:00'),
  ('f0000000-0000-0000-0002-000000000008', '10000000-0000-0000-0000-000000000002', 4, '18:00', '23:00'),
  ('f0000000-0000-0000-0002-000000000009', '10000000-0000-0000-0000-000000000002', 5, '12:00', '23:00'),
  ('f0000000-0000-0000-0002-000000000010', '10000000-0000-0000-0000-000000000002', 6, '12:00', '22:00')
on conflict do nothing;


-- Allergen and dietary labels (items not listed have none).
update public.menu_items m set allergens = v.allergens::text[], dietary = v.dietary::text[]
from (values
  ('e0000000-0000-0000-0002-000000000001', '{milk,nuts}', '{vegetarian}'),
  ('e0000000-0000-0000-0002-000000000002', '{gluten,celery}', '{vegetarian,vegan}'),
  ('e0000000-0000-0000-0002-000000000003', '{fish,gluten}', '{}'),
  ('e0000000-0000-0000-0002-000000000004', '{}', '{}'),
  ('e0000000-0000-0000-0002-000000000005', '{}', '{vegetarian,vegan}'),
  ('e0000000-0000-0000-0002-000000000006', '{gluten,celery}', '{}'),
  ('e0000000-0000-0000-0002-000000000007', '{milk,celery}', '{}'),
  ('e0000000-0000-0000-0002-000000000008', '{milk,celery}', '{}'),
  ('e0000000-0000-0000-0002-000000000009', '{gluten,eggs,celery}', '{vegetarian}'),
  ('e0000000-0000-0000-0002-000000000010', '{eggs,milk}', '{spicy}'),
  ('e0000000-0000-0000-0002-000000000012', '{eggs}', '{vegetarian}'),
  ('e0000000-0000-0000-0002-000000000015', '{milk}', '{vegetarian}'),
  ('e0000000-0000-0000-0002-000000000016', '{gluten,eggs,milk}', '{vegetarian}'),
  ('e0000000-0000-0000-0002-000000000017', '{gluten,eggs,milk}', '{vegetarian}'),
  ('e0000000-0000-0000-0002-000000000018', '{gluten,eggs,milk}', '{vegetarian}'),
  ('e0000000-0000-0000-0002-000000000019', '{gluten,eggs,milk,nuts}', '{vegetarian}'),
  ('e0000000-0000-0000-0002-000000000022', '{sulphites}', '{vegetarian,vegan}'),
  ('e0000000-0000-0000-0002-000000000023', '{gluten}', '{vegetarian,vegan}'),
  ('e0000000-0000-0000-0002-000000000024', '{}', '{vegetarian,vegan}'),
  ('e0000000-0000-0000-0002-000000000025', '{}', '{vegetarian,vegan}'),
  ('e0000000-0000-0000-0002-000000000026', '{}', '{vegetarian,vegan}')
) as v(id, allergens, dietary)
where m.id = v.id::uuid;

-- Drinks go to the bar display (barul-vechi).
update public.menu_categories set station = 'bar'
where tenant_id = '10000000-0000-0000-0000-000000000002' and name = 'Băuturi';


-- Kitchen tablets log in with a kitchen account (spec 006 AC 29; it was a waiter before part 006k). Same password as the other demo users.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
  ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000007', 'authenticated', 'authenticated', 'kitchen@barul-vechi.demo', crypt('Password@123!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
on conflict do nothing;


insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
  ('11111111-0000-0000-0000-000000000007', '11111111-0000-0000-0000-000000000007', 'email', '11111111-0000-0000-0000-000000000007', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000007', 'email', 'kitchen@barul-vechi.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now())
on conflict do nothing;


insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000007', 'kitchen', 'Radu Ionescu')
on conflict do nothing;


-- Read-only demo users (role host) so /pos read-only behaviour is provable (spec 003 AC 2, AC 35).
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
  ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000009', 'authenticated', 'authenticated', 'host@barul-vechi.demo', crypt('Password@123!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
on conflict do nothing;


insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
  ('11111111-0000-0000-0000-000000000009', '11111111-0000-0000-0000-000000000009', 'email', '11111111-0000-0000-0000-000000000009', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000009', 'email', 'host@barul-vechi.demo', 'email_verified', true, 'phone_verified', false), now(), now(), now())
on conflict do nothing;


insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000009', 'host', 'Sorin Matei')
on conflict do nothing;


-- "E2E" area: four tables per tenant that the seed never gives an order. The POS Playwright
-- project owns them and cleans their orders before each run (spec AC 34).
insert into public.areas (id, tenant_id, name, sort_order, grid_width, grid_height) values
  ('a0000000-0000-0000-0001-000000000003', '10000000-0000-0000-0000-000000000001', 'E2E', 99, 10, 4),
  ('a0000000-0000-0000-0002-000000000003', '10000000-0000-0000-0000-000000000002', 'E2E', 99, 10, 4)
on conflict do nothing;


insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y) values
  ('d0000000-0000-0000-0001-000000000011', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000003', 'E2E-1', 4, 'square', 2, 2, 0, 0),
  ('d0000000-0000-0000-0001-000000000012', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000003', 'E2E-2', 4, 'square', 2, 2, 2, 0),
  ('d0000000-0000-0000-0001-000000000013', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000003', 'E2E-3', 4, 'square', 2, 2, 4, 0),
  ('d0000000-0000-0000-0001-000000000014', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000003', 'E2E-4', 4, 'square', 2, 2, 6, 0),
  ('d0000000-0000-0000-0001-000000000015', '10000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0001-000000000003', 'E2E-S1', 1, 'stool', 1, 1, 8, 0),
  ('d0000000-0000-0000-0002-000000000013', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000003', 'E2E-1', 4, 'square', 2, 2, 0, 0),
  ('d0000000-0000-0000-0002-000000000014', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000003', 'E2E-2', 4, 'square', 2, 2, 2, 0),
  ('d0000000-0000-0000-0002-000000000015', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000003', 'E2E-3', 4, 'square', 2, 2, 4, 0),
  ('d0000000-0000-0000-0002-000000000016', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000003', 'E2E-4', 4, 'square', 2, 2, 6, 0),
  ('d0000000-0000-0000-0002-000000000017', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000003', 'E2E-S1', 1, 'stool', 1, 1, 8, 0)
on conflict do nothing;


-- Bar stools: 1x1 stools beside the bar element, one open order each like any table.
insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y) values
  ('d0000000-0000-0000-0002-000000000021', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'B1', 1, 'stool', 1, 1, 5, 9),
  ('d0000000-0000-0000-0002-000000000022', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'B2', 1, 'stool', 1, 1, 6, 9),
  ('d0000000-0000-0000-0002-000000000023', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'B3', 1, 'stool', 1, 1, 7, 9),
  ('d0000000-0000-0000-0002-000000000024', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'B4', 1, 'stool', 1, 1, 8, 9),
  ('d0000000-0000-0000-0002-000000000025', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'B5', 1, 'stool', 1, 1, 9, 9)
on conflict do nothing;


-- Map elements: walls along the room edges, an entrance and the bar counter (drawn under the tables).
insert into public.map_elements (id, tenant_id, area_id, kind, pos_x, pos_y, width, height, label) values
  ('e0000000-0000-0000-0002-000000000001', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'wall', 0, 0, 20, 1, null),
  ('e0000000-0000-0000-0002-000000000002', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'wall', 0, 12, 20, 1, null),
  ('e0000000-0000-0000-0002-000000000003', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'wall', 19, 1, 1, 11, null),
  ('e0000000-0000-0000-0002-000000000004', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'wall', 0, 1, 1, 5, null),
  ('e0000000-0000-0000-0002-000000000005', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'wall', 0, 8, 1, 4, null),
  ('e0000000-0000-0000-0002-000000000006', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'entrance', 0, 6, 1, 2, 'Entrance'),
  ('e0000000-0000-0000-0002-000000000007', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000001', 'bar', 4, 10, 8, 2, 'Bar'),
  ('e0000000-0000-0000-0002-000000000008', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000002', 'wall', 0, 7, 16, 1, null),
  ('e0000000-0000-0000-0002-000000000009', '10000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0002-000000000002', 'entrance', 15, 3, 1, 2, 'Entrance')
on conflict do nothing;


-- Barul Vechi orders (times are relative to the seed run): Seated (just sent), Attention (a ready line, one
-- ticket late) and Bill (requested, split in three, one part paid). Bistro's sample orders come from
-- private.seed_demo_orders (supabase/seed.sql).
insert into public.orders (id, tenant_id, table_id, status, guest_count, bill_requested_at, opened_by, opened_at) values
  ('b0000000-0000-0000-0002-000000000001', '10000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0002-000000000002', 'open', 2, null, '11111111-0000-0000-0000-000000000004', now() - interval '10 minutes'),
  ('b0000000-0000-0000-0002-000000000002', '10000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0002-000000000005', 'open', 4, null, '11111111-0000-0000-0000-000000000004', now() - interval '45 minutes'),
  ('b0000000-0000-0000-0002-000000000003', '10000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0002-000000000009', 'open', 3, now() - interval '6 minutes', '11111111-0000-0000-0000-000000000004', now() - interval '80 minutes')
on conflict do nothing;


-- Lines take name, price, currency and station from the menu, like pos_add_line does.
-- Minutes columns are "minutes ago". A void is by the tenant's manager.
insert into public.order_lines (id, tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station,
  quantity, note, status, send_batch, client_key, sent_at, ready_at, served_at, voided_by, void_reason, voided_at)
select v.id::uuid, i.tenant_id, v.order_id::uuid, i.id, i.name, i.price_minor, i.currency, c.station,
  v.qty, v.note, v.status, v.batch, gen_random_uuid(),
  now() - make_interval(mins => v.sent_min), now() - make_interval(mins => v.ready_min), now() - make_interval(mins => v.served_min),
  case when v.status = 'voided' then
    case i.tenant_id when '10000000-0000-0000-0000-000000000001' then '11111111-0000-0000-0000-000000000001'::uuid
      else '11111111-0000-0000-0000-000000000003'::uuid end end,
  v.void_reason,
  case when v.status = 'voided' then now() - interval '20 minutes' end
from (values
  ('b1000000-0000-0000-0002-000000000001', 'b0000000-0000-0000-0002-000000000001', 'e0000000-0000-0000-0002-000000000006', 2, null, 'sent', 1, 8, null, null, null),
  ('b1000000-0000-0000-0002-000000000002', 'b0000000-0000-0000-0002-000000000001', 'e0000000-0000-0000-0002-000000000020', 2, null, 'sent', 1, 8, null, null, null),
  ('b1000000-0000-0000-0002-000000000003', 'b0000000-0000-0000-0002-000000000001', 'e0000000-0000-0000-0002-000000000026', 1, null, 'draft', null, null, null, null, null),
  ('b1000000-0000-0000-0002-000000000004', 'b0000000-0000-0000-0002-000000000002', 'e0000000-0000-0000-0002-000000000010', 2, null, 'ready', 1, 22, 2, null, null),
  ('b1000000-0000-0000-0002-000000000005', 'b0000000-0000-0000-0002-000000000002', 'e0000000-0000-0000-0002-000000000011', 1, 'bine făcut', 'preparing', 1, 22, null, null, null),
  ('b1000000-0000-0000-0002-000000000006', 'b0000000-0000-0000-0002-000000000002', 'e0000000-0000-0000-0002-000000000023', 4, null, 'ready', 1, 22, 15, null, null),
  ('b1000000-0000-0000-0002-000000000007', 'b0000000-0000-0000-0002-000000000002', 'e0000000-0000-0000-0002-000000000002', 1, null, 'served', 1, 22, 18, 17, null),
  ('b1000000-0000-0000-0002-000000000008', 'b0000000-0000-0000-0002-000000000002', 'e0000000-0000-0000-0002-000000000014', 1, null, 'voided', 1, 22, null, null, 'Epuizat'),
  ('b1000000-0000-0000-0002-000000000009', 'b0000000-0000-0000-0002-000000000003', 'e0000000-0000-0000-0002-000000000013', 2, null, 'served', 1, 60, 48, 44, null),
  ('b1000000-0000-0000-0002-000000000010', 'b0000000-0000-0000-0002-000000000003', 'e0000000-0000-0000-0002-000000000022', 3, null, 'served', 1, 60, 55, 50, null),
  ('b1000000-0000-0000-0002-000000000011', 'b0000000-0000-0000-0002-000000000003', 'e0000000-0000-0000-0002-000000000019', 1, null, 'served', 2, 15, 10, 8, null)
) as v(id, order_id, item_id, qty, note, status, batch, sent_min, ready_min, served_min, void_reason)
join public.menu_items i on i.id = v.item_id::uuid
join public.menu_categories c on c.tenant_id = i.tenant_id and c.id = i.category_id
on conflict do nothing;


-- Barul Vechi G2 total 13200 is split in 3 (4400 each): part 1 is paid by card, the other two are open.
insert into public.payments (id, tenant_id, order_id, amount_minor, tip_minor, kind, split_seq, split_part, method, client_key, created_by, created_at) values
  ('b2000000-0000-0000-0002-000000000001', '10000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0002-000000000003', 4400, 0, 'equal_part', 1, 1, 'card', gen_random_uuid(), '11111111-0000-0000-0000-000000000004', now() - interval '4 minutes')
on conflict do nothing;


update public.orders set split_parts = 3, split_base_minor = 13200, split_seq = 1
where id = 'b0000000-0000-0000-0002-000000000003' and split_parts is null;


-- ------------------------------------------------- plan test tenants (spec 013)
-- e2e-menu (plan Menu) and e2e-service (plan Service) have fixed plans, so e2e tests of plan guards
-- never depend on the demo tenant's plan. Each has one waiter and one manager (Password@123!), one area, two tables,
-- one category and one item, so /pos can be requested. N = 91 (e2e-menu), 92 (e2e-service); the managers are users 93 (e2e-menu) and 94 (e2e-service).
insert into public.tenants (id, slug, name, timezone, is_demo, plan_code) values
  ('10000000-0000-0000-0000-000000000091', 'e2e-menu', 'E2E Menu Plan', 'Europe/Bucharest', false, 'menu'),
  ('10000000-0000-0000-0000-000000000092', 'e2e-service', 'E2E Service Plan', 'Europe/Bucharest', false, 'service')
on conflict do nothing;


insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
  ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000091', 'authenticated', 'authenticated', 'waiter@e2e-menu.test', crypt('Password@123!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000092', 'authenticated', 'authenticated', 'waiter@e2e-service.test', crypt('Password@123!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000093', 'authenticated', 'authenticated', 'manager@e2e-menu.test', crypt('Password@123!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000094', 'authenticated', 'authenticated', 'manager@e2e-service.test', crypt('Password@123!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
on conflict do nothing;


insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
  ('11111111-0000-0000-0000-000000000091', '11111111-0000-0000-0000-000000000091', 'email', '11111111-0000-0000-0000-000000000091', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000091', 'email', 'waiter@e2e-menu.test', 'email_verified', true, 'phone_verified', false), now(), now(), now()),
  ('11111111-0000-0000-0000-000000000092', '11111111-0000-0000-0000-000000000092', 'email', '11111111-0000-0000-0000-000000000092', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000092', 'email', 'waiter@e2e-service.test', 'email_verified', true, 'phone_verified', false), now(), now(), now()),
  ('11111111-0000-0000-0000-000000000093', '11111111-0000-0000-0000-000000000093', 'email', '11111111-0000-0000-0000-000000000093', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000093', 'email', 'manager@e2e-menu.test', 'email_verified', true, 'phone_verified', false), now(), now(), now()),
  ('11111111-0000-0000-0000-000000000094', '11111111-0000-0000-0000-000000000094', 'email', '11111111-0000-0000-0000-000000000094', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000094', 'email', 'manager@e2e-service.test', 'email_verified', true, 'phone_verified', false), now(), now(), now())
on conflict do nothing;


insert into public.tenant_members (tenant_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000091', '11111111-0000-0000-0000-000000000091', 'waiter'),
  ('10000000-0000-0000-0000-000000000092', '11111111-0000-0000-0000-000000000092', 'waiter'),
  ('10000000-0000-0000-0000-000000000091', '11111111-0000-0000-0000-000000000093', 'manager'),
  ('10000000-0000-0000-0000-000000000092', '11111111-0000-0000-0000-000000000094', 'manager')
on conflict do nothing;


insert into public.areas (id, tenant_id, name, sort_order, grid_width, grid_height) values
  ('a0000000-0000-0000-0091-000000000001', '10000000-0000-0000-0000-000000000091', 'Main room', 1, 10, 6),
  ('a0000000-0000-0000-0092-000000000001', '10000000-0000-0000-0000-000000000092', 'Main room', 1, 10, 6)
on conflict do nothing;


insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y) values
  ('d0000000-0000-0000-0091-000000000001', '10000000-0000-0000-0000-000000000091', 'a0000000-0000-0000-0091-000000000001', 'M1', 4, 'square', 2, 2, 1, 1),
  ('d0000000-0000-0000-0091-000000000002', '10000000-0000-0000-0000-000000000091', 'a0000000-0000-0000-0091-000000000001', 'M2', 4, 'square', 2, 2, 4, 1),
  ('d0000000-0000-0000-0092-000000000001', '10000000-0000-0000-0000-000000000092', 'a0000000-0000-0000-0092-000000000001', 'S1', 4, 'square', 2, 2, 1, 1),
  ('d0000000-0000-0000-0092-000000000002', '10000000-0000-0000-0000-000000000092', 'a0000000-0000-0000-0092-000000000001', 'S2', 4, 'square', 2, 2, 4, 1)
on conflict do nothing;


insert into public.menu_categories (id, tenant_id, name, sort_order) values
  ('c0000000-0000-0000-0091-000000000001', '10000000-0000-0000-0000-000000000091', 'Mains', 1),
  ('c0000000-0000-0000-0092-000000000001', '10000000-0000-0000-0000-000000000092', 'Mains', 1)
on conflict do nothing;


insert into public.menu_items (id, tenant_id, category_id, name, description, price_minor, currency, available, sort_order) values
  ('e0000000-0000-0000-0091-000000000001', '10000000-0000-0000-0000-000000000091', 'c0000000-0000-0000-0091-000000000001', 'Test schnitzel', 'Fixture item', 4500, 'RON', true, 1),
  ('e0000000-0000-0000-0092-000000000001', '10000000-0000-0000-0000-000000000092', 'c0000000-0000-0000-0092-000000000001', 'Test schnitzel', 'Fixture item', 4500, 'RON', true, 1)
on conflict do nothing;


-- ------------------------------------------- platform admin and e2e-format (spec 009)
-- admin@platform.test is the platform admin of local and CI (not a member of any tenant). In a real
-- deployment the first admin is added by hand (README): this file is never loaded there.
-- e2e-format (N = 93) is only for the platform admin e2e: full plan, RON, one category, two items (one is
-- 1.234,50), one owner, a table, and one CLOSED RON order with a payment. No order is ever open, so the
-- currency can be changed. The admin e2e restores this format with the service-role client (local and CI only).
insert into public.tenants (id, slug, name, timezone, is_demo, plan_code) values
  ('10000000-0000-0000-0000-000000000093', 'e2e-format', 'E2E Format', 'Europe/Bucharest', false, 'full')
on conflict do nothing;


insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token) values
  ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000090', 'authenticated', 'authenticated', 'admin@platform.test', crypt('Password@123!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '11111111-0000-0000-0000-000000000095', 'authenticated', 'authenticated', 'owner@e2e-format.test', crypt('Password@123!', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
on conflict do nothing;


insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at) values
  ('11111111-0000-0000-0000-000000000090', '11111111-0000-0000-0000-000000000090', 'email', '11111111-0000-0000-0000-000000000090', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000090', 'email', 'admin@platform.test', 'email_verified', true, 'phone_verified', false), now(), now(), now()),
  ('11111111-0000-0000-0000-000000000095', '11111111-0000-0000-0000-000000000095', 'email', '11111111-0000-0000-0000-000000000095', jsonb_build_object('sub', '11111111-0000-0000-0000-000000000095', 'email', 'owner@e2e-format.test', 'email_verified', true, 'phone_verified', false), now(), now(), now())
on conflict do nothing;


insert into private.platform_admins (user_id) values ('11111111-0000-0000-0000-000000000090')
on conflict do nothing;


insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000093', '11111111-0000-0000-0000-000000000095', 'owner', 'Format Owner')
on conflict do nothing;


insert into public.areas (id, tenant_id, name, sort_order, grid_width, grid_height) values
  ('a0000000-0000-0000-0093-000000000001', '10000000-0000-0000-0000-000000000093', 'Main room', 1, 10, 6)
on conflict do nothing;


insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y) values
  ('d0000000-0000-0000-0093-000000000001', '10000000-0000-0000-0000-000000000093', 'a0000000-0000-0000-0093-000000000001', 'F1', 4, 'square', 2, 2, 1, 1)
on conflict do nothing;


insert into public.menu_categories (id, tenant_id, name, sort_order) values
  ('c0000000-0000-0000-0093-000000000001', '10000000-0000-0000-0000-000000000093', 'Mains', 1)
on conflict do nothing;


insert into public.menu_items (id, tenant_id, category_id, name, description, price_minor, currency, available, sort_order) values
  ('e0000000-0000-0000-0093-000000000001', '10000000-0000-0000-0000-000000000093', 'c0000000-0000-0000-0093-000000000001', 'Tasting menu for the table', 'Priced to show a thousands separator', 123450, 'RON', true, 1),
  ('e0000000-0000-0000-0093-000000000002', '10000000-0000-0000-0000-000000000093', 'c0000000-0000-0000-0093-000000000001', 'Lemonade', null, 1200, 'RON', true, 2)
on conflict do nothing;


-- One closed order in RON: one served line and one cash payment of the whole total.
insert into public.orders (id, tenant_id, table_id, status, guest_count, opened_by, opened_at, closed_at) values
  ('b0000000-0000-0000-0093-000000000001', '10000000-0000-0000-0000-000000000093', 'd0000000-0000-0000-0093-000000000001', 'closed', 4,
   '11111111-0000-0000-0000-000000000095', now() - interval '3 hours', now() - interval '2 hours')
on conflict do nothing;


insert into public.order_lines (id, tenant_id, order_id, menu_item_id, name, unit_price_minor, currency, station, quantity,
  status, send_batch, client_key, sent_at, ready_at, served_at) values
  ('b1000000-0000-0000-0093-000000000001', '10000000-0000-0000-0000-000000000093', 'b0000000-0000-0000-0093-000000000001',
   'e0000000-0000-0000-0093-000000000001', 'Tasting menu for the table', 123450, 'RON', 'kitchen', 1,
   'served', 1, gen_random_uuid(), now() - interval '175 minutes', now() - interval '150 minutes', now() - interval '145 minutes')
on conflict do nothing;


insert into public.payments (id, tenant_id, order_id, amount_minor, tip_minor, kind, method, client_key, created_by, created_at) values
  ('b2000000-0000-0000-0093-000000000001', '10000000-0000-0000-0000-000000000093', 'b0000000-0000-0000-0093-000000000001',
   123450, 0, 'amount', 'cash', gen_random_uuid(), '11111111-0000-0000-0000-000000000095', now() - interval '2 hours')
on conflict do nothing;

-- Owner invites (spec 009 amendment 2): barul-vechi has no owner member yet, so it shows "Invite open" in /admin.
-- One invite not sent yet (no expiry until spec 010 sends it), one revoked. Fictional addresses.
insert into public.tenant_invites (tenant_id, email, role, created_at, revoked_at) values
  ('10000000-0000-0000-0000-000000000002', 'old.owner@barul-vechi.demo', 'owner', now() - interval '10 days', now() - interval '9 days')
on conflict do nothing;
insert into public.tenant_invites (tenant_id, email, role) values
  ('10000000-0000-0000-0000-000000000002', 'owner@barul-vechi.demo', 'owner')
on conflict do nothing;


-- ------------------------------------------- account e2e users (spec 010 AC 13)
-- Waiters of e2e-service that only the account e2e (e2e/account.spec.ts) uses, so it can change a display name,
-- a password and a theme without touching the users other specs share. One user per kind and per Playwright
-- project (desktop, tablet), because the two projects run the same spec at the same time. They are plain waiters
-- of a non-demo tenant (they take 10 of the Service plan's 15 staff slots, so e2e-service has 3 left), with `.test` addresses (the demo guard recognises `.demo`). Ids 11111111-0000-...-0000000000a1..aa.
do $$
declare
  kind text;
  proj text;
  n int := 0;
  uid uuid;
  mail text;
begin
  foreach kind in array array['profile', 'password', 'reset', 'theme', 'control'] loop
    foreach proj in array array['desktop', 'tablet'] loop
      n := n + 1;
      uid := ('11111111-0000-0000-0000-0000000000' || to_hex(160 + n))::uuid;
      mail := 'acct-' || kind || '-' || proj || '@e2e-service.test';
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
      values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', mail, crypt('Password@123!', gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '')
      on conflict do nothing;
      insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at)
      values (uid, uid, 'email', uid::text, jsonb_build_object('sub', uid::text, 'email', mail, 'email_verified', true, 'phone_verified', false), now(), now(), now())
      on conflict do nothing;
      insert into public.tenant_members (tenant_id, user_id, role, display_name)
      values ('10000000-0000-0000-0000-000000000092', uid, 'waiter', initcap(kind) || ' ' || initcap(proj) || ' Tester')
      on conflict do nothing;
    end loop;
  end loop;
end $$;

-- E2E cleanup (spec 010 Q-M). FIXTURE ONLY: it lives here and never in supabase/migrations, so it does not exist in
-- production (CI greps for it). Deletes a restaurant that an e2e run created, whatever data it holds, in
-- foreign-key order: every table in public or private with a tenant_id column is emptied for the tenant, retrying
-- the ones that are still referenced until all are gone (admin_audit rows included, unlike admin_delete_tenant),
-- then the tenant itself. Refuses a slug without the
-- `run-` prefix and any demo tenant (42501). An unknown slug is a no-op, so cleanup can run twice.
create or replace function public.e2e_drop_tenant(p_slug text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant public.tenants;
  v_pending text[];
  v_next text[];
  v_table text;
begin
  if p_slug is null or left(p_slug, 4) <> 'run-' then
    raise exception 'forbidden' using errcode = '42501', hint = 'only run-* restaurants can be dropped';
  end if;
  select * into v_tenant from public.tenants t where t.slug = p_slug for update;
  if not found then return; end if;
  if v_tenant.is_demo then
    raise exception 'forbidden' using errcode = '42501', hint = 'a demo restaurant cannot be dropped';
  end if;

  select coalesce(array_agg(format('%I.%I', n.nspname, c.relname) order by n.nspname, c.relname), '{}') into v_pending
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and a.attnum > 0 and not a.attisdropped
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'p');

  while coalesce(array_length(v_pending, 1), 0) > 0 loop
    v_next := '{}';
    foreach v_table in array v_pending loop
      begin
        execute format('delete from %s where tenant_id = $1', v_table) using v_tenant.id;
      exception when foreign_key_violation then
        v_next := v_next || v_table;  -- something still points at these rows: try again after the others
      end;
    end loop;
    if array_length(v_next, 1) = array_length(v_pending, 1) then
      raise exception 'e2e_drop_tenant: cannot order the deletes for %', v_next;
    end if;
    v_pending := v_next;
  end loop;

  delete from public.tenants where id = v_tenant.id;
end $$;
revoke all on function public.e2e_drop_tenant(text) from public, anon, authenticated;
grant execute on function public.e2e_drop_tenant(text) to service_role;


-- Reservations (spec 004): a second tenant with its own settings and bookings, for isolation tests and e2e.
-- Times are fixed local times on the next days (Europe/Bucharest), so they are always in the future.
insert into public.reservation_settings (tenant_id, duration, min_lead, horizon_days, max_party, auto_confirm_max, accepting) values
  ('10000000-0000-0000-0000-000000000002', 90, 30, 30, 10, 4, true)
on conflict do nothing;

insert into public.reservations (id, tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, note,
  status, table_id, source, manage_token_hash, created_by)
select v.id::uuid, '10000000-0000-0000-0000-000000000002',
  (((now() at time zone 'Europe/Bucharest')::date + v.day_off) + v.local_time) at time zone 'Europe/Bucharest',
  (((now() at time zone 'Europe/Bucharest')::date + v.day_off) + v.local_time) at time zone 'Europe/Bucharest' + interval '90 minutes',
  v.party, v.name, v.phone, v.email, v.channel, v.note, v.status, t.id, 'online',
  extensions.digest(extensions.gen_random_bytes(16), 'sha256'), null
from (values
  ('b0000000-0000-0000-0002-000000000001', 1, time '19:00', 2, 'Luca Preda',    '+40722000201', 'luca.preda@example.com',    'email', null,               'booked',    '1'),
  ('b0000000-0000-0000-0002-000000000002', 1, time '20:00', 4, 'Elisa Moraru',  '+40722000202', 'elisa.moraru@example.com',  'email', 'Quiet corner',     'booked',    '3'),
  ('b0000000-0000-0000-0002-000000000003', 2, time '13:00', 3, 'Marius Zamfir', '+40722000203', null,                        'phone', null,               'booked',    '5'),
  ('b0000000-0000-0000-0002-000000000004', 3, time '19:30', 7, 'Carmen Iliescu','+40722000204', 'carmen.iliescu@example.com','email', 'Company dinner',   'requested', null)
) as v(id, day_off, local_time, party, name, phone, email, channel, note, status, label)
left join public.dining_tables t on t.tenant_id = '10000000-0000-0000-0000-000000000002' and t.label = v.label
on conflict do nothing;

insert into public.reservation_events (tenant_id, reservation_id, actor, action, details)
select r.tenant_id, r.id, 'guest', 'created', jsonb_build_object('source', r.source, 'status', r.status, 'party', r.party)
from public.reservations r where r.tenant_id = '10000000-0000-0000-0000-000000000002';

insert into public.notifications (tenant_id, reservation_id, channel, recipient, template, status)
select r.tenant_id, r.id, r.notify_channel, r.email, 'reservation_requested', 'queued'
from public.reservations r
where r.tenant_id = '10000000-0000-0000-0000-000000000002' and r.status = 'requested';


-- Reservation e2e helpers (spec 004, plan E6). FIXTURE ONLY, like e2e_drop_tenant: they live here and never in
-- supabase/migrations. service_role has no insert or delete on the reservation tables (that is the point of the
-- spec 004 grants), so the e2e run creates its own bookings, past ones included, and removes them through these
-- two definer functions. Both work only on barul-vechi and the e2e-* restaurants, refuse a demo tenant, and
-- insert or delete only guests whose name starts with "E2E Res".
create or replace function public.e2e_res_insert(
  p_slug text, p_starts_at timestamptz, p_party int, p_name text, p_phone text, p_email text, p_channel text,
  p_status text, p_table_label text, p_token text, p_minutes int default 90) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
  v_table uuid;
  v_res public.reservations;
begin
  if p_slug is distinct from 'barul-vechi' and p_slug not like 'e2e-%' then
    raise exception 'forbidden' using errcode = '42501', hint = 'only barul-vechi and e2e-* restaurants';
  end if;
  if p_name is null or left(p_name, 7) <> 'E2E Res' then
    raise exception 'forbidden' using errcode = '42501', hint = 'the guest name must start with "E2E Res"';
  end if;
  select t.id into v_tenant from public.tenants t where t.slug = p_slug and not t.is_demo;
  if not found then
    raise exception 'forbidden' using errcode = '42501', hint = 'unknown or demo restaurant';
  end if;
  if p_table_label is not null then
    select d.id into v_table from public.dining_tables d where d.tenant_id = v_tenant and d.label = p_table_label;
    if not found then raise exception 'unknown table %', p_table_label; end if;
  end if;
  insert into public.reservations (tenant_id, starts_at, ends_at, party, name, phone, email, notify_channel, status,
    table_id, source, manage_token_hash)
  values (v_tenant, p_starts_at, p_starts_at + make_interval(mins => p_minutes), p_party, p_name, p_phone, p_email,
    p_channel, p_status, v_table, 'online', extensions.digest(p_token, 'sha256'))
  returning * into v_res;
  insert into public.reservation_events (tenant_id, reservation_id, actor, action, details)
  values (v_tenant, v_res.id, 'guest', 'created', jsonb_build_object('source', 'online', 'status', p_status, 'party', p_party));
  return v_res.id;
end $$;
revoke all on function public.e2e_res_insert(text, timestamptz, int, text, text, text, text, text, text, text, int)
  from public, anon, authenticated;
grant execute on function public.e2e_res_insert(text, timestamptz, int, text, text, text, text, text, text, text, int)
  to service_role;

-- Deletes the outbox rows, events and bookings of every guest named "E2E Res..." in a restaurant, and returns the
-- tables of the ones that were seated (the caller clears the orders Arrived opened there).
create or replace function public.e2e_res_cleanup(p_slug text) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
  v_ids uuid[];
  v_tables uuid[];
begin
  if p_slug is distinct from 'barul-vechi' and p_slug not like 'e2e-%' then
    raise exception 'forbidden' using errcode = '42501', hint = 'only barul-vechi and e2e-* restaurants';
  end if;
  select t.id into v_tenant from public.tenants t where t.slug = p_slug and not t.is_demo;
  if not found then
    raise exception 'forbidden' using errcode = '42501', hint = 'unknown or demo restaurant';
  end if;
  select coalesce(array_agg(r.id), '{}'), coalesce(array_agg(distinct r.table_id) filter (where r.status = 'seated'), '{}')
  into v_ids, v_tables
  from public.reservations r where r.tenant_id = v_tenant and r.name like 'E2E Res%';
  delete from public.notifications n where n.tenant_id = v_tenant and n.reservation_id = any (v_ids);
  delete from public.reservation_events e where e.tenant_id = v_tenant and e.reservation_id = any (v_ids);
  delete from public.reservations r where r.tenant_id = v_tenant and r.id = any (v_ids);
  return v_tables;
end $$;
revoke all on function public.e2e_res_cleanup(text) from public, anon, authenticated;
grant execute on function public.e2e_res_cleanup(text) to service_role;

-- ------------------------------------------- queue (spec 005, plan Q1)
-- barul-vechi (a normal, non-demo restaurant on Full) has two waiting groups, so /pos/queue and the guest pages can
-- be tried on a tenant whose entries do not expire after 30 minutes. They last 8 hours from the seed run.
-- The first group's private link is /r/barul-vechi/queue/00000000000000000000000000000b01 (a fixed token, fixtures
-- only: a real entry gets a random one). Fictional names and phones.
insert into public.queue_settings (tenant_id) values ('10000000-0000-0000-0000-000000000002') on conflict do nothing;
insert into public.queue_entries (id, tenant_id, name, party, phone, source, status, position, joined_at, expires_at) values
  ('10000000-0000-0000-0b01-000000000001', '10000000-0000-0000-0000-000000000002', 'Daria Stanciu', 2, '+40721000301', 'online', 'waiting', 1, now() - interval '12 minutes', now() + interval '8 hours'),
  ('10000000-0000-0000-0b01-000000000002', '10000000-0000-0000-0000-000000000002', 'Tudor Lazar', 4, null, 'door', 'waiting', 2, now() - interval '6 minutes', now() + interval '8 hours')
on conflict do nothing;
insert into public.queue_entry_secrets (entry_id, tenant_id, access_token_hash) values
  ('10000000-0000-0000-0b01-000000000001', '10000000-0000-0000-0000-000000000002', extensions.digest('00000000000000000000000000000b01', 'sha256')),
  ('10000000-0000-0000-0b01-000000000002', '10000000-0000-0000-0000-000000000002', extensions.digest('00000000000000000000000000000b02', 'sha256'))
on conflict do nothing;
insert into public.queue_events (tenant_id, entry_id, actor, action, details, at)
select q.tenant_id, q.id, case when q.source = 'door' then 'system' else 'guest' end, 'joined',
       jsonb_build_object('source', q.source, 'party', q.party), q.joined_at
from public.queue_entries q where q.tenant_id = '10000000-0000-0000-0000-000000000002';

-- ------------------------------------------- queue e2e (spec 005, plan Q6)
-- e2e-queue (N = 94, plan Full, not a demo) is the queue e2e's own restaurant. It is open around the clock, so the
-- tests never depend on the time of day (barul-vechi has hours, and closes on Mondays): "open all day" on every
-- weekday is two touching rows (00:00-12:00 and 12:00-00:00, spec 006 Q-V). A whole week of touching rows has no end,
-- so an entry expires 12 hours after it joined. Two areas (so the area
-- preference shows), eight tables, and one user per queue role (owner, manager, host, waiter), ids ...00b1 to b4.
insert into public.tenants (id, slug, name, timezone, is_demo, plan_code) values
  ('10000000-0000-0000-0000-000000000094', 'e2e-queue', 'E2E Queue', 'Europe/Bucharest', false, 'full')
on conflict do nothing;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email, crypt('Password@123!', gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', ''
from (values
  ('11111111-0000-0000-0000-0000000000b1', 'owner@e2e-queue.test'),
  ('11111111-0000-0000-0000-0000000000b2', 'manager@e2e-queue.test'),
  ('11111111-0000-0000-0000-0000000000b3', 'host@e2e-queue.test'),
  ('11111111-0000-0000-0000-0000000000b4', 'waiter@e2e-queue.test')
) as u(id, email)
on conflict do nothing;

insert into auth.identities (id, user_id, provider, provider_id, identity_data, last_sign_in_at, created_at, updated_at)
select u.id::uuid, u.id::uuid, 'email', u.id,
  jsonb_build_object('sub', u.id, 'email', u.email, 'email_verified', true, 'phone_verified', false), now(), now(), now()
from (values
  ('11111111-0000-0000-0000-0000000000b1', 'owner@e2e-queue.test'),
  ('11111111-0000-0000-0000-0000000000b2', 'manager@e2e-queue.test'),
  ('11111111-0000-0000-0000-0000000000b3', 'host@e2e-queue.test'),
  ('11111111-0000-0000-0000-0000000000b4', 'waiter@e2e-queue.test')
) as u(id, email)
on conflict do nothing;

insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  ('10000000-0000-0000-0000-000000000094', '11111111-0000-0000-0000-0000000000b1', 'owner', 'Queue Owner'),
  ('10000000-0000-0000-0000-000000000094', '11111111-0000-0000-0000-0000000000b2', 'manager', 'Queue Manager'),
  ('10000000-0000-0000-0000-000000000094', '11111111-0000-0000-0000-0000000000b3', 'host', 'Queue Host'),
  ('10000000-0000-0000-0000-000000000094', '11111111-0000-0000-0000-0000000000b4', 'waiter', 'Queue Waiter')
on conflict do nothing;

-- Spec 007 (guest-erasure.spec.ts) reads /pos/reservations on this restaurant, and the staff screen needs a settings
-- row (a tenant without one has no created_at, which the loader's schema refuses).
insert into public.reservation_settings (tenant_id) values ('10000000-0000-0000-0000-000000000094') on conflict do nothing;

insert into public.areas (id, tenant_id, name, sort_order, grid_width, grid_height) values
  ('a0000000-0000-0000-0094-000000000001', '10000000-0000-0000-0000-000000000094', 'Sala', 1, 12, 6),
  ('a0000000-0000-0000-0094-000000000002', '10000000-0000-0000-0000-000000000094', 'Terasa', 2, 12, 6)
on conflict do nothing;

insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y) values
  ('d0000000-0000-0000-0094-000000000001', '10000000-0000-0000-0000-000000000094', 'a0000000-0000-0000-0094-000000000001', 'Q1', 2, 'square', 2, 2, 1, 1),
  ('d0000000-0000-0000-0094-000000000002', '10000000-0000-0000-0000-000000000094', 'a0000000-0000-0000-0094-000000000001', 'Q2', 2, 'square', 2, 2, 4, 1),
  ('d0000000-0000-0000-0094-000000000003', '10000000-0000-0000-0000-000000000094', 'a0000000-0000-0000-0094-000000000001', 'Q3', 4, 'square', 2, 2, 7, 1),
  ('d0000000-0000-0000-0094-000000000004', '10000000-0000-0000-0000-000000000094', 'a0000000-0000-0000-0094-000000000001', 'Q4', 4, 'square', 2, 2, 1, 4),
  ('d0000000-0000-0000-0094-000000000005', '10000000-0000-0000-0000-000000000094', 'a0000000-0000-0000-0094-000000000001', 'Q5', 4, 'square', 2, 2, 4, 4),
  ('d0000000-0000-0000-0094-000000000006', '10000000-0000-0000-0000-000000000094', 'a0000000-0000-0000-0094-000000000001', 'Q6', 6, 'square', 2, 2, 7, 4),
  ('d0000000-0000-0000-0094-000000000007', '10000000-0000-0000-0000-000000000094', 'a0000000-0000-0000-0094-000000000002', 'T1', 2, 'square', 2, 2, 1, 1),
  ('d0000000-0000-0000-0094-000000000008', '10000000-0000-0000-0000-000000000094', 'a0000000-0000-0000-0094-000000000002', 'T2', 4, 'square', 2, 2, 4, 1)
on conflict do nothing;

-- Queue e2e helpers. FIXTURE ONLY, like e2e_res_insert: service_role has no write on the queue tables (spec 005 U3),
-- so the e2e run creates entries the guests could not (a called one, one on a Menu-plan restaurant), reopens or
-- closes the hours of e2e-queue and removes everything it made through these definer functions. They work only on
-- e2e-* restaurants, refuse a demo tenant, and touch only entries whose name starts with "E2E".
create or replace function public.e2e_queue_insert(
  p_slug text, p_name text, p_party int, p_phone text, p_status text, p_token text, p_table_label text default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
  v_table uuid;
  v_id uuid := gen_random_uuid();
begin
  if p_slug not like 'e2e-%' then
    raise exception 'forbidden' using errcode = '42501', hint = 'only e2e-* restaurants';
  end if;
  if p_name is null or left(p_name, 3) <> 'E2E' then
    raise exception 'forbidden' using errcode = '42501', hint = 'the guest name must start with "E2E"';
  end if;
  if p_status not in ('waiting', 'called') then raise exception 'status must be waiting or called'; end if;
  select t.id into v_tenant from public.tenants t where t.slug = p_slug and not t.is_demo;
  if not found then
    raise exception 'forbidden' using errcode = '42501', hint = 'unknown or demo restaurant';
  end if;
  if p_table_label is not null then
    select d.id into v_table from public.dining_tables d where d.tenant_id = v_tenant and d.label = p_table_label;
    if not found then raise exception 'unknown table %', p_table_label; end if;
  end if;
  insert into public.queue_entries (id, tenant_id, name, party, phone, source, status, position, table_id, joined_at,
    called_at, expires_at)
  values (v_id, v_tenant, p_name, p_party, p_phone, 'online', p_status,
    (select coalesce(max(q.position), 0) + 1 from public.queue_entries q where q.tenant_id = v_tenant), v_table,
    now() - interval '2 minutes', case when p_status = 'called' then now() - interval '1 minute' end,
    now() + interval '8 hours');
  insert into public.queue_entry_secrets (entry_id, tenant_id, access_token_hash)
  values (v_id, v_tenant, extensions.digest(p_token, 'sha256'));
  insert into public.queue_events (tenant_id, entry_id, actor, action, details)
  values (v_tenant, v_id, 'guest', 'joined', jsonb_build_object('source', 'online', 'party', p_party));
  return v_id;
end $$;
revoke all on function public.e2e_queue_insert(text, text, int, text, text, text, text) from public, anon, authenticated;
grant execute on function public.e2e_queue_insert(text, text, int, text, text, text, text) to service_role;

-- Deletes the outbox rows, events, secrets and entries of every group named "E2E..." in a restaurant, puts the queue
-- settings back to the defaults (no row), and returns the tables of the ones that were seated, so the caller clears
-- the orders that Seat opened there.
create or replace function public.e2e_queue_cleanup(p_slug text) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
  v_ids uuid[];
  v_tables uuid[];
begin
  if p_slug not like 'e2e-%' then
    raise exception 'forbidden' using errcode = '42501', hint = 'only e2e-* restaurants';
  end if;
  select t.id into v_tenant from public.tenants t where t.slug = p_slug and not t.is_demo;
  if not found then
    raise exception 'forbidden' using errcode = '42501', hint = 'unknown or demo restaurant';
  end if;
  select coalesce(array_agg(q.id), '{}'), coalesce(array_agg(distinct q.table_id) filter (where q.status = 'seated'), '{}')
  into v_ids, v_tables
  from public.queue_entries q where q.tenant_id = v_tenant and q.name like 'E2E%';
  delete from public.notifications n where n.tenant_id = v_tenant and n.queue_entry_id = any (v_ids);
  delete from public.queue_events e where e.tenant_id = v_tenant and e.entry_id = any (v_ids);
  delete from public.queue_entry_secrets s where s.tenant_id = v_tenant and s.entry_id = any (v_ids);
  delete from public.queue_entries q where q.tenant_id = v_tenant and q.id = any (v_ids);
  delete from public.queue_settings s where s.tenant_id = v_tenant;
  return v_tables;
end $$;
revoke all on function public.e2e_queue_cleanup(text) from public, anon, authenticated;
grant execute on function public.e2e_queue_cleanup(text) to service_role;

-- Opens e2e-queue around the clock (p_open) or removes every opening-hours row (closed). Only e2e-queue.
create or replace function public.e2e_queue_hours(p_open boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid;
begin
  select t.id into v_tenant from public.tenants t where t.slug = 'e2e-queue' and not t.is_demo;
  if not found then
    raise exception 'forbidden' using errcode = '42501', hint = 'unknown or demo restaurant';
  end if;
  delete from public.opening_hours h where h.tenant_id = v_tenant;
  if p_open then
    insert into public.opening_hours (tenant_id, weekday, opens_at, closes_at)
    select v_tenant, d, t.o, t.c
    from generate_series(0, 6) d, (values (time '00:00', time '12:00'), (time '12:00', time '00:00')) t(o, c);
  end if;
end $$;
revoke all on function public.e2e_queue_hours(boolean) from public, anon, authenticated;
grant execute on function public.e2e_queue_hours(boolean) to service_role;
select public.e2e_queue_hours(true);

-- Staff (spec 006): the second restaurant (barul-vechi, not a demo tenant) gets "Last active" times and one open
-- invite, so its /manage/staff page shows a realistic list (bistro's come from seed.sql).
update public.tenant_members m set last_seen_at = now() - make_interval(mins => d.mins)
from (values
  ('11111111-0000-0000-0000-000000000003'::uuid, 25),
  ('11111111-0000-0000-0000-000000000004'::uuid, 90),
  ('11111111-0000-0000-0000-000000000005'::uuid, 240),
  ('11111111-0000-0000-0000-000000000007'::uuid, 1500),
  ('11111111-0000-0000-0000-000000000009'::uuid, 600)
) as d(user_id, mins)
where m.tenant_id = '10000000-0000-0000-0000-000000000002' and m.user_id = d.user_id;

insert into public.tenant_invites (tenant_id, email, role, sent_at, expires_at) values
  ('10000000-0000-0000-0000-000000000002', 'new.waiter@barul-vechi.demo', 'waiter', now(), now() + interval '7 days')
on conflict do nothing;

-- ------------------------------------------- staff e2e (spec 006 AC 19-27, plan A4)
-- FIXTURE ONLY, like e2e_drop_tenant (CI greps migrations for e2e_ functions). The staff e2e changes members, roles
-- and invites, so every test builds a restaurant of its own: a `run-<id>` tenant on a chosen plan with members that
-- already exist in auth.users (the e2e creates them through the Auth admin API), one area and one table so a waiter
-- can open an order. Removed with e2e_drop_tenant. Refuses any slug without the `run-` prefix (42501).
-- p_members: [{ "user_id": uuid, "role": "owner|manager|host|waiter", "display_name": text, "active": bool? }]
create or replace function public.e2e_staff_tenant(p_slug text, p_plan text, p_members jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := gen_random_uuid();
  v_area uuid := gen_random_uuid();
  v_table uuid := gen_random_uuid();
  m jsonb;
begin
  if p_slug is null or left(p_slug, 4) <> 'run-' then
    raise exception 'forbidden' using errcode = '42501', hint = 'only run-* restaurants';
  end if;
  if p_plan not in ('menu', 'service', 'full') then raise exception 'unknown plan %', p_plan; end if;
  insert into public.tenants (id, slug, name, timezone, is_demo, plan_code)
  values (v_tenant, p_slug, 'Run ' || substr(p_slug, 5), 'Europe/Bucharest', false, p_plan);
  insert into public.areas (id, tenant_id, name, sort_order, grid_width, grid_height)
  values (v_area, v_tenant, 'Main room', 1, 10, 6);
  insert into public.dining_tables (id, tenant_id, area_id, label, seats, shape, width, height, pos_x, pos_y)
  values (v_table, v_tenant, v_area, 'R1', 4, 'square', 2, 2, 1, 1);
  for m in select * from jsonb_array_elements(p_members) loop
    insert into public.tenant_members (tenant_id, user_id, role, display_name, active)
    values (v_tenant, (m ->> 'user_id')::uuid, (m ->> 'role')::public.tenant_role, m ->> 'display_name',
      coalesce((m ->> 'active')::boolean, true));
  end loop;
  return jsonb_build_object('tenant_id', v_tenant, 'table_id', v_table);
end $$;
revoke all on function public.e2e_staff_tenant(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.e2e_staff_tenant(text, text, jsonb) to service_role;

-- Adds p_n "send_invite" audit rows to a run- restaurant, as if it had mailed p_n invitations in the last hour, so the
-- per-tenant cap (20 an hour, private.staff_send_cap) can be reached without sending 20 emails. With p_invite_id the
-- rows belong to that invite (the per-invite cap of 5 counts those).
create or replace function public.e2e_staff_sends(p_slug text, p_n int, p_invite_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  if p_slug is null or left(p_slug, 4) <> 'run-' then
    raise exception 'forbidden' using errcode = '42501', hint = 'only run-* restaurants';
  end if;
  select t.id into v_tenant from public.tenants t where t.slug = p_slug and not t.is_demo;
  if not found then raise exception 'forbidden' using errcode = '42501', hint = 'unknown or demo restaurant'; end if;
  insert into private.admin_audit (admin_user_id, action, tenant_id, at, details)
  select gen_random_uuid(), 'send_invite', v_tenant, now() - make_interval(mins => g),
    case when p_invite_id is null then '{}'::jsonb else jsonb_build_object('invite_id', p_invite_id) end
  from generate_series(1, p_n) g;
end $$;
revoke all on function public.e2e_staff_sends(text, int, uuid) from public, anon, authenticated;
grant execute on function public.e2e_staff_sends(text, int, uuid) to service_role;

-- Spec 006 amendment 1 (AC 10): barul-vechi's activity log, built from its sample orders above (bistro's is in seed.sql).
select private.seed_activity_log(id) from public.tenants where slug = 'barul-vechi';

-- Spec 008 (guest requests): barul-vechi's table codes come from the trigger on dining_tables. Two open requests (a call
-- on table 1, a cash bill request on table G2, whose order already shows Bill) and one done earlier today. Bistro's are made
-- by private.seed_demo_guest_requests (supabase/seed.sql).
insert into public.guest_requests (id, tenant_id, table_id, order_id, kind, extras, payment, separate, set_bill_flag, status,
  taken_by, resolved_by, created_at, taken_at, resolved_at) values
  ('f0000000-0000-0000-0002-000000000001', '10000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0002-000000000001', null, 'call', '{}', null, null, false, 'open',
   null, null, now() - interval '3 minutes', null, null),
  ('f0000000-0000-0000-0002-000000000002', '10000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0002-000000000009', 'b0000000-0000-0000-0002-000000000003', 'bill', '{}', 'cash', false, false, 'open',
   null, null, now() - interval '5 minutes', null, null),
  ('f0000000-0000-0000-0002-000000000003', '10000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0002-000000000003', null, 'extras', array['cutlery', 'high_chair'], null, null, false, 'done',
   '11111111-0000-0000-0000-000000000004', '11111111-0000-0000-0000-000000000004', now() - interval '25 minutes', now() - interval '24 minutes', now() - interval '22 minutes')
on conflict do nothing;

-- Spec 009 amendment 3: billing. The e2e-* restaurants are complimentary (the billing e2e creates its own restaurant), so
-- they never show a billing badge. barul-vechi is the paying restaurant: monthly, next billing in 12 days (state ok),
-- anchored on that day of the month. Dates are relative to the tenant's local day so a seed never starts overdue.
update public.tenants set complimentary = true where slug like 'e2e-%';
update public.tenants t
set billing_period = 'monthly',
    next_billing_on = (now() at time zone t.timezone)::date + 12,
    billing_anchor_day = extract(day from (now() at time zone t.timezone)::date + 12)::int
where t.slug = 'barul-vechi';

select set_config('app.seeding', 'off', false);
