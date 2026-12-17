-- ===================================================================
-- v10 — Log account creation (2026-12-16 checklist item, Portal › Access & identity)
--
-- create-account.html calls mark_account_created() right after the client sets
-- their password from the welcome email. It stamps profiles.account_created_at
-- once (first time only) for the signed-in user. The page works without this
-- migration — the call fails quietly — but nothing is logged until it is applied.
-- ===================================================================

alter table public.profiles
  add column if not exists account_created_at timestamptz;

create or replace function public.mark_account_created()
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles
     set account_created_at = coalesce(account_created_at, now())
   where id = auth.uid();
$$;

revoke all on function public.mark_account_created() from public, anon;
grant execute on function public.mark_account_created() to authenticated;

-- Backfill: clients who signed in before this page existed already have an
-- account. Their date is their most recent sign-in (approximate) so the admin
-- page does not flag them as "no account yet".
update public.profiles p
   set account_created_at = u.last_sign_in_at
  from auth.users u
 where u.id = p.id
   and p.account_created_at is null
   and u.last_sign_in_at is not null;
