-- Hide removed people from the Team page, birthdays and pick lists for everyone (owners already see them hidden without this).
-- Only tells the portal WHO was removed, by id. The team list itself is unchanged, because payroll and past time off still match names from it.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again. Needs sql/remove_person.sql first.
create or replace function public.removed_people() returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.profiles
  where removed_at is not null and exists (select 1 from public.profiles me where me.id = auth.uid() and me.removed_at is null) $$;
revoke all on function public.removed_people() from public, anon;
grant execute on function public.removed_people() to authenticated;
-- Shows who is hidden now
select full_name as hidden_from_team, removed_at::date as removed_on from public.profiles where removed_at is not null order by removed_at desc;
