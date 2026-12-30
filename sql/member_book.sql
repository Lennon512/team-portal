-- Members > My members (PREVIEW: only Lennon can see or use it).
-- Every client has an owner. Staff see their own members, can grab anyone who needs an owner or has fallen off, and can't give
-- someone up or take someone else's; managers and owners can change any owner.
-- Nothing here changes the other Members tabs. Current "Assigned to" names are copied in once as the starting owners.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again.
-- Needs sql/cancels.sql and sql/positions.sql first.

-- Who can use features that are still being tried out. A row with no user_id means everyone.
create table if not exists public.feature_preview (feature text not null, user_id uuid references public.profiles(id) on delete cascade, unique (feature, user_id));
alter table public.feature_preview enable row level security;   -- no rules: only the functions below read it
insert into public.feature_preview (feature, user_id) select 'my_members', id from public.profiles where lower(email) = 'lennon@stretch512.com' on conflict do nothing;
create or replace function public.can_use_my_members() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.feature_preview f join public.profiles p on p.id = auth.uid() and p.removed_at is null
                 where f.feature = 'my_members' and (f.user_id is null or f.user_id = p.id)) $$;

-- One row per person who has ever been a client. The ClubReady lists are replaced every morning; this remembers people after
-- they drop off, which is what makes the win-back list possible.
do $$ declare t text; begin
  select format_type(atttypid, atttypmod) into t from pg_attribute where attrelid = 'public.locations'::regclass and attname = 'id';
  execute format($f$create table if not exists public.member_book (
    studio_id %s not null references public.locations(id) on delete cascade,
    club_id bigint not null,
    name text,
    last_visit date,        -- latest visit we've ever seen
    billing_on date,        -- last day they had a membership
    cancelled_on date,
    signed_on date,
    owner_id uuid references public.profiles(id) on delete set null,
    owned_at timestamptz,   -- when this owner took them (empty = copied from the old Assigned to)
    owned_by uuid references public.profiles(id) on delete set null,   -- who made that change
    labels text[] not null default '{}',
    primary key (studio_id, club_id))$f$, t);
end $$;
alter table public.member_book enable row level security;
drop policy if exists member_book_read on public.member_book;
create policy member_book_read on public.member_book for select to authenticated
  using (public.can_use_my_members() and (public.dl_role() = 'owner' or studio_id::text = any(public.dl_locations())));
-- No write rules: changes only go through the functions below.
revoke insert, update, delete on public.member_book from anon, authenticated;
grant select on public.member_book to authenticated;

-- Keep it filled in whenever the morning bot (or a hand upload) saves new ClubReady lists.
-- Any problem here is ignored on purpose, so it can never stop the import.
create or replace function public.member_book_fill() returns trigger language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'America/Chicago')::date;
begin
  begin
    if tg_table_name = 'member_snapshot' then
      -- Skip people who are only "in the system": no membership, never came in, nothing booked
      if new.grp in ('member', 'check') or new.last_session is not null or (coalesce(new.credits, 0) > 0 and new.next_booking is not null) then
        insert into public.member_book as b (studio_id, club_id, name, last_visit, billing_on, signed_on)
        values (new.studio_id, new.club_id, new.name, new.last_session, case when new.grp in ('member', 'check') then d end, new.signed_on)
        on conflict (studio_id, club_id) do update set name = coalesce(excluded.name, b.name), last_visit = greatest(b.last_visit, excluded.last_visit),
          billing_on = greatest(b.billing_on, excluded.billing_on), signed_on = greatest(b.signed_on, excluded.signed_on);
      end if;
    elsif tg_table_name = 'cancel_snapshot' then
      insert into public.member_book as b (studio_id, club_id, name, last_visit, cancelled_on)
      values (new.studio_id, new.club_id, new.name, new.last_visit, case when new.kind = 'cancelled' then new.event_on end)
      on conflict (studio_id, club_id) do update set name = coalesce(excluded.name, b.name), last_visit = greatest(b.last_visit, excluded.last_visit), cancelled_on = greatest(b.cancelled_on, excluded.cancelled_on);
    else
      insert into public.member_book as b (studio_id, club_id, name, signed_on) values (new.studio_id, new.club_id, new.name, new.signed_on)
      on conflict (studio_id, club_id) do update set name = coalesce(excluded.name, b.name), signed_on = greatest(b.signed_on, excluded.signed_on);
    end if;
  exception when others then raise warning 'member_book: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists member_book_fill on public.member_snapshot;
create trigger member_book_fill after insert or update on public.member_snapshot for each row execute function public.member_book_fill();
drop trigger if exists member_book_fill on public.cancel_snapshot;
create trigger member_book_fill after insert or update on public.cancel_snapshot for each row execute function public.member_book_fill();
drop trigger if exists member_book_fill on public.new_member_snapshot;
create trigger member_book_fill after insert or update on public.new_member_snapshot for each row execute function public.member_book_fill();

-- Start with everyone in today's lists
insert into public.member_book as b (studio_id, club_id, name, last_visit, billing_on, signed_on)
  select studio_id, club_id, name, last_session, case when grp in ('member', 'check') then (now() at time zone 'America/Chicago')::date end, signed_on from public.member_snapshot
  where grp in ('member', 'check') or last_session is not null or (coalesce(credits, 0) > 0 and next_booking is not null)
  on conflict (studio_id, club_id) do update set last_visit = greatest(b.last_visit, excluded.last_visit), billing_on = greatest(b.billing_on, excluded.billing_on), signed_on = greatest(b.signed_on, excluded.signed_on);
