-- ===================================================================
-- v9 — Spaced retrieval quizzes (AI Acceleration item E, 2026-12-11)
-- DRAFT — NOT APPLIED. Applying it changes the live portal database; waits on Kevin.
--
-- Cards come from each session's own Knowledge Check and Key Takeaways (export_quiz_bank.py → bank.sql).
-- Each staff member reviews a card at expanding intervals: 1, 3, 7, 14, 30, 60 days (Leitner boxes 0-5).
-- "Got it" moves a card up a box; "partly" holds it; "missed" drops it to box 0 (due tomorrow).
-- Evidence: retrieval practice beats restudy (Adesope 2017, g = 0.51; Rowland 2014, g = 0.50, 0.73 with
-- feedback); expanding and equal spacing end equal at 8 weeks, but expanding keeps learners succeeding
-- during training (Kang 2014). The schedule is therefore expanding, and every card shows its answer (feedback).
-- Results roll up into Goals & KPIs as one weekly goal per session: "Session N recall".
-- ===================================================================

create table if not exists public.quiz_cards (
  id        text primary key,                  -- hash of session + the card's own words (rule 33)
  session   int  not null check (session between 0 and 9),
  kind      text not null check (kind in ('kc','takeaway')),
  front     text not null,
  back      text not null,
  weight    int  not null default 1,
  retired   boolean not null default false,
  created_at timestamptz default now()
);

create table if not exists public.quiz_reviews (
  user_id   uuid not null references auth.users(id) on delete cascade,
  card_id   text not null references public.quiz_cards(id) on delete cascade,
  box       int  not null default 0 check (box between 0 and 5),
  due_at    date not null default current_date,
  last_result text check (last_result in ('got','partly','missed')),
  reviews   int  not null default 0,
  updated_at timestamptz default now(),
  primary key (user_id, card_id)
);

create table if not exists public.quiz_attempts (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references auth.users(id) on delete cascade,
  card_id   text not null references public.quiz_cards(id) on delete cascade,
  result    text not null check (result in ('got','partly','missed')),
  answered_at timestamptz default now()
);

alter table public.quiz_cards    enable row level security;
alter table public.quiz_reviews  enable row level security;
alter table public.quiz_attempts enable row level security;

drop policy if exists "signed-in read cards" on public.quiz_cards;
create policy "signed-in read cards" on public.quiz_cards for select using (auth.uid() is not null and not retired);
drop policy if exists "admins manage cards" on public.quiz_cards;
create policy "admins manage cards" on public.quiz_cards for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "user owns reviews" on public.quiz_reviews;
create policy "user owns reviews" on public.quiz_reviews for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "admins read reviews" on public.quiz_reviews;
create policy "admins read reviews" on public.quiz_reviews for select using (public.is_admin());

drop policy if exists "user owns attempts" on public.quiz_attempts;
create policy "user owns attempts" on public.quiz_attempts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "admins read attempts" on public.quiz_attempts;
create policy "admins read attempts" on public.quiz_attempts for select using (public.is_admin());

create index if not exists quiz_reviews_due_idx on public.quiz_reviews (user_id, due_at);
create index if not exists quiz_attempts_user_idx on public.quiz_attempts (user_id, answered_at);

-- Enrol a user in a session after it is delivered: every live card becomes due tomorrow.
create or replace function public.quiz_enrol(p_session int)
returns int language sql security invoker as $$
  with ins as (
    insert into public.quiz_reviews (user_id, card_id, box, due_at)
    select auth.uid(), c.id, 0, current_date + 1 from public.quiz_cards c
    where c.session = p_session and not c.retired
    on conflict do nothing returning 1)
  select count(*)::int from ins;
$$;

-- Record one answer and move the card along the expanding schedule.
create or replace function public.quiz_answer(p_card text, p_result text)
returns date language plpgsql security invoker as $$
declare b int; d date;
  steps int[] := array[1,3,7,14,30,60];
begin
  select box into b from public.quiz_reviews where user_id = auth.uid() and card_id = p_card;
  if b is null then b := 0; end if;
  b := case p_result when 'got' then least(b + 1, 5) when 'partly' then b else 0 end;
  d := current_date + steps[b + 1];
  insert into public.quiz_reviews (user_id, card_id, box, due_at, last_result, reviews, updated_at)
  values (auth.uid(), p_card, b, d, p_result, 1, now())
  on conflict (user_id, card_id) do update
    set box = excluded.box, due_at = excluded.due_at, last_result = excluded.last_result,
        reviews = public.quiz_reviews.reviews + 1, updated_at = now();
  insert into public.quiz_attempts (user_id, card_id, result) values (auth.uid(), p_card, p_result);
  return d;
end $$;

-- Goals & KPIs feed: last-28-day recall rate per session ('got' = 1, 'partly' = 0.5).
create or replace view public.quiz_recall_28d with (security_invoker = true) as
select a.user_id, c.session,
       round(100.0 * avg(case a.result when 'got' then 1 when 'partly' then 0.5 else 0 end), 1) as recall_pct,
       count(*) as answers
from public.quiz_attempts a join public.quiz_cards c on c.id = a.card_id
where a.answered_at > now() - interval '28 days'
group by a.user_id, c.session;

-- Weekly roll-up into goals: one 'Session N recall' row per user per session, target 85 %.
create or replace function public.quiz_rollup_goals()
returns void language sql security definer set search_path = public as $$
  update public.goals g set current = r.recall_pct, updated_at = now()
  from public.quiz_recall_28d r
  where g.user_id = r.user_id and g.period = 'weekly' and g.name = 'Session ' || r.session || ' recall';
  insert into public.goals (user_id, period, name, baseline, target, current, unit, notes)
  select r.user_id, 'weekly', 'Session ' || r.session || ' recall', r.recall_pct, 85, r.recall_pct, '%',
         'Spaced retrieval quizzes, last 28 days'
  from public.quiz_recall_28d r
  where not exists (select 1 from public.goals g where g.user_id = r.user_id and g.period = 'weekly'
                    and g.name = 'Session ' || r.session || ' recall');
$$;

-- Schedule (needs pg_cron, enabled in the dashboard): Sundays 23:15 UTC.
-- select cron.schedule('quiz-rollup', '15 23 * * 0', $$select public.quiz_rollup_goals()$$);
