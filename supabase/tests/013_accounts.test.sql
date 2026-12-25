-- Spec 010 AC 2, 3, 4, 7, 8, 12 (010a parts): user_settings isolation, update_my_display_name, verify_my_password
-- and its attempt limit, the demo-password trigger on auth.users and both reset paths.
begin;
select plan(108);

-- ================================================================== fixtures (as postgres)
-- Every password is 'Right-pass-1', hashed like Supabase Auth does (bcrypt).
insert into auth.users (id, instance_id, aud, role, email, encrypted_password) values
  ('00000000-0000-0000-0000-0000000001a1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-a@acc.local', extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000001a2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'colleague-a@acc.local', extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000001b1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'waiter-b@acc.local', extensions.crypt('Other-pass-2', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000001d1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'demo-only@acc.local', extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000001d2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'demo-only-2@acc.local', extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000001e1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mixed@acc.local', extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000001f1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nobody@acc.local', extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000001c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'limit@acc.local', extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000001c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'clear@acc.local', extensions.crypt('Right-pass-1', extensions.gen_salt('bf'))),
  ('00000000-0000-0000-0000-0000000001c3', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'nopass@acc.local', null);
insert into public.tenants (id, slug, name, plan_code, is_demo) values
  ('aaaaaaaa-0000-0000-0000-000000000011', 'acc-a', 'Acc A', 'full', false),
  ('bbbbbbbb-0000-0000-0000-000000000011', 'acc-b', 'Acc B', 'full', false),
  ('dddddddd-0000-0000-0000-000000000011', 'acc-demo', 'Acc Demo', 'full', true);
insert into public.tenant_members (tenant_id, user_id, role, display_name) values
  ('aaaaaaaa-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001a1', 'waiter', 'Anna A'),
  ('aaaaaaaa-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001a2', 'waiter', 'Colleague A'),
  ('bbbbbbbb-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001b1', 'waiter', 'Bob B'),
  ('dddddddd-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001d1', 'waiter', 'Demo D'),
  ('dddddddd-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001d2', 'waiter', 'Demo D2'),
  -- mixed: a real tenant and the demo tenant, so not a demo-only account
  ('aaaaaaaa-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001e1', 'waiter', 'Mixed A'),
  ('dddddddd-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001e1', 'waiter', 'Mixed D'),
  ('aaaaaaaa-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001c1', 'waiter', 'Limit L'),
  ('aaaaaaaa-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001c2', 'waiter', 'Clear C'),
  ('aaaaaaaa-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001c3', 'waiter', 'Nopass N');

create function pg_temp.act(p_uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true),
         set_config('role', 'authenticated', true);
$$;
create function pg_temp.name_of(p_tenant uuid, p_user uuid) returns text language sql security definer as
  $$ select display_name from public.tenant_members where tenant_id = p_tenant and user_id = p_user $$;
create function pg_temp.checks(p_user uuid, p_ok boolean) returns int language sql security definer as
  $$ select count(*)::int from private.password_checks where user_id = p_user and ok = p_ok $$;
create function pg_temp.pw(p_user uuid) returns text language sql security definer as
  $$ select encrypted_password from auth.users where id = p_user $$;

-- ================================================================== user_settings
select pg_temp.act('00000000-0000-0000-0000-0000000001a1');
select lives_ok($$insert into public.user_settings (user_id, theme) values ('00000000-0000-0000-0000-0000000001a1', 'dark')$$, 'a user creates their own settings row');
select throws_ok($$insert into public.user_settings (user_id, theme) values ('00000000-0000-0000-0000-0000000001b1', 'dark')$$, '42501', null, 'a user cannot create a row for someone else');
select throws_ok($$insert into public.user_settings (user_id, theme) values ('00000000-0000-0000-0000-0000000001a2', 'neon')$$, null, null, 'a theme outside the list is refused');
select lives_ok($$update public.user_settings set theme = 'light' where user_id = '00000000-0000-0000-0000-0000000001a1'$$, 'a user updates their own row');
select is((select theme from public.user_settings where user_id = '00000000-0000-0000-0000-0000000001a1'), 'light', 'and sees the change');
select throws_ok($$update public.user_settings set user_id = '00000000-0000-0000-0000-0000000001b1' where user_id = '00000000-0000-0000-0000-0000000001a1'$$, '42501', null, 'a row cannot be handed to someone else');
select throws_ok($$update public.user_settings set theme = 'neon' where user_id = '00000000-0000-0000-0000-0000000001a1'$$, '23514', null, 'an update to an unknown theme is refused');
select throws_ok($$delete from public.user_settings where user_id = '00000000-0000-0000-0000-0000000001a1'$$, '42501', null, 'there is no delete');
select pg_temp.act('00000000-0000-0000-0000-0000000001b1');
select lives_ok($$insert into public.user_settings (user_id) values ('00000000-0000-0000-0000-0000000001b1')$$, 'another user creates theirs (theme defaults)');
select is((select count(*)::int from public.user_settings), 1, 'a user sees only their own row');
select is((select theme from public.user_settings), 'system', 'the default theme is system');
select lives_ok($$update public.user_settings set theme = 'dark' where user_id = '00000000-0000-0000-0000-0000000001a1'$$, 'updating someone else''s row is a no-op, not an error');
reset role;
select is((select theme from public.user_settings where user_id = '00000000-0000-0000-0000-0000000001a1'), 'light', 'someone else''s row is unchanged');
set local role anon;
select throws_ok($$select * from public.user_settings$$, '42501', null, 'anon cannot read settings');
select throws_ok($$insert into public.user_settings (user_id) values ('00000000-0000-0000-0000-0000000001a2')$$, '42501', null, 'anon cannot write settings');
reset role;

-- ================================================================== update_my_display_name
select pg_temp.act('00000000-0000-0000-0000-0000000001a1');
select is(public.update_my_display_name('aaaaaaaa-0000-0000-0000-000000000011', '  Anna Maria  '), 'Anna Maria', 'a member changes their name; the trimmed name comes back');
select is(pg_temp.name_of('aaaaaaaa-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001a1'), 'Anna Maria', 'and it is stored trimmed');
select is(pg_temp.name_of('aaaaaaaa-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001a2'), 'Colleague A', 'a colleague''s name is untouched');
select is(pg_temp.name_of('bbbbbbbb-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001b1'), 'Bob B', 'another tenant''s member is untouched');
select throws_ok($$select public.update_my_display_name('bbbbbbbb-0000-0000-0000-000000000011', 'Hacker')$$, '42501', 'forbidden', 'a non-member is refused');
select throws_ok($$select public.update_my_display_name(null, 'Hacker')$$, '42501', 'forbidden', 'a null tenant is refused');
select throws_ok($$select public.update_my_display_name(gen_random_uuid(), 'Hacker')$$, '42501', 'forbidden', 'an unknown tenant is refused');
select throws_ok($$select public.update_my_display_name('aaaaaaaa-0000-0000-0000-000000000011', '')$$, '22023', 'invalid_input', 'an empty name is refused');
select throws_ok($$select public.update_my_display_name('aaaaaaaa-0000-0000-0000-000000000011', '   ')$$, '22023', 'invalid_input', 'a blank name is refused');
select throws_ok($$select public.update_my_display_name('aaaaaaaa-0000-0000-0000-000000000011', null)$$, '22023', 'invalid_input', 'a null name is refused');
select throws_ok($$select public.update_my_display_name('aaaaaaaa-0000-0000-0000-000000000011', repeat('x', 41))$$, '22023', 'invalid_input', '41 characters are refused');
select is(public.update_my_display_name('aaaaaaaa-0000-0000-0000-000000000011', repeat('x', 40)), repeat('x', 40), '40 characters are fine');
select is(pg_temp.name_of('aaaaaaaa-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001a1'), repeat('x', 40), 'and stored');
-- a user in a real tenant and the demo tenant: only the named tenant's row changes
select pg_temp.act('00000000-0000-0000-0000-0000000001e1');
select is(public.update_my_display_name('aaaaaaaa-0000-0000-0000-000000000011', 'Mixed New'), 'Mixed New', 'a user of a real and a demo tenant may rename');
select is(pg_temp.name_of('aaaaaaaa-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001e1'), 'Mixed New', 'the named tenant''s row changed');
select is(pg_temp.name_of('dddddddd-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001e1'), 'Mixed D', 'their other tenant''s row did not');
-- demo-only accounts
select throws_ok($$select public.update_my_display_name('aaaaaaaa-0000-0000-0000-000000000011', E'Bad\u202ename')$$, '22023', 'invalid_input', 'a bidi override character is refused');
select throws_ok($$select public.update_my_display_name('aaaaaaaa-0000-0000-0000-000000000011', E'Bad\nname')$$, '22023', 'invalid_input', 'a control character is refused');
select throws_ok($$select public.update_my_display_name('dddddddd-0000-0000-0000-000000000011', 'Mixed Hack')$$, 'AC001', 'demo_account_locked', 'a mixed account cannot rename its demo tenant row either');
select is(pg_temp.name_of('dddddddd-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001e1'), 'Mixed D', 'and that row is unchanged');
select pg_temp.act('00000000-0000-0000-0000-0000000001d1');
select throws_ok($$select public.update_my_display_name('dddddddd-0000-0000-0000-000000000011', 'Renamed')$$, 'AC001', 'demo_account_locked', 'a demo-only account is refused');
select is(pg_temp.name_of('dddddddd-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001d1'), 'Demo D', 'and its name is unchanged');
select throws_ok($$select public.update_my_display_name('aaaaaaaa-0000-0000-0000-000000000011', 'Renamed')$$, '42501', 'forbidden', 'a demo-only account naming a tenant it is not in is forbidden');
reset role;
set local role anon;
select throws_ok($$select public.update_my_display_name('aaaaaaaa-0000-0000-0000-000000000011', 'Anon')$$, '42501', null, 'anon cannot call it');
reset role;

-- ================================================================== verify_my_password
select pg_temp.act('00000000-0000-0000-0000-0000000001a1');
select is(public.verify_my_password('Right-pass-1'), true, 'the right password returns true');
select is(public.verify_my_password('Wrong-pass'), false, 'a wrong password returns false, it does not raise');
select is(public.verify_my_password('Other-pass-2'), false, 'another user''s password is just wrong');
select is(public.verify_my_password(''), false, 'an empty password is false');
select is(public.verify_my_password(null), false, 'a null password is false');
select is(public.verify_my_password(repeat('x', 2000)), false, 'an oversized password is false');
select is(pg_temp.checks('00000000-0000-0000-0000-0000000001a1', false), 5, 'every wrong password was recorded (the insert survived the return)');
select is(pg_temp.checks('00000000-0000-0000-0000-0000000001b1', false), 0, 'nothing was recorded for another user');
select pg_temp.act('00000000-0000-0000-0000-0000000001b1');
select is(public.verify_my_password('Other-pass-2'), true, 'the other user verifies their own password');
select is(public.verify_my_password('Right-pass-1'), false, 'and not the first user''s');
-- the limit: 5 wrong in 15 minutes, then a raise before the comparison
select pg_temp.act('00000000-0000-0000-0000-0000000001c1');
select is(public.verify_my_password('w1'), false, 'wrong 1');
select is(public.verify_my_password('w2'), false, 'wrong 2');
select is(public.verify_my_password('w3'), false, 'wrong 3');
select is(public.verify_my_password('w4'), false, 'wrong 4');
select is(public.verify_my_password('w5'), false, 'wrong 5 is still answered');
select throws_ok($$select public.verify_my_password('w6')$$, 'PW001', 'too_many_attempts', 'the sixth call raises PW001');
select throws_ok($$select public.verify_my_password('Right-pass-1')$$, 'PW001', 'too_many_attempts', 'even the right password is refused while locked');
select is(pg_temp.checks('00000000-0000-0000-0000-0000000001c1', true), 0, 'a refused call records nothing');
select is(pg_temp.checks('00000000-0000-0000-0000-0000000001c1', false), 5, 'and the five failures are still there');
select pg_temp.act('00000000-0000-0000-0000-0000000001a2');
select is(public.verify_my_password('Right-pass-1'), true, 'another user is not locked by it');
reset role;
-- the window: failures older than 15 minutes do not count
update private.password_checks set at = now() - interval '16 minutes' where user_id = '00000000-0000-0000-0000-0000000001c1' and at in (select at from private.password_checks where user_id = '00000000-0000-0000-0000-0000000001c1' order by id limit 2);
select pg_temp.act('00000000-0000-0000-0000-0000000001c1');
select is(public.verify_my_password('Right-pass-1'), true, 'after the window moves on the right password works again');
reset role;
select is(pg_temp.checks('00000000-0000-0000-0000-0000000001c1', false), 0, 'a success clears the recent failures');
-- a success resets the count
select pg_temp.act('00000000-0000-0000-0000-0000000001c2');
select is(public.verify_my_password('w1'), false, 'clear: wrong 1');
select is(public.verify_my_password('w2'), false, 'clear: wrong 2');
select is(public.verify_my_password('w3'), false, 'clear: wrong 3');
select is(public.verify_my_password('w4'), false, 'clear: wrong 4');
select is(public.verify_my_password('Right-pass-1'), true, 'clear: the right one passes');
select is(public.verify_my_password('w5'), false, 'clear: wrong again is counted from zero');
select is(public.verify_my_password('w6'), false, 'clear: and still answered');
-- an account without a password
select pg_temp.act('00000000-0000-0000-0000-0000000001c3');
select is(public.verify_my_password('anything'), false, 'an account with no password is false');
reset role;
set local role anon;
select throws_ok($$select public.verify_my_password('x')$$, '42501', null, 'anon cannot call it');
select throws_ok($$select private.verify_my_password('x')$$, '42501', null, 'the private function is not reachable');
select throws_ok($$select * from private.password_checks$$, '42501', null, 'the attempt log is not readable');
reset role;
select pg_temp.act('00000000-0000-0000-0000-0000000001a1');
select throws_ok($$select * from private.password_checks$$, '42501', null, 'a member cannot read the attempt log');
select throws_ok($$select * from private.demo_password_hashes$$, '42501', null, 'a member cannot read the demo hashes');
select throws_ok($$select private.verify_my_password('x')$$, '42501', null, 'a member cannot call the private function');
reset role;
select ok(has_function_privilege('authenticated', 'public.verify_my_password(text)', 'execute') and not has_function_privilege('anon', 'public.verify_my_password(text)', 'execute'), 'verify_my_password: authenticated only');
select ok(has_function_privilege('authenticated', 'public.update_my_display_name(uuid, text)', 'execute') and not has_function_privilege('anon', 'public.update_my_display_name(uuid, text)', 'execute'), 'update_my_display_name: authenticated only');
select ok(not has_function_privilege('authenticated', 'private.guard_demo_password()', 'execute'), 'the trigger function is not callable by clients');

-- ================================================================== the demo trigger
select throws_ok($$update auth.users set encrypted_password = 'attacker-hash' where id = '00000000-0000-0000-0000-0000000001d1'$$, '42501', 'demo_account_locked', 'a demo-only account''s password cannot be changed');
select throws_ok($$update auth.users set encrypted_password = extensions.crypt('New-pass-12345', extensions.gen_salt('bf', 10)) where id = '00000000-0000-0000-0000-0000000001d1'$$, '42501', 'demo_account_locked', 'not even to a properly hashed new password');
select ok(extensions.crypt('Right-pass-1', pg_temp.pw('00000000-0000-0000-0000-0000000001d1')) = pg_temp.pw('00000000-0000-0000-0000-0000000001d1'), 'and the old password still works');
select lives_ok($$update auth.users set email = 'demo-only2@acc.local' where id = '00000000-0000-0000-0000-0000000001d1'$$, 'other columns are not guarded');
select lives_ok($$update auth.users set encrypted_password = encrypted_password where id = '00000000-0000-0000-0000-0000000001d1'$$, 'writing the same value is not a change');
-- GoTrue path: the new value is the seeded hash
insert into private.demo_password_hashes (user_id, hash) values ('00000000-0000-0000-0000-0000000001d1', extensions.crypt('Demo-shared-1', extensions.gen_salt('bf', 10)));
select lives_ok($$update auth.users set encrypted_password = (select hash from private.demo_password_hashes where user_id = '00000000-0000-0000-0000-0000000001d1') where id = '00000000-0000-0000-0000-0000000001d1'$$, 'setting the stored hash is allowed without the flag (the Auth admin API path)');
select ok(pg_temp.pw('00000000-0000-0000-0000-0000000001d1') = extensions.crypt('Demo-shared-1', pg_temp.pw('00000000-0000-0000-0000-0000000001d1')), 'and it took effect');
select throws_ok($$update auth.users set encrypted_password = extensions.crypt('Demo-shared-1', extensions.gen_salt('bf', 10)) where id = '00000000-0000-0000-0000-0000000001d1'$$, '42501', 'demo_account_locked', 'the same password re-hashed with a new salt is not the stored hash');
select throws_ok($$update auth.users set encrypted_password = (select hash from private.demo_password_hashes where user_id = '00000000-0000-0000-0000-0000000001d1') where id = '00000000-0000-0000-0000-0000000001d2'$$, '42501', 'demo_account_locked', 'another demo account''s stored hash is not accepted (each user has their own)');
-- SQL path: the transaction-local flag
select set_config('app.demo_reset', 'on', true);
select lives_ok($$update auth.users set encrypted_password = 'set-by-reset' where id = '00000000-0000-0000-0000-0000000001d2'$$, 'with the reset flag on the change is allowed');
select set_config('app.demo_reset', 'off', true);
select throws_ok($$update auth.users set encrypted_password = 'again' where id = '00000000-0000-0000-0000-0000000001d2'$$, '42501', 'demo_account_locked', 'and refused again once the flag is off');
-- a membership in a real tenant makes the account an ordinary one
select lives_ok($$update auth.users set encrypted_password = 'free-1' where id = '00000000-0000-0000-0000-0000000001e1'$$, 'a user of a real and a demo tenant changes their password freely');
select lives_ok($$update auth.users set encrypted_password = 'free-2' where id = '00000000-0000-0000-0000-0000000001a1'$$, 'a user of a real tenant changes their password freely');
select lives_ok($$update auth.users set encrypted_password = 'free-3' where id = '00000000-0000-0000-0000-0000000001f1'$$, 'a user with no membership (a platform admin, an invitee) changes their password freely');
select is(pg_temp.pw('00000000-0000-0000-0000-0000000001f1'), 'free-3', 'and it took effect');
-- the guard follows the data: joining a real tenant unlocks, and leaving it locks again
insert into public.tenant_members (tenant_id, user_id, role) values ('bbbbbbbb-0000-0000-0000-000000000011', '00000000-0000-0000-0000-0000000001d2', 'waiter');
select lives_ok($$update auth.users set encrypted_password = 'free-4' where id = '00000000-0000-0000-0000-0000000001d2'$$, 'a demo account that joined a real tenant is no longer guarded');
delete from public.tenant_members where tenant_id = 'bbbbbbbb-0000-0000-0000-000000000011' and user_id = '00000000-0000-0000-0000-0000000001d2';
select throws_ok($$update auth.users set encrypted_password = 'free-5' where id = '00000000-0000-0000-0000-0000000001d2'$$, '42501', 'demo_account_locked', 'and guarded again when it leaves');

-- ================================================================== the real demo tenant: seed and reset (AC 8)
select is((select count(*)::int from private.demo_password_hashes where user_id in ('11111111-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000008')), 4, 'the seed stored a hash for each of the four bistro demo users');
select is((select count(distinct hash)::int from private.demo_password_hashes where user_id in ('11111111-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000008')), 1, 'it is one hash, shared');
select ok((select hash from private.demo_password_hashes where user_id = '11111111-0000-0000-0000-000000000001') like '$2_$10$%', 'a bcrypt hash of cost 10, so Supabase Auth never upgrades it at sign-in');
select ok((select hash = extensions.crypt('Password@123!', hash) from private.demo_password_hashes where user_id = '11111111-0000-0000-0000-000000000002'), 'it is the shared demo password');
select ok((select u.encrypted_password = h.hash from auth.users u join private.demo_password_hashes h on h.user_id = u.id where u.id = '11111111-0000-0000-0000-000000000002'), 'and the seeded user holds exactly that hash');
select throws_ok($$update auth.users set encrypted_password = extensions.crypt('Hijacked-1234', extensions.gen_salt('bf', 10)) where id = '11111111-0000-0000-0000-000000000002'$$, '42501', 'demo_account_locked', 'the seeded demo waiter''s password cannot be changed directly');
-- break it the way the reset must repair, using the flag (the only legitimate writer)
select set_config('app.demo_reset', 'on', true);
update auth.users set encrypted_password = 'broken' where id in ('11111111-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000001');
select set_config('app.demo_reset', 'off', true);
update public.tenant_members set display_name = 'Renamed' where user_id = '11111111-0000-0000-0000-000000000002';
select lives_ok($$select private.reset_demo_tenant('10000000-0000-0000-0000-000000000001')$$, 'reset_demo_tenant runs on bistro');
select ok((select u.encrypted_password = h.hash from auth.users u join private.demo_password_hashes h on h.user_id = u.id where u.id = '11111111-0000-0000-0000-000000000002'), 'the reset restored the stored hash (SQL path)');
select ok((select u.encrypted_password = h.hash from auth.users u join private.demo_password_hashes h on h.user_id = u.id where u.id = '11111111-0000-0000-0000-000000000001'), 'for the manager too');
select is((select display_name from public.tenant_members where user_id = '11111111-0000-0000-0000-000000000002'), 'Ioana Marin', 'and the display name');
select isnt(current_setting('app.demo_reset', true), 'on', 'the reset switched its flag off again');
select throws_ok($$update auth.users set encrypted_password = 'after-reset' where id = '11111111-0000-0000-0000-000000000002'$$, '42501', 'demo_account_locked', 'so a later direct change in the same transaction is refused');
select is((select count(distinct hash)::int from private.demo_password_hashes where user_id in ('11111111-0000-0000-0000-000000000001', '11111111-0000-0000-0000-000000000002', '11111111-0000-0000-0000-000000000006', '11111111-0000-0000-0000-000000000008')), 1, 'the reset did not re-hash: still one stored hash');

select * from finish();
rollback;
