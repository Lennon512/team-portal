-- Supplies: choose which studios carry each item (for example, coffee only at Georgetown).
-- Empty = every studio carries it (how it works today). Safe to run more than once.
-- Run in Supabase: SQL Editor -> New query -> paste -> Run.
alter table public.supply_items add column if not exists studios text[];
select 'Supplies can now be limited to certain studios' as done;
