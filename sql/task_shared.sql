-- Tasks page update (Dec 2026):
--  * Shared tasks: the same task in more than one task set (e.g. "Check Slack" in Studio Lead, Sales and Practitioner)
--    gets the same shared_key. Someone with more than one of those sets sees it once, and one check covers every copy.
--    Owners can change these later in Tasks > Manage task sets (the "Shared" picker next to each task).
--  * Renames the "Lead" task set to "Studio Lead".
--  * session_open: how many of each day's sessions are still open in ClubReady (never logged off), and whose.
--    Filled when the Booking Events Log is imported (the morning bot does this), shown on the Studio Lead task
--    "Ensure all sessions from yesterday were properly logged off".
-- Safe to run more than once. Run in Supabase: SQL Editor -> New query -> paste -> Run.

alter table public.task_templates add column if not exists shared_key text;

-- Starting matches, only for tasks that aren't marked yet (so changes made in Manage task sets are kept)
update public.task_templates set shared_key = 'slack'     where shared_key is null and title ilike '%slack%';
update public.task_templates set shared_key = 'outlook'   where shared_key is null and title ilike '%outlook%';
update public.task_templates set shared_key = 'voicemail' where shared_key is null and title ilike '%voicemail%';
update public.task_templates set shared_key = 'kpis'      where shared_key is null and title ~* '\mkpis?\M';
update public.task_templates set shared_key = 'renewals'  where shared_key is null and title ilike '%renewal opportunit%';

update public.positions set name = 'Studio Lead' where lower(trim(name)) = 'lead';

do $$
declare t text;  -- same type as locations.id (uuid or text)
begin
  select format_type(atttypid, atttypmod) into t from pg_attribute where attrelid = 'public.locations'::regclass and attname = 'id';
  execute format($f$create table if not exists public.session_open (
    studio_id %s not null references public.locations(id) on delete cascade,
    day date not null,
    n integer not null default 0,     -- sessions that day still open (not completed, no-show or cancelled)
    list jsonb,                       -- up to 40 of them: [{who, at, what}]
    updated_at timestamptz not null default now(),
    primary key (studio_id, day))$f$, t);
end $$;

-- Everyone can read it (it's on the task list); owners write any studio, managers their own (same as the Daily log)
alter table public.session_open enable row level security;
drop policy if exists session_open_read on public.session_open;
create policy session_open_read on public.session_open for select to authenticated using (true);
drop policy if exists session_open_write on public.session_open;
create policy session_open_write on public.session_open for all to authenticated
  using (public.dl_role() = 'owner' or (public.dl_role() = 'manager' and studio_id::text = public.dl_location()))
  with check (public.dl_role() = 'owner' or (public.dl_role() = 'manager' and studio_id::text = public.dl_location()));

select 'Shared tasks, Studio Lead and open sessions are ready' as done;
