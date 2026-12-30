-- Members > My members: "Contacted today" and "Retested today" (PREVIEW, same people as the rest of My members).
-- ClubReady can't track retests, so the portal remembers the date of each member's last one.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again. Needs sql/member_book.sql first.
alter table public.member_book add column if not exists touched_on date;   -- last time someone clicked Contacted
alter table public.member_book add column if not exists retest_on date;    -- last retest
-- The member's owner, or a manager or owner. Only the fields in p are changed: {"contacted": true/false, "retest_on": "2026-12-30" or ""}
create or replace function public.member_update(sid text, cid bigint, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'America/Chicago')::date; r date;
begin
  if not public.can_use_my_members() or not (public.dl_role() = 'owner' or sid = any(public.dl_locations())) then raise exception 'You can only change members at your own studio.'; end if;
  if p ? 'retest_on' then
    r := nullif(p->>'retest_on', '')::date;
    if r > d then raise exception 'A retest can''t be in the future.'; end if;
  end if;
  update public.member_book set
    touched_on = case when p->>'contacted' = 'true' then d when p->>'contacted' = 'false' then null else touched_on end,
    retest_on = case when p ? 'retest_on' then r else retest_on end
  where studio_id::text = sid and club_id = cid and (public.dl_role() in ('owner', 'manager') or owner_id = auth.uid());
  if not found then raise exception 'Only this member''s owner or a manager can do that.'; end if;
end $$;
revoke all on function public.member_update(text, bigint, jsonb) from public, anon;
grant execute on function public.member_update(text, bigint, jsonb) to authenticated;
select 'Contacted and Retested buttons are ready' as result;
