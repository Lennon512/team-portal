-- Remove someone from the portal (People page -> Remove), and bring them back (Restore).
--  * Removing blocks their login right away and signs them out everywhere.
--  * Their history stays: past tasks, time off, performance and pay records are kept, so reports don't change.
--  * They drop off the People page and the team lists, and show under "Removed" where an owner can restore them.
--  * Owners only, and you can't remove yourself.
-- Safe to run more than once. Run in Supabase: SQL Editor -> New query -> paste -> Run.

alter table public.profiles add column if not exists removed_at timestamptz;
alter table public.profiles add column if not exists removed_by uuid;

create or replace function public.remove_person(p_id uuid, p_restore boolean default false) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'owner') then
    raise exception 'Only owners can remove people.';
  end if;
  if p_id = auth.uid() then raise exception 'You can''t remove yourself.'; end if;
  if not exists (select 1 from public.profiles where id = p_id) then raise exception 'That person isn''t in the portal.'; end if;

  if p_restore then
    update public.profiles set removed_at = null, removed_by = null where id = p_id;
    update auth.users set banned_until = null where id = p_id;
  else
    update public.profiles set removed_at = now(), removed_by = auth.uid() where id = p_id;
    update auth.users set banned_until = 'infinity' where id = p_id;   -- can't sign in
    delete from auth.refresh_tokens where user_id = p_id::text;      -- signed out everywhere
    delete from auth.sessions where user_id = p_id;
  end if;
end $$;
revoke all on function public.remove_person(uuid, boolean) from public;
grant execute on function public.remove_person(uuid, boolean) to authenticated;

-- A removed person has no role, so any sign-in token they still hold opens nothing
create or replace function public.dl_role() returns text language sql stable security definer set search_path = public as
  $$ select role from public.profiles where id = auth.uid() and removed_at is null $$;
