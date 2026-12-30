-- Members > Sales pipeline, and the 30-day handoff from My members (PREVIEW: only people in feature_preview can see or use it).
-- Practitioners keep someone for 30 days after they cancel or stop coming (90 if they still have credits to use). Then sales gets
-- them as a win-back. Only managers and owners can give a member an owner.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again. Needs sql/member_book.sql first.

-- My members: practitioners can't grab people anymore; managers and owners hand them out
drop function if exists public.claim_member(text, bigint);
drop function if exists public.member_fallen(public.member_book);

-- The staff list now says who is in sales
drop function if exists public.member_staff(text);
create function public.member_staff(sid text) returns table (id uuid, full_name text, pos text) language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.position from public.profiles p
  where public.can_use_my_members() and (public.dl_role() = 'owner' or sid = any(public.dl_locations()))
    and p.removed_at is null and p.role <> 'owner' and coalesce(p.full_name, '') !~* '\mbot\M'
    and (p.location_id::text = sid or sid = any(coalesce(p.extra_locations, '{}'::text[])))
  order by p.full_name $$;

-- What sales adds to a lead or win-back. Stages come from ClubReady; this is only the owner, next step and labels.
do $$ declare t text; begin
  select format_type(atttypid, atttypmod) into t from pg_attribute where attrelid = 'public.locations'::regclass and attname = 'id';
  execute format($f$create table if not exists public.sales_book (
    studio_id %s not null references public.locations(id) on delete cascade,
    club_id bigint not null,
    owner_id uuid references public.profiles(id) on delete set null,
    next_step text,
    next_on date,
    labels text[] not null default '{}',
    touched_on date,                        -- last time someone pressed "Contacted"
    stopped boolean not null default false, -- asked us not to contact them
    updated_by uuid references public.profiles(id) on delete set null,
    updated_at timestamptz not null default now(),
    primary key (studio_id, club_id))$f$, t);
end $$;
alter table public.sales_book enable row level security;
-- Sales, managers and owners (not practitioners)
create or replace function public.can_use_sales(sid text) returns boolean language sql stable security definer set search_path = public as $$
  select public.can_use_my_members() and (public.dl_role() = 'owner' or (sid = any(public.dl_locations())
    and (public.dl_role() = 'manager' or exists (select 1 from public.profiles p where p.id = auth.uid() and p.position = 'sales')))) $$;
drop policy if exists sales_book_read on public.sales_book;
create policy sales_book_read on public.sales_book for select to authenticated using (public.can_use_sales(studio_id::text));
revoke insert, update, delete on public.sales_book from anon, authenticated;   -- changes only go through the functions below
grant select on public.sales_book to authenticated;

-- Managers and owners: give leads to someone in sales (or a manager), or to nobody
create or replace function public.sales_assign(sid text, cids bigint[], who uuid) returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.can_use_sales(sid) or public.dl_role() not in ('owner', 'manager') then raise exception 'Only managers can change who owns a lead.'; end if;
  if who is not null and not exists (select 1 from public.member_staff(sid) m where m.id = who and m.pos <> 'practitioner') then raise exception 'Leads can only go to sales or a manager at this studio.'; end if;
  insert into public.sales_book as b (studio_id, club_id, owner_id, updated_by) select l.id, c, who, auth.uid() from public.locations l, unnest(cids) c where l.id::text = sid
    on conflict (studio_id, club_id) do update set owner_id = excluded.owner_id, updated_by = excluded.updated_by, updated_at = now();
  get diagnostics n = row_count; return n;
end $$;
-- Next step, date, labels, "Contacted" and "Stop contacting": the lead's owner or a manager. Nobody's lead: anyone in sales.
-- Only the fields in p are changed: {"next_step","next_on","labels","touched","stopped"}
create or replace function public.sales_update(sid text, cid bigint, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare o uuid; d date := (now() at time zone 'America/Chicago')::date;
begin
  if not public.can_use_sales(sid) then raise exception 'You can''t change leads at this studio.'; end if;
  insert into public.sales_book (studio_id, club_id) select l.id, cid from public.locations l where l.id::text = sid on conflict do nothing;
  select owner_id into o from public.sales_book where studio_id::text = sid and club_id = cid for update;
  if public.dl_role() not in ('owner', 'manager') and o is not null and o <> auth.uid() then raise exception 'Someone else owns this lead. A manager can change it.'; end if;
  update public.sales_book set
    next_step = case when p ? 'next_step' then nullif(left(trim(p->>'next_step'), 120), '') else next_step end,
    next_on = case when p ? 'next_on' then nullif(p->>'next_on', '')::date else next_on end,
    labels = case when p ? 'labels' then coalesce((select array_agg(distinct left(trim(x), 24)) from jsonb_array_elements_text(p->'labels') x where trim(x) <> ''), '{}') else labels end,
    touched_on = case when p->>'touched' = 'true' then d else touched_on end,
    stopped = case when p ? 'stopped' then (p->>'stopped')::boolean else stopped end,
    updated_by = auth.uid(), updated_at = now()
  where studio_id::text = sid and club_id = cid;
end $$;
revoke all on function public.member_staff(text), public.can_use_sales(text), public.sales_assign(text, bigint[], uuid), public.sales_update(text, bigint, jsonb) from public, anon;
grant execute on function public.member_staff(text), public.can_use_sales(text), public.sales_assign(text, bigint[], uuid), public.sales_update(text, bigint, jsonb) to authenticated;

-- Check: who is in sales at each studio (if a studio has nobody, its leads go to the studio lead until you assign them)
select l.name as studio, coalesce(string_agg(p.full_name, ', ' order by p.full_name), 'nobody set as Sales') as sales_people
from public.locations l left join public.profiles p on p.removed_at is null and p.position = 'sales' and (p.location_id = l.id or l.id::text = any(coalesce(p.extra_locations, '{}'::text[]))) group by l.name order by l.name;
