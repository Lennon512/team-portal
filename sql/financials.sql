-- Financials page: monthly Profit & Loss from QuickBooks, one upload per QuickBooks account per month.
--  * finance_viewers: the ONLY people who can see or change anything here (Lennon and Kevin). Not every owner.
--    The database enforces it, so nobody else can read these numbers even by asking the database directly.
--  * finance_accounts: the 8 QuickBooks accounts: one LLC per studio, the Payroll LLC and the Parent.
--  * finance_pl: one row per account per month: totals plus every line of the P&L.
-- Safe to run more than once. Run in Supabase: SQL Editor -> New query -> paste -> Run.
-- The last query shows who has access. If it isn't exactly Lennon and Kevin, see the note at the bottom.

create table if not exists public.finance_viewers (
  user_id uuid primary key references public.profiles(id) on delete cascade);

create or replace function public.is_finance_viewer() returns boolean language sql stable security definer set search_path = public as
  $$ select exists (select 1 from public.finance_viewers where user_id = auth.uid()) $$;
grant execute on function public.is_finance_viewer() to authenticated;

do $$
declare t text;  -- same type as locations.id (uuid or text)
begin
  select format_type(atttypid, atttypmod) into t from pg_attribute where attrelid = 'public.locations'::regclass and attname = 'id';
  execute format($f$create table if not exists public.finance_accounts (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    kind text not null check (kind in ('studio', 'payroll', 'parent')),
    studio_id %s references public.locations(id) on delete set null,
    sort int not null default 0)$f$, t);
end $$;

create table if not exists public.finance_pl (
  account_id uuid not null references public.finance_accounts(id) on delete cascade,
  month date not null,                 -- first day of the month
  revenue numeric not null default 0,  -- Total Income
  cogs numeric not null default 0,     -- Total Cost of Goods Sold
  expenses numeric not null default 0, -- Total Expenses
  other_net numeric not null default 0,-- Other Income minus Other Expenses
  net numeric not null default 0,      -- Net Income
  lines jsonb,                         -- [{section, category, account, amount}]
  file_name text,
  uploaded_by uuid references public.profiles(id) on delete set null,
  uploaded_at timestamptz not null default now(),
  primary key (account_id, month));

-- Only finance viewers, for everything
alter table public.finance_viewers enable row level security;
alter table public.finance_accounts enable row level security;
alter table public.finance_pl enable row level security;
drop policy if exists finance_viewers_read on public.finance_viewers;
create policy finance_viewers_read on public.finance_viewers for select to authenticated using (public.is_finance_viewer());
drop policy if exists finance_accounts_all on public.finance_accounts;
create policy finance_accounts_all on public.finance_accounts for all to authenticated using (public.is_finance_viewer()) with check (public.is_finance_viewer());
drop policy if exists finance_pl_all on public.finance_pl;
create policy finance_pl_all on public.finance_pl for all to authenticated using (public.is_finance_viewer()) with check (public.is_finance_viewer());

-- The 8 accounts (only added once): an LLC for each studio, then Payroll and Parent
insert into public.finance_accounts (name, kind, studio_id, sort)
select l.name || ' LLC', 'studio', l.id, row_number() over (order by l.name)
from public.locations l
where not exists (select 1 from public.finance_accounts a where a.studio_id = l.id);
insert into public.finance_accounts (name, kind, sort)
select 'Payroll LLC', 'payroll', 100 where not exists (select 1 from public.finance_accounts where kind = 'payroll');
insert into public.finance_accounts (name, kind, sort)
select 'Parent', 'parent', 101 where not exists (select 1 from public.finance_accounts where kind = 'parent');

-- Access: Lennon and Kevin (owners whose name starts with Lennon or Kevin)
insert into public.finance_viewers (user_id)
select id from public.profiles where role = 'owner' and (full_name ilike 'lennon%' or full_name ilike 'kevin%')
on conflict do nothing;

select p.full_name, p.email, 'has Financials access' as access
from public.finance_viewers v join public.profiles p on p.id = v.user_id order by p.full_name;

-- If that list is wrong:
--   remove someone:  delete from public.finance_viewers where user_id = (select id from public.profiles where email = 'their@email.com');
--   add someone:     insert into public.finance_viewers (user_id) select id from public.profiles where email = 'their@email.com';
-- Studio list wrong (e.g. a location that isn't its own LLC)? delete from public.finance_accounts where name = 'That Studio LLC';
