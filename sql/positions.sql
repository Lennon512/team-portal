-- One "Position" per person decides everything: what data they can see and which pages they get.
--   Owner         everything
--   Regional      every studio; Socials, Time off, Team, Studio, Supplies, Library, Calendar, Performance, Members, Tasks
--   Studio Lead   their studio(s); Socials, Time off, Studio, Team, Supplies, Library, Performance, Members, Tasks
--   Practitioner  their studio(s); same pages as Studio Lead
--   Sales         their studio(s); same pages as Studio Lead
-- Behind the scenes a position still sets profiles.role (owner / manager / staff) so every existing rule keeps working:
--   owner -> owner, regional + lead -> manager, practitioner + sales -> staff. Regional also gets every studio.
-- Each position's pages can still be ticked on the People page (Page access). Only owners can change someone's position.
-- Existing people: owners -> Owner, managers -> Studio Lead, staff -> Practitioner. Change anyone who should be Regional or Sales.
-- Safe to run more than once. Run in Supabase: SQL Editor -> New query -> paste -> Run.

alter table public.profiles add column if not exists position text;
alter table public.page_groups add column if not exists position text;
create unique index if not exists page_groups_position on public.page_groups (position) where position is not null;

-- One page group per position (pages only set the first time, so your ticks are kept on re-runs)
do $$
declare
  t text := (select data_type from information_schema.columns where table_schema = 'public' and table_name = 'page_groups' and column_name = 'pages');
  g record;
begin
  for g in select * from (values
      ('regional', 'Regional', array['socials','timeoff','team','studio','supplies','library','calendar','performance','members','tasks']),
      ('lead', 'Studio Lead', array['socials','timeoff','studio','team','supplies','library','performance','members','tasks']),
      ('practitioner', 'Practitioner', array['socials','timeoff','studio','team','supplies','library','performance','members','tasks']),
      ('sales', 'Sales', array['socials','timeoff','studio','team','supplies','library','performance','members','tasks'])) v(pos, nm, pg) loop
    if not exists (select 1 from public.page_groups where position = g.pos) then
      if exists (select 1 from public.page_groups where lower(name) = lower(g.nm) and position is null) then
        update public.page_groups set position = g.pos where lower(name) = lower(g.nm) and position is null;
      elsif t = 'jsonb' or t = 'json' then
        execute format('insert into public.page_groups (name, pages, position) values ($1, to_jsonb($2)::%s, $3)', t) using g.nm, g.pg, g.pos;
      else
        insert into public.page_groups (name, pages, position) values (g.nm, g.pg, g.pos);
      end if;
    end if;
  end loop;
end $$;

-- Position drives role and pages; only owners can change it
create or replace function public.profiles_position() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.position is null or new.position not in ('owner', 'regional', 'lead', 'practitioner', 'sales') then
    new.position := case when new.role = 'owner' then 'owner' when new.role = 'manager' then 'lead' else 'practitioner' end;
  end if;
  if tg_op = 'UPDATE' and auth.uid() is not null and (new.position is distinct from old.position or new.role is distinct from old.role)
     and not exists (select 1 from public.profiles where id = auth.uid() and role = 'owner') then
    raise exception 'Only owners can change someone''s position.';
  end if;
  new.role := case new.position when 'owner' then 'owner' when 'regional' then 'manager' when 'lead' then 'manager' else 'staff' end;
  new.page_group := case when new.position = 'owner' then null else (select id from public.page_groups where position = new.position) end;
  return new;
end $$;
drop trigger if exists profiles_position on public.profiles;
create trigger profiles_position before insert or update on public.profiles for each row execute function public.profiles_position();

-- Put everyone on a position (the trigger fills in the rest)
update public.profiles set position = case when role = 'owner' then 'owner' when role = 'manager' then 'lead' else 'practitioner' end
where position is null;

-- The old groups (Staff, Leads, Leadership) are no longer used
delete from public.page_groups g where g.position is null and not exists (select 1 from public.profiles p where p.page_group = g.id);

-- Regional: every studio
create or replace function public.dl_locations() returns text[] language sql stable security definer set search_path = public as $$
  select case when p.position = 'regional' then (select coalesce(array_agg(l.id::text), '{}') from public.locations l)
              else array_remove(array[p.location_id::text] || coalesce(p.extra_locations, '{}'::text[]), null) end
  from public.profiles p where p.id = auth.uid()
$$;

-- Socials: anyone whose position has the Socials page
do $$ declare t text; begin
  foreach t in array array['social_accounts', 'social_daily', 'social_posts', 'social_inbox'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists %I on public.%I', t || '_read', t);
      execute format($p$create policy %I on public.%I for select to authenticated using (public.dl_role() = 'owner' or public.has_page('socials'))$p$, t || '_read', t);
    end if;
  end loop;
end $$;

select p.full_name, p.position, p.role, g.name as pages_from from public.profiles p left join public.page_groups g on g.id = p.page_group
where p.removed_at is null order by p.position, p.full_name;
