-- "Update from ClubReady" button on the Members page (supabase/functions/run-bot).
-- bot_requests: each time someone starts an update: which studio and tab, who, when, and when the bot finished.
-- Everyone signed in can see them (so the page can say "Update running, started by Alyssa at 2:14").
-- Only the run-bot function adds them; nobody can add or change them from the portal directly.
-- When the bot finishes a run it writes a bot_runs row (that already happens); a trigger then marks the open
-- requests finished, and the portal reloads the Members page.
-- Needs the bot's setup.sql (bot_runs) to have been run. Safe to run more than once.
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.

do $$
declare t text;  -- same type as locations.id (uuid or text)
begin
  select format_type(atttypid, atttypmod) into t from pg_attribute where attrelid = 'public.locations'::regclass and attname = 'id';
  execute format($f$create table if not exists public.bot_requests (
    id bigint generated always as identity primary key,
    studio_id %s references public.locations(id) on delete cascade,
    studio_name text,
    what text,          -- which Members tab: risk, renew, new, fz, lead, cx, all
    what_label text,
    requested_by uuid references public.profiles(id) on delete set null,
    requested_by_name text,
    requested_at timestamptz not null default now(),
    finished_at timestamptz,
    ok boolean)$f$, t);
end $$;
alter table public.bot_requests add column if not exists what text;
alter table public.bot_requests add column if not exists what_label text;
create index if not exists bot_requests_recent on public.bot_requests (requested_at desc);

alter table public.bot_requests enable row level security;
drop policy if exists bot_requests_read on public.bot_requests;
create policy bot_requests_read on public.bot_requests for select to authenticated using (true);

-- The bot reports back: close every open request that started before this run finished
create or replace function public.bot_requests_done() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.finished_at is not null then
    update public.bot_requests set finished_at = new.finished_at, ok = new.ok
    where finished_at is null and requested_at <= new.finished_at;
  end if;
  return new;
end $$;
drop trigger if exists bot_runs_close_requests on public.bot_runs;
create trigger bot_runs_close_requests after insert on public.bot_runs for each row execute function public.bot_requests_done();

select 'Update button is ready on the database side' as done;