insert into public.member_book as b (studio_id, club_id, name, last_visit, cancelled_on)
  select studio_id, club_id, name, last_visit, case when kind = 'cancelled' then event_on end from public.cancel_snapshot
  on conflict (studio_id, club_id) do update set last_visit = greatest(b.last_visit, excluded.last_visit), cancelled_on = greatest(b.cancelled_on, excluded.cancelled_on);
insert into public.member_book as b (studio_id, club_id, name, signed_on) select studio_id, club_id, name, signed_on from public.new_member_snapshot
  on conflict (studio_id, club_id) do update set signed_on = greatest(b.signed_on, excluded.signed_on);
-- ...and the owners already picked with "Assigned to"
update public.member_book b set owner_id = n.assigned_to from public.member_notes n
  where n.studio_id = b.studio_id and n.club_id = b.club_id and n.assigned_to is not null and b.owner_id is null and b.owned_at is null and b.owned_by is null;

-- Who can own members at a studio: everyone who works there, except the business owners
create or replace function public.member_staff(sid text) returns table (id uuid, full_name text) language sql stable security definer set search_path = public as $$
  select p.id, p.full_name from public.profiles p
  where public.can_use_my_members() and (public.dl_role() = 'owner' or sid = any(public.dl_locations()))
    and p.removed_at is null and p.role <> 'owner' and coalesce(p.full_name, '') !~* '\mbot\M'
    and (p.location_id::text = sid or sid = any(coalesce(p.extra_locations, '{}'::text[])))
  order by p.full_name $$;
-- Fallen off: no membership, nothing booked, and no visit, membership, cancel, signup or new owner in the last 90 days
create or replace function public.member_fallen(b public.member_book) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(greatest(b.last_visit, b.billing_on, b.cancelled_on, b.signed_on, (b.owned_at at time zone 'America/Chicago')::date), date '1900-01-01') < (now() at time zone 'America/Chicago')::date - 90
    and not exists (select 1 from public.member_snapshot s where s.studio_id = b.studio_id and s.club_id = b.club_id
                    and (s.grp in ('member', 'check') or s.next_booking >= (now() at time zone 'America/Chicago')::date)) $$;

-- Grab someone: only if nobody owns them, their owner no longer works at the studio, or they've fallen off
create or replace function public.claim_member(sid text, cid bigint) returns void language plpgsql security definer set search_path = public as $$
declare b public.member_book;
begin
  if not public.can_use_my_members() or not (sid = any(public.dl_locations())) then raise exception 'You can only grab members at your own studio.'; end if;
  select * into b from public.member_book where studio_id::text = sid and club_id = cid for update;
  if not found then raise exception 'That member isn''t on the list anymore.'; end if;
  if b.owner_id = auth.uid() and not public.member_fallen(b) then return; end if;
  if b.owner_id is not null and not public.member_fallen(b) and exists (select 1 from public.member_staff(sid) m where m.id = b.owner_id) then
    raise exception 'Someone already has this member. A manager can change it.'; end if;
  update public.member_book set owner_id = auth.uid(), owned_at = now(), owned_by = auth.uid() where studio_id = b.studio_id and club_id = cid;
end $$;
-- Managers and owners: give one or many members to someone (or to nobody)
create or replace function public.assign_members(sid text, cids bigint[], who uuid) returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.can_use_my_members() or not (public.dl_role() = 'owner' or (public.dl_role() = 'manager' and sid = any(public.dl_locations()))) then raise exception 'Only managers can change who owns a member.'; end if;
  if who is not null and not exists (select 1 from public.member_staff(sid) m where m.id = who) then raise exception 'That person doesn''t work at this studio.'; end if;
  update public.member_book set owner_id = who, owned_at = case when who is null then null else now() end, owned_by = auth.uid() where studio_id::text = sid and club_id = any(cids);
  get diagnostics n = row_count; return n;
end $$;
-- Labels: the member's owner, or a manager
create or replace function public.set_member_labels(sid text, cid bigint, tags text[]) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_use_my_members() or not (public.dl_role() = 'owner' or sid = any(public.dl_locations())) then raise exception 'You can only label members at your own studio.'; end if;
  update public.member_book set labels = coalesce((select array_agg(distinct left(trim(x), 24)) from unnest(tags[1:8]) x where trim(x) <> ''), '{}')
    where studio_id::text = sid and club_id = cid and (public.dl_role() in ('owner', 'manager') or owner_id = auth.uid());
  if not found then raise exception 'Only this member''s owner or a manager can change labels.'; end if;
end $$;
do $$ declare f text; begin
  foreach f in array array['can_use_my_members()', 'member_staff(text)', 'claim_member(text, bigint)', 'assign_members(text, bigint[], uuid)', 'set_member_labels(text, bigint, text[])', 'member_fallen(public.member_book)', 'member_book_fill()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    if f not like 'member_f%' and f not like 'member_book%' then execute format('grant execute on function public.%s to authenticated', f); end if;
  end loop; end $$;

select (select count(*) from public.member_book) as members_saved, (select count(*) from public.member_book where owner_id is not null) as already_have_an_owner,
  (select string_agg(coalesce(p.full_name, 'everyone'), ', ') from public.feature_preview f left join public.profiles p on p.id = f.user_id where f.feature = 'my_members') as who_can_see_it;
