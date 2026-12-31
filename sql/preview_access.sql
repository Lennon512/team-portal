-- Let one more person try the new portal (My members, Sales pipeline and the new My page). Everyone else keeps the portal they have.
-- They get "See the new portal" in their account menu, as themselves, for their own studio only.
-- Change the name below to add someone else. To take it away, set give_access to false.
-- Run in Supabase: SQL Editor > New query > paste > Run. Safe to run again. Needs sql/member_book.sql first.
do $$
declare
  person text := 'Tyler Melancon';
  give_access boolean := true;
  who uuid; n int;
begin
  select count(*), min(id::text)::uuid into n, who from public.profiles where removed_at is null and lower(trim(full_name)) = lower(trim(person));
  if n = 0 then raise exception 'Nobody named "%" is in the portal. Check the spelling on the People page.', person; end if;
  if n > 1 then raise exception '% people are named "%", so nothing was changed.', n, person; end if;
  if give_access then insert into public.feature_preview (feature, user_id) values ('my_members', who) on conflict do nothing;
  else delete from public.feature_preview where feature = 'my_members' and user_id = who; end if;
end $$;
-- Everyone who can see the new portal now
select coalesce(p.full_name, 'EVERYONE') as can_see_new_portal, p.role from public.feature_preview f left join public.profiles p on p.id = f.user_id where f.feature = 'my_members' order by 1;
