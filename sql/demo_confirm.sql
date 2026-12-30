-- Sales pipeline: demo confirmations (PREVIEW, same people as the rest of the pipeline).
-- Remembers, for each lead's demo, whether they confirmed when they booked, the day before and the day of.
-- If the demo moves to a new date, the confirmations start over.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again. Needs sql/sales_pipeline.sql first.
alter table public.sales_book add column if not exists conf jsonb;   -- {"d": demo date, "first"/"bef"/"day": "y:date" or "n:date"}
-- Next step, date, labels, "Contacted" and "Stop contacting": the lead's owner or a manager. Nobody's lead: anyone in sales.
-- Only the fields in p are changed: {"next_step","next_on","labels","touched","stopped","conf"}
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
    conf = case when p ? 'conf' and jsonb_typeof(p->'conf') = 'object' and length(p->>'conf') < 300 then p->'conf' else conf end,
    updated_by = auth.uid(), updated_at = now()
  where studio_id::text = sid and club_id = cid;
end $$;
select 'Demo confirmations are ready' as result;
