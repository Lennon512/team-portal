-- Lock past days on task checklists. People can only check things off (or uncheck them) on the day itself, Texas time.
-- After midnight, only a manager of that person's studio or an owner can fix the day. Managers can't change their own past
-- days; an owner does that. Loading, scores and the SQL Editor aren't affected.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again. Needs sql/positions.sql first.
create or replace function public.can_fix_tasks(uid uuid, d date) returns boolean
language sql stable security definer set search_path = public as $$
  select d < (now() at time zone 'America/Chicago')::date and (
    public.dl_role() = 'owner'
    or (public.dl_role() = 'manager' and uid is distinct from auth.uid()
        and exists (select 1 from public.profiles p where p.id = uid and p.location_id::text = any(public.dl_locations()))));
$$;
create or replace function public.can_check_tasks(uid uuid, d date) returns boolean
language sql stable security definer set search_path = public as $$
  select (uid = auth.uid() and d = (now() at time zone 'America/Chicago')::date) or public.can_fix_tasks(uid, d);
$$;
revoke all on function public.can_fix_tasks(uuid, date), public.can_check_tasks(uuid, date) from public, anon;
grant execute on function public.can_fix_tasks(uuid, date), public.can_check_tasks(uuid, date) to authenticated;

-- Managers and owners may change someone's past day
drop policy if exists task_checks_fix on public.task_checks;
create policy task_checks_fix on public.task_checks for all to authenticated
  using (public.can_fix_tasks(user_id, check_date)) with check (public.can_fix_tasks(user_id, check_date));

-- The lock: applies on top of every other rule
drop policy if exists task_checks_lock_ins on public.task_checks;
create policy task_checks_lock_ins on public.task_checks as restrictive for insert to authenticated with check (public.can_check_tasks(user_id, check_date));
drop policy if exists task_checks_lock_upd on public.task_checks;
create policy task_checks_lock_upd on public.task_checks as restrictive for update to authenticated
  using (public.can_check_tasks(user_id, check_date)) with check (public.can_check_tasks(user_id, check_date));
drop policy if exists task_checks_lock_del on public.task_checks;
create policy task_checks_lock_del on public.task_checks as restrictive for delete to authenticated using (public.can_check_tasks(user_id, check_date));

select case when relrowsecurity then 'Past days are locked' else 'NOT locked: row level security is off on task_checks. Send this message to Claude.' end as result
from pg_class where oid = 'public.task_checks'::regclass;
