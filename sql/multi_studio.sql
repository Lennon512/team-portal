-- Staff who work at more than one studio (e.g. Gavin: Georgetown + Lakeway, Brynn: Georgetown + Round Rock).
--  * profiles.extra_locations: the other studios someone works at (their home studio stays profiles.location_id).
--    Set on the People page ("Also works at"). Only owners can change it (a trigger enforces it).
--  * dl_locations(): home studio + extra studios of whoever is signed in.
--  * Every data rule that said "your studio" (studio_id = dl_location()) now means "any of your studios":
--    Members, leads, cancellations, daily numbers and the rest. The loop below finds and updates them all.
--  * Left on the home studio on purpose: time-off approval and training sign-off (the home studio lead),
--    and pay / reviews / discipline (Leadership).
-- Safe to run more than once. Run in Supabase: SQL Editor -> New query -> paste -> Run.

alter table public.profiles add column if not exists extra_locations text[] not null default '{}';

create or replace function public.dl_locations() returns text[] language sql stable security definer set search_path = public as
  $$ select array_remove(array[location_id::text] || coalesce(extra_locations, '{}'::text[]), null) from public.profiles where id = auth.uid() $$;
grant execute on function public.dl_locations() to authenticated;

-- Only owners (or the database itself) can change someone's studios or role
create or replace function public.profiles_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not exists (select 1 from public.profiles where id = auth.uid() and role = 'owner') then
    if new.extra_locations is distinct from old.extra_locations then raise exception 'Only owners can change which studios someone works at.'; end if;
  end if;
  new.extra_locations := array(select distinct x from unnest(coalesce(new.extra_locations, '{}'::text[])) x where x is not null and x is distinct from new.location_id::text);
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles for each row execute function public.profiles_guard();

-- "Your studio" -> "any of your studios" in every rule that uses dl_location()
do $$
declare p record; q text; c text; n int := 0;
begin
  for p in select schemaname, tablename, policyname, qual, with_check from pg_policies
           where schemaname = 'public' and (qual ~ 'dl_location\(\)' or with_check ~ 'dl_location\(\)') loop
    q := regexp_replace(p.qual, '=\s*(public\.)?dl_location\(\)', '= ANY (public.dl_locations())', 'g');
    c := regexp_replace(p.with_check, '=\s*(public\.)?dl_location\(\)', '= ANY (public.dl_locations())', 'g');
    if q is not null then execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, q); end if;
    if c is not null then execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, c); end if;
    n := n + 1;
  end loop;
  raise notice 'Updated % rules', n;
end $$;

-- What changed, and any other studio rules worth a look (these weren't changed)
select 'updated' as status, tablename, policyname from pg_policies where schemaname = 'public' and (qual ~ 'dl_locations\(\)' or with_check ~ 'dl_locations\(\)')
union all
select 'not changed (home studio only)', tablename, policyname from pg_policies where schemaname = 'public' and (qual ~ 'location_id' or with_check ~ 'location_id') and not (coalesce(qual, '') ~ 'dl_locations\(\)' or coalesce(with_check, '') ~ 'dl_locations\(\)')
order by 1, 2, 3;
