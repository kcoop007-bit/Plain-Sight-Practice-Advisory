-- ===================================================================
-- v11 — Staff Education Competency Check gate (Playbook re-order, 2026-12-25)
-- DRAFT — NOT APPLIED. Waits on Kevin.
--
-- The Playbook now says every team member passes the Staff Education
-- Competency Check before the annual vision session. goals.html shows the
-- rule and keeps yearly goals (the annual vision) closed until the practice
-- records that the check has been passed. Until this migration is applied the
-- gate stays hidden and nothing is locked.
-- ===================================================================

alter table public.profiles
  add column if not exists competency_check_passed_at timestamptz;

create or replace function public.mark_competency_check_passed()
returns void
language sql
security definer
set search_path = public
as $$
  update public.profiles
     set competency_check_passed_at = coalesce(competency_check_passed_at, now())
   where id = auth.uid();
$$;

revoke all on function public.mark_competency_check_passed() from public, anon;
grant execute on function public.mark_competency_check_passed() to authenticated;

-- Existing clients who already have yearly goals keep them; the gate only
-- stops new yearly goals being added until the check is recorded.
