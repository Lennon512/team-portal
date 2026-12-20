-- Team overview: a shared task (same shared_key in two or more of someone's task sets, see task_shared.sql) counts once
-- in the day's "x of y done", matching what the person sees on their own Tasks page. The monthly % is unchanged
-- (every copy is checked together, so it comes out the same).
-- Needs task_schedules.sql, task_numbers.sql and task_shared.sql to have been run first. Safe to run more than once.
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.

create or replace function public.task_scores(p_month date, p_day date, p_today date)
returns table (user_id uuid, total int, done_day int, daily_n int, daily_done int, weekly_n int, weekly_done int,
               monthly_n int, monthly_done int, slots int, done_slots int, pct int)
language sql stable security definer set search_path = public as $$
with me as (
  select id, role, location_id from profiles where id = auth.uid() and coalesce(full_name, '') !~* '\mbot\M'),
b as (
  select date_trunc('month', p_month)::date as ms, (date_trunc('month', p_month) + interval '1 month - 1 day')::date as me_),
cut as (  -- score counts days up to and including c
  select ms, me_, case when p_today between ms and me_ then p_today - 1 when me_ < p_today then me_ else ms - 1 end as c from b),
win as (  -- check-offs we need to look at
  select least(cut.ms - 6, date_trunc('week', p_day)::date, date_trunc('month', p_day)::date) as f,
         greatest(cut.me_, date_trunc('week', p_day)::date + 6, p_day) as t from cut),
people as (
  select p.id from profiles p cross join me
  where me.role = 'owner' or p.id = me.id or (me.role = 'manager' and p.location_id = me.location_id)),
asg as (
  select distinct pp.user_id, t.id as tid, coalesce(t.frequency, 'daily') as f,
         case when t.kind = 'number' then null else t.shared_key end as sk, t.position_id as pid
  from profile_positions pp join task_templates t on t.position_id = pp.position_id and t.active
  join people on people.id = pp.user_id),
unit as (  -- a shared task in two or more of someone's sets counts once for the picked day (one unit)
  select a.*, case when a.sk is not null
    and (select count(distinct a2.pid) from asg a2 where a2.user_id = a.user_id and a2.sk = a.sk) > 1
    then 'k:' || a.sk else 't:' || a.tid::text end as u
  from asg a),
chk as (
  select distinct k.user_id, k.template_id, k.check_date
  from task_checks k join people on people.id = k.user_id cross join win
  where k.check_date between win.f and win.t),
off as (  -- days that don't count: approved time off, plus days outside someone's usual work days
  select r.user_id, d::date as d
  from time_off_requests r join people on people.id = r.user_id cross join cut
  cross join lateral generate_series(greatest(r.start_date, cut.ms - 6), least(r.end_date, cut.me_), interval '1 day') d
  where r.status = 'approved' and coalesce(r.shift_type, 'full') <> 'partial'
  union
  select ws.user_id, d::date
  from work_schedules ws join people on people.id = ws.user_id cross join cut
  cross join lateral generate_series(cut.ms - 6, cut.me_, interval '1 day') d
  where not (extract(isodow from d)::int = any (ws.days))),
days as (select d::date as d from cut cross join lateral generate_series(cut.ms, cut.c, interval '1 day') d),
weeks as (
  select w::date as w from cut cross join lateral generate_series(date_trunc('week', cut.ms)::date, cut.c, interval '1 week') w
  where (w::date + 6) between cut.ms and cut.c),
ds as (  -- daily: one slot per task per working day
  select a.user_id, count(*) as slots,
         count(*) filter (where exists (select 1 from chk k where k.user_id = a.user_id and k.template_id = a.tid and k.check_date = dd.d)) as done
  from asg a cross join days dd
  where a.f = 'daily' and not exists (select 1 from off o where o.user_id = a.user_id and o.d = dd.d)
  group by a.user_id),
wsc as (  -- weekly: one slot per task per finished week, unless off the whole week
  select a.user_id, count(*) as slots,
         count(*) filter (where exists (select 1 from chk k where k.user_id = a.user_id and k.template_id = a.tid and k.check_date between wk.w and wk.w + 6)) as done
  from asg a cross join weeks wk
  where a.f = 'weekly' and (select count(*) from off o where o.user_id = a.user_id and o.d between wk.w and wk.w + 6) < 7
  group by a.user_id),
msc as (  -- monthly: one slot per task once the month is over, unless off the whole month
  select a.user_id, count(*) as slots,
         count(*) filter (where exists (select 1 from chk k where k.user_id = a.user_id and k.template_id = a.tid and k.check_date between cut.ms and cut.me_)) as done
  from asg a cross join cut
  where a.f = 'monthly' and cut.c = cut.me_
    and (select count(*) from off o where o.user_id = a.user_id and o.d between cut.ms and cut.me_) < (cut.me_ - cut.ms + 1)
  group by a.user_id),
uc as (  -- each unit on the picked day: done once every copy is done (daily that day, weekly that week, monthly that month)
  select a.user_id, a.u, min(a.f) as f,
    bool_and(exists (select 1 from chk k where k.user_id = a.user_id and k.template_id = a.tid and k.check_date between
      case a.f when 'weekly' then date_trunc('week', p_day)::date when 'monthly' then date_trunc('month', p_day)::date else p_day end
      and case a.f when 'weekly' then date_trunc('week', p_day)::date + 6 when 'monthly' then (date_trunc('month', p_day) + interval '1 month - 1 day')::date else p_day end)) as d
  from unit a group by a.user_id, a.u),
dayc as (
  select user_id, count(*) as total,
    count(*) filter (where f = 'daily') as dn, count(*) filter (where f = 'weekly') as wn, count(*) filter (where f = 'monthly') as mn,
    count(*) filter (where f = 'daily' and d) as dd, count(*) filter (where f = 'weekly' and d) as wd, count(*) filter (where f = 'monthly' and d) as md
  from uc group by user_id)
select pe.id,
  coalesce(dc.total, 0)::int, coalesce(dc.dd + dc.wd + dc.md, 0)::int,
  coalesce(dc.dn, 0)::int, coalesce(dc.dd, 0)::int, coalesce(dc.wn, 0)::int, coalesce(dc.wd, 0)::int, coalesce(dc.mn, 0)::int, coalesce(dc.md, 0)::int,
  (coalesce(ds.slots, 0) + coalesce(wsc.slots, 0) + coalesce(msc.slots, 0))::int,
  (coalesce(ds.done, 0) + coalesce(wsc.done, 0) + coalesce(msc.done, 0))::int,
  case when coalesce(ds.slots, 0) + coalesce(wsc.slots, 0) + coalesce(msc.slots, 0) > 0
    then round(100.0 * (coalesce(ds.done, 0) + coalesce(wsc.done, 0) + coalesce(msc.done, 0))
               / (coalesce(ds.slots, 0) + coalesce(wsc.slots, 0) + coalesce(msc.slots, 0)))::int end
from people pe
left join dayc dc on dc.user_id = pe.id
left join ds on ds.user_id = pe.id
left join wsc on wsc.user_id = pe.id
left join msc on msc.user_id = pe.id
$$;
grant execute on function public.task_scores(date, date, date) to authenticated;
