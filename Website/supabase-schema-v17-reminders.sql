-- v17: automatic reminders load at first login, the same for Silver and Gold. Safe to run twice.
-- Undo: v17-rollback.sql, kept outside this public folder.
alter table public.profiles add column if not exists reminders_loaded_at timestamptz;        -- set once, so a deleted reminder stays deleted
alter table public.reminders add column if not exists starts_after int check (starts_after between 1 and 9);  -- nothing is sent until this session has been held
alter table public.reminder_log add column if not exists sent_for date;                       -- the Eastern date a reminder was sent for
create unique index if not exists reminder_log_once on public.reminder_log (reminder_id, sent_for);  -- a failed send has no date, so it can be tried again

-- The four letter reminders are replaced by six, one for each patient group. None of the four was ever sent.
delete from public.reminders where template_key in ('letter-1','letter-2','letter-3','letter-4');
update public.reminders set starts_after = case when template_key in ('weekly-alignment','yearly-vision') then 2 else 3 end
  where starts_after is null and updated_at <= created_at + interval '1 minute'
    and template_key in ('daily-huddle','weekly-alignment','monthly-review','quarterly-tracker','yearly-vision')
    and exists (select 1 from public.profiles p where p.id = user_id and p.reminders_loaded_at is null);

-- Loads the set for whoever is signed in. An owner's login gets none: the manager's login already has them.
-- p_again brings back any the practice deleted, and never makes a second copy.
create or replace function public.load_starter_reminders(p_rows jsonb, p_again boolean default false)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null or not public.can_access_portal() or public.is_admin()
     or exists (select 1 from public.practice_owners o where o.owner_id = me) then return 0; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 30 then raise exception 'bad list'; end if;
  update public.profiles set reminders_loaded_at = now() where id = me and (reminders_loaded_at is null or p_again);
  if not found then return 0; end if;
  insert into public.reminders (user_id, template_key, title, category, frequency, byweekday, day_of_month, month_of_year, time_local, starts_after)
    select me, r.template_key, r.title, r.category, r.frequency, r.byweekday, r.day_of_month, r.month_of_year, r.time_local, r.starts_after
    from jsonb_to_recordset(p_rows) as r(template_key text, title text, category text, frequency text, byweekday int[], day_of_month int, month_of_year int, time_local time, starts_after int)
    where r.template_key is not null
  on conflict (user_id, template_key) where template_key is not null do nothing;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.load_starter_reminders(jsonb, boolean) from public, anon;
grant execute on function public.load_starter_reminders(jsonb, boolean) to authenticated;
