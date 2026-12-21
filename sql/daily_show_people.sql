-- Show % counted per person (Dec 2026).
-- A no-show or cancelled demo no longer counts against Show % once that same client completes a demo within 30 days.
--   show_booked: demos counted as booked that day (one per person; forgiven no-shows left out)
--   show_held:   completed demos that day
--   show_saves:  completed demos that day from someone who no-showed or cancelled in the 30 days before
-- Filled in from the Booking Events Log each morning. demos_booked / demos_held keep ClubReady's own Sales Process counts.
-- Safe to run more than once. Run in Supabase: SQL Editor -> New query -> paste -> Run.
alter table public.daily_log add column if not exists show_booked integer;
alter table public.daily_log add column if not exists show_held integer;
alter table public.daily_log add column if not exists show_saves integer;
