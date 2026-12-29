-- Studio average utilization for My performance ("48%, studio average 52%").
-- Staff can only read their own hours, so this returns just one number for a studio: time stretching out of time clocked in.
-- Staff can ask about their own studio only; owners and managers any studio. Needs at least 3 people with hours, so the
-- average can't be used to work out one coworker's number.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again.
create or replace function public.studio_util(sid text, d1 date, d2 date) returns numeric
language sql stable security definer set search_path = public as $$
  with r as (
    select lower(trim(s.staff_name)) as who,
      coalesce(s.clock_minutes::numeric, (select nullif(regexp_replace(e.value, '[^0-9.]', '', 'g'), '')::numeric from jsonb_each_text(coalesce(s.data, '{}'::jsonb)) e where e.key ~* '^\s*clocked\s*in\s*minutes\s*$' limit 1)) as clock,
      (select nullif(regexp_replace(e.value, '[^0-9.]', '', 'g'), '')::numeric from jsonb_each_text(coalesce(s.data, '{}'::jsonb)) e where e.key ~* '^\s*services\s*provided\s*minutes\s*$' limit 1) as svc
    from public.staff_daily s
    where s.studio_id::text = sid and s.day between d1 and d2
      and (public.dl_role() in ('owner', 'manager')
        or exists (select 1 from public.profiles p where p.id = auth.uid() and p.removed_at is null and p.location_id::text = sid))
  )
  select case when count(distinct who) filter (where clock > 0) >= 3 then round(sum(coalesce(svc, 0)) / nullif(sum(clock), 0), 4) end from r;
$$;
revoke all on function public.studio_util(text, date, date) from public, anon;
grant execute on function public.studio_util(text, date, date) to authenticated;
