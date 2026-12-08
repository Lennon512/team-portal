-- Edit a time-off request before anyone has approved it (Time off page > My requests > Edit).
-- Only the person who asked can edit it, and only while it's pending with no approval from anyone yet
-- (Kevin/Lennon or the studio lead). After that, cancel it and send a new one.
-- Safe to run more than once. Run in Supabase: SQL Editor -> New query -> paste -> Run.

create or replace function public.edit_time_off(p_id uuid, p_start date, p_end date, p_shift text, p_can_cover text, p_coverage text, p_coverage_note text, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.time_off_requests%rowtype;
begin
  select * into r from public.time_off_requests where id = p_id for update;
  if not found or r.user_id is distinct from auth.uid() then raise exception 'You can only edit your own requests.'; end if;
  if r.status <> 'pending' or r.admin_ok_by is not null or r.lead_ok_by is not null then
    raise exception 'Someone has already approved this request, so it can''t be edited. Cancel it and send a new one.';
  end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Check the dates: the last day is before the first day.'; end if;
  update public.time_off_requests
     set start_date = p_start, end_date = p_end, shift_type = p_shift, can_cover = p_can_cover,
         coverage = p_coverage, coverage_note = nullif(trim(p_coverage_note), ''), note = nullif(trim(p_note), '')
   where id = p_id;
end $$;
grant execute on function public.edit_time_off(uuid, date, date, text, text, text, text, text) to authenticated;

select 'Editing time-off requests is ready' as done;
