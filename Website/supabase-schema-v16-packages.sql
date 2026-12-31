-- v16: packages and monthly billing. Only the server writes these. Only an administrator can read them.
create table if not exists public.practice_billing (
  practice_id uuid primary key references public.profiles(id) on delete cascade,
  customer_id text, subscription_id text unique, status text, monthly_cents int, paid_until timestamptz,
  next_tier text check (next_tier in ('bronze','silver','gold')), change_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint practice_billing_change check ((next_tier is null) = (change_at is null))
);
create table if not exists public.package_offers (
  id uuid primary key default gen_random_uuid(),
  practice_id uuid references public.profiles(id) on delete cascade, order_id uuid references public.memberships(id) on delete cascade,
  tier text not null check (tier in ('silver','gold')),
  created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '14 days', used_at timestamptz,
  constraint package_offers_for_one check ((practice_id is null) <> (order_id is null))
);
alter table public.practice_billing enable row level security;
alter table public.package_offers enable row level security;
revoke all on public.practice_billing, public.package_offers from anon, authenticated;
grant select on public.practice_billing, public.package_offers to authenticated;
grant all on public.practice_billing, public.package_offers to service_role;
drop policy if exists "admins read billing" on public.practice_billing;
create policy "admins read billing" on public.practice_billing for select using (public.is_admin());
drop policy if exists "admins read offers" on public.package_offers;
create policy "admins read offers" on public.package_offers for select using (public.is_admin());

-- What a practice asked for on its membership page. A request to stop counts from created_at.
create table if not exists public.membership_requests (
  id uuid primary key default gen_random_uuid(), practice_id uuid not null references public.profiles(id) on delete cascade,
  asked_by text, want text not null check (want in ('silver','gold','stop','talk')), note text,
  paid_until timestamptz, created_at timestamptz not null default now(), handled_at timestamptz,
  approved_at timestamptz, refund_from timestamptz   -- refund_from: a charge that went through after they asked
);
create index if not exists membership_requests_open on public.membership_requests (practice_id) where handled_at is null;
-- Reminders an administrator has marked as done. The reminders themselves are worked out from dates.
create table if not exists public.account_reminders (
  kind text not null check (kind in ('call_buyer','offer_silver')), subject_id uuid not null, done_at timestamptz not null default now(), primary key (kind, subject_id)
);
alter table public.membership_requests enable row level security;
alter table public.account_reminders enable row level security;
revoke all on public.membership_requests, public.account_reminders from anon, authenticated;
grant select on public.membership_requests, public.account_reminders to authenticated;
grant all on public.membership_requests, public.account_reminders to service_role;
drop policy if exists "admins read requests" on public.membership_requests;
create policy "admins read requests" on public.membership_requests for select using (public.is_admin());
drop policy if exists "admins read reminders" on public.account_reminders;
create policy "admins read reminders" on public.account_reminders for select using (public.is_admin());
