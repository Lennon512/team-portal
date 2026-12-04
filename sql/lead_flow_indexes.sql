-- Performance > Lead flow was timing out ("canceling statement due to statement timeout") for All studios:
-- it reads 4 months of leads, contacts and sales sorted by date, and these tables had no index on those dates,
-- so every page of results re-sorted the whole table. These indexes make those reads quick.
-- Safe to run more than once. Run in Supabase: SQL Editor -> New query -> paste -> Run.

create index if not exists lead_contacts_when on public.lead_contacts (contacted_at, club_id);
create index if not exists lead_contacts_studio_when on public.lead_contacts (studio_id, contacted_at, club_id);
create index if not exists lead_snapshot_added on public.lead_snapshot (added_on, club_id);
create index if not exists lead_snapshot_studio_added on public.lead_snapshot (studio_id, added_on, club_id);
create index if not exists new_member_snapshot_signed on public.new_member_snapshot (signed_on, club_id);
create index if not exists new_member_snapshot_studio_signed on public.new_member_snapshot (studio_id, signed_on, club_id);
analyze public.lead_contacts; analyze public.lead_snapshot; analyze public.new_member_snapshot;

select 'Lead flow indexes added' as done;
