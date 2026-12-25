-- Fix GH #119: has_password() must not trust encrypted_password for invited users.
--
-- On invite verification GoTrue (v2.199) stores a random temporary password hash in auth.users.encrypted_password,
-- so "encrypted_password <> ''" is true right after the invite link and a new invitee would never be asked to set
-- a password (spec 010, AC 10).
--
-- New rule: the user has a password when encrypted_password is non-empty AND either
--   - the user was not invited (invited_at is null: sign-up, seeded and demo users keep their old behaviour), or
--   - the app has flagged the password as chosen: raw_user_meta_data->>'password_set' = 'true'.
--
-- The flag is written by the app in the same GoTrue call that sets the password:
--   updateUser({ password, data: { password_set: true } })
-- A user can write their own user metadata, so they can set the flag without choosing a password. That only
-- affects their own account and is acceptable: the verified invite link already proved they own the email, and
-- the flag gates nothing across tenants (accept_invite still checks the verified email against the invite).
--
-- Name, signature, owner and grants are unchanged; my_has_password() and accept_invite (IV009) call the helper.
create or replace function private.has_password(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select coalesce(u.encrypted_password, '') <> ''
       and (u.invited_at is null or u.raw_user_meta_data ->> 'password_set' = 'true')
    from auth.users u where u.id = p_user_id
  ), false);
$$;
revoke all on function private.has_password(uuid) from public, anon, authenticated;
