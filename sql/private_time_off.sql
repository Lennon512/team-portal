-- Private time off: Lennon's time off and requests are seen only by Lennon, Kevin and Logan.
-- Nobody else sees them anywhere: the Time off page, the calendar, the team page's "Out" badges, the home page.
--  * profiles.private_time_off:      this person's time off is private
--  * profiles.sees_private_time_off: this person can still see private time off
--  Only owners can change either (a trigger enforces it). To add someone later:
--    update profiles set private_time_off = true where full_name ilike 'name%';        (hide theirs)
--    update profiles set sees_private_time_off = true where full_name ilike 'name%';   (let them see private ones)
-- Works alongside the existing time-off rules (an extra rule every read must also pass). Safe to run more than once.
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.

alter table public.profiles add column if not exists private_time_off boolean not null default false;
alter table public.profiles add column if not exists sees_private_time_off boolean not null default false;

create or replace function public.profiles_guard_tof() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and (new.private_time_off is distinct from old.private_time_off or new.sees_private_time_off is distinct from old.sees_private_time_off)
     and not exists (select 1 from public.profiles where id = auth.uid() and role = 'owner') then
    raise exception 'Only owners can change who sees private time off.';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_tof on public.profiles;
create trigger profiles_guard_tof before update on public.profiles for each row execute function public.profiles_guard_tof();

-- Can the signed-in person see this person's time off?
create or replace function public.time_off_visible(uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select uid = auth.uid()
      or not coalesce((select private_time_off from public.profiles where id = uid), false)
      or coalesce((select sees_private_time_off from public.profiles where id = auth.uid()), false)
$$;
grant execute on function public.time_off_visible(uuid) to authenticated;

-- 1) The time-off requests themselves
drop policy if exists time_off_private_read on public.time_off_requests;
create policy time_off_private_read on public.time_off_requests as restrictive for select to authenticated using (public.time_off_visible(user_id));

-- 2) The calendar view behind the team page badges and the calendar: wrap it with the same check.
--    One block, so it either fully happens or nothing changes (the view is never left missing).
do $$
begin
  if exists (select 1 from pg_views where schemaname = 'public' and viewname = 'time_off_calendar')
     and not exists (select 1 from pg_views where schemaname = 'public' and viewname = 'time_off_calendar_all') then
    alter view public.time_off_calendar rename to time_off_calendar_all;
  end if;
  if exists (select 1 from pg_views where schemaname = 'public' and viewname = 'time_off_calendar_all') then
    execute 'create or replace view public.time_off_calendar as select * from public.time_off_calendar_all v where public.time_off_visible(v.user_id)';
    execute 'grant select on public.time_off_calendar to authenticated';
    begin execute 'revoke all on public.time_off_calendar_all from authenticated'; exception when others then null; end;
    begin execute 'revoke all on public.time_off_calendar_all from anon'; exception when others then null; end;
  else
    raise notice 'No time_off_calendar view found; only the requests table was protected.';
  end if;
end $$;

-- Who: Lennon's is private; Kevin and Logan can see it
update public.profiles set private_time_off = true where full_name ilike 'lennon%';
update public.profiles set sees_private_time_off = true where full_name ilike 'kevin wood%' or full_name ilike 'logan bel%';

select full_name,
  case when private_time_off then 'time off is private' else '' end as hidden,
  case when sees_private_time_off then 'can see private time off' else '' end as can_see
from public.profiles where private_time_off or sees_private_time_off order by full_name;
