-- Demo and production seed (spec 013 AC 23). All data is fictional. Every demo user's password is
-- 'Password@123!' (plan decision D4).
--
-- The demo restaurant (bistro, is_demo) is created by private.seed_demo_tenant(), defined in
-- migration 20261228000000 so that a production deployment, which runs no seed, can create it too through the
-- server-only reset entry point (apps/web/lib/demo/reset.ts). Plans and plan features are migration data.
-- Test fixtures (barul-vechi, the e2e tenants) are in seed-fixtures.sql, loaded locally and in CI only.
-- Idempotent: db reset starts from an empty schema; a manual re-run is harmless.

-- Spec 006 amendment 1: the activity log's triggers do not write while this flag is on (honoured only for a trusted role,
-- never anon or authenticated). The seed's log is written by private.seed_demo_activity below.
select set_config('app.seeding', 'on', false);

select private.seed_demo_tenant();
-- Spec 009 amendment 3: the demo is complimentary (never billed). private.reset_demo_tenant keeps it so.
update public.tenants set complimentary = true where is_demo;
-- Spec 006: the country, the Recommended star and an archived dish of the demo restaurant.
select private.seed_demo_manage_state(id) from public.tenants where slug = 'bistro' and is_demo;
select private.seed_demo_orders(id) from public.tenants where slug = 'bistro' and is_demo;
select private.seed_demo_reservations(id) from public.tenants where slug = 'bistro' and is_demo;

select private.seed_demo_queue(id) from public.tenants where slug = 'bistro' and is_demo;

-- Spec 008: the demo's guest requests (the table codes come from the trigger on dining_tables).
select private.seed_demo_guest_requests(id) from public.tenants where slug = 'bistro' and is_demo;

-- Staff (spec 006): "Last active" times for the demo members, so /manage/staff is not empty. The members and their
-- roles come from private.seed_demo_tenant (bistro) and seed-fixtures.sql (barul-vechi), which repeats this call.
select private.demo_last_seen(id) from public.tenants where is_demo;

-- Spec 006 amendment 1 (AC 10): the demo's activity log, built from the orders seeded above.
select private.seed_demo_activity(id) from public.tenants where slug = 'bistro' and is_demo;

select set_config('app.seeding', 'off', false);
