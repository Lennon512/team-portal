-- Socials page: Instagram and Facebook stats and unread DMs (Stretch Zone Austin first; locations and TikTok later).
-- Filled by the social-sync Edge Function (supabase/functions/social-sync), which the page calls when the numbers are
-- more than 30 minutes old. Owners and managers can read it; only the function writes it.
--  * social_accounts: one row per account (platform + its id), with today's follower count
--  * social_daily:    one row per account per day: followers gained, reach, views, profile views, interactions
--  * social_posts:    every recent post with likes, comments, shares, saves, views, reach
--  * social_inbox:    unread DM conversations per account, from the last check
-- Safe to run more than once. Run in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.social_accounts (
  id text primary key,                 -- 'ig:<id>' or 'fb:<page id>'
  platform text not null,              -- instagram | facebook
  name text, handle text, picture text,
  followers integer, posts integer,
  synced_at timestamptz);

create table if not exists public.social_daily (
  account_id text not null references public.social_accounts(id) on delete cascade,
  day date not null,
  followers integer,        -- total at the end of the day (as far as it's known)
  new_followers integer,    -- gained that day
  reach integer, views integer, profile_views integer, interactions integer,
  primary key (account_id, day));

create table if not exists public.social_posts (
  account_id text not null references public.social_accounts(id) on delete cascade,
  post_id text not null,
  posted_at timestamptz, kind text, caption text, permalink text, thumb text,
  likes integer, comments integer, shares integer, saves integer, views integer, reach integer, interactions integer,
  updated_at timestamptz default now(),
  primary key (account_id, post_id));
create index if not exists social_posts_when on public.social_posts (posted_at desc);

create table if not exists public.social_inbox (
  account_id text primary key references public.social_accounts(id) on delete cascade,
  unread_threads integer, unread_messages integer, latest_at timestamptz, inbox_url text, error text,
  checked_at timestamptz default now());

do $$ declare t text; begin
  foreach t in array array['social_accounts', 'social_daily', 'social_posts', 'social_inbox'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format($p$create policy %I on public.%I for select to authenticated using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role in ('owner', 'manager')))$p$, t || '_read', t);
  end loop;
end $$;

select 'Socials tables are ready' as done;
