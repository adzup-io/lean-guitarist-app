-- F13: player_stats, one row per player (Supabase project leanguitar, xoyatbnihfnbovnstewu).
-- docs/001-app-next-version-prd.md, sections 4 (row player_stats), 5 (row F13), 5a (practised
-- day, streak, campfire-ready score) and 5d (team view flags).
-- Run once in the SQL editor, after 003, 004-fl and 005-fe. Safe to run again: it replaces the
-- functions and the view and changes no rows. Tested by tests/sql/f13-player-stats.test.mjs.
--
-- Read by n8n with the service key only (F16 encouragement emails, F17 team view). A player's
-- key cannot read it: the view runs with the caller's rights, and only service_role may run the
-- function behind it.
--
-- The rules are the app's own (js/practice-log.js):
--   a practised day   at least 60 seconds of practice that day (every kind but a tick), or a
--                     21-day plan day ticked that day. Days are the player's own calendar days,
--                     as the device wrote them.
--   the streak        practised days counted back from today; in each Monday-to-Sunday week up
--                     to 2 days off inside the streak are rest days, a third ends it; today never
--                     counts against it.
--   campfire-ready    checklist 60 points (ticked of 19), the plan 20 (days ticked of 21), the
--                     last 7 days' practice 20 (70 minutes is full marks); each part rounded,
--                     the score their sum.
-- "Today" for a player is the date in their reminder time zone (public.reminders), UTC without one.
-- Flags (section 5d):
--   active               practised in the last 7 days (today included)
--   slipping             had a streak of 5 days or more, then 7 days without practice
--   ready_for_coaching   in the last 28 days: 12 or more practice days, or 6 hours or more, or a
--                        campfire-ready score of 80 or more, or the 21-day plan finished
-- Milestones come from public.milestones (F14) once that table exists; until then the column is
-- an empty list.

create schema if not exists private;

-- ---------------------------------------------------------------- the streak
-- p_days: the practised days (any order); p_today: the day the streak is seen from.
create or replace function private.pl_streak(p_days date[], p_today date)
returns integer
language plpgsql
immutable
set search_path = public
as $$
declare
  v_first date; v_d date; v_n integer := 0; v_wk date := null; v_missed integer := 0;
begin
  if p_days is null or cardinality(p_days) = 0 or p_today is null then return 0; end if;
  select min(x) into v_first from unnest(p_days) x where x <= p_today;
  if v_first is null then return 0; end if;
  if p_today = any(p_days) then v_n := 1; end if;
  v_d := p_today - 1;
  while v_d >= v_first loop
    if v_d = any(p_days) then
      v_n := v_n + 1;
    else
      if v_wk is distinct from (v_d - (extract(isodow from v_d)::integer - 1)) then
        v_wk := v_d - (extract(isodow from v_d)::integer - 1); v_missed := 0;
      end if;
      v_missed := v_missed + 1;
      exit when v_missed > 2;
    end if;
    v_d := v_d - 1;
  end loop;
  return v_n;
end;
$$;

-- The longest streak the player ever had: the streak seen from each practised day.
create or replace function private.pl_best_streak(p_days date[])
returns integer
language sql
immutable
set search_path = public
as $$
  select coalesce(max(private.pl_streak(p_days, d)), 0) from unnest(p_days) d
$$;

-- ---------------------------------------------------------------- 21-day plan and campfire ticks
-- progress.data.practice is {"1":true,...,"21":true}; campfire is {"0-0":true,...}. Only true counts.
create or replace function private.pl_true_count(p jsonb, p_plan boolean)
returns integer
language sql
immutable
set search_path = public
as $$
  select case
    when p is null then 0
    when jsonb_typeof(p) = 'object' then (
      select count(*)::integer from jsonb_each(p) e
      where e.value = 'true'::jsonb and (not p_plan or (e.key ~ '^[0-9]{1,2}$' and e.key::integer between 1 and 21)))
    when jsonb_typeof(p) = 'array' then (
      select count(*)::integer from jsonb_array_elements(p) with ordinality e(v, i)
      where e.v = 'true'::jsonb and (not p_plan or e.i - 1 between 1 and 21))
    else 0 end
$$;

-- ---------------------------------------------------------------- milestones (F14's table, when it exists)
create or replace function private.pl_milestones(p_user uuid)
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare v text[];
begin
  if to_regclass('public.milestones') is null then return '{}'; end if;
  execute 'select coalesce(array_agg(code::text order by code::text), ''{}'') from public.milestones where user_id = $1'
    into v using p_user;
  return coalesce(v, '{}');
exception when others then
  return '{}';  -- a column named differently in F14: no milestones rather than no stats
end;
$$;

-- ---------------------------------------------------------------- one row per player
-- p_now: the moment the stats are for (the view passes now(); the test passes fixed times).
create or replace function private.player_stats_at(p_now timestamptz)
returns table (
  user_id uuid,
  email text,
  time_zone text,
  today date,
  last_practised date,
  days_since_practice integer,
  practice_days_7 integer,
  practice_days_28 integer,
  minutes_7 integer,
  minutes_28 integer,
  minutes_this_week integer,
  minutes_total integer,
  current_streak integer,
  best_streak integer,
  plan_days_ticked integer,
  campfire_ticked integer,
  campfire_score integer,
  lessons_done integer,
  lessons_done_28 integer,
  exercises_done integer,
  milestones text[],
  active boolean,
  slipping boolean,
  slipping_reason text,
  ready_for_coaching boolean,
  ready_reason text
)
language sql
stable
security definer
set search_path = public
as $$
  with players as (
    select u.id as user_id, lower(u.email) as email,
      coalesce((select r.time_zone from public.reminders r
                where r.user_id = u.id and exists (select 1 from pg_timezone_names z where z.name = r.time_zone)), 'UTC') as tz
    from auth.users u
    join public.access a on a.email = lower(u.email)
  ),
  p as (
    select pl.*, (p_now at time zone pl.tz)::date as today from players pl
  ),
  days as (
    select l.user_id, l.day,
      sum(case when l.kind = 'tick' then 0 else l.seconds end)::integer as secs,
      count(*) filter (where l.kind = 'tick')::integer as ticks
    from public.practice_log l
    group by l.user_id, l.day
  ),
  per as (
    select p.user_id, p.email, p.tz, p.today,
      coalesce(array_agg(d.day) filter (where (d.ticks > 0 or d.secs >= 60) and d.day <= p.today), '{}') as pdays,
      coalesce(sum(d.secs) filter (where d.day > p.today - 7 and d.day <= p.today), 0) as secs7,
      coalesce(sum(d.secs) filter (where d.day > p.today - 28 and d.day <= p.today), 0) as secs28,
      coalesce(sum(d.secs) filter (where d.day >= p.today - (extract(isodow from p.today)::integer - 1) and d.day <= p.today), 0) as secs_week,
      coalesce(sum(d.secs), 0) as secs_all
    from p left join days d on d.user_id = p.user_id
    group by p.user_id, p.email, p.tz, p.today
  ),
  s as (
    select per.*,
      (select max(x) from unnest(per.pdays) x) as last_day,
      (select count(*) from unnest(per.pdays) x where x > per.today - 7)::integer as pd7,
      (select count(*) from unnest(per.pdays) x where x > per.today - 28)::integer as pd28,
      private.pl_streak(per.pdays, per.today) as streak,
      private.pl_best_streak(per.pdays) as best,
      least(private.pl_true_count((select g.data -> 'practice' from public.progress g where g.user_id = per.user_id), true), 21) as plan,
      least(private.pl_true_count((select g.data -> 'campfire' from public.progress g where g.user_id = per.user_id), false), 19) as camp,
      (select count(*) from public.lesson_progress lp where lp.user_id = per.user_id and lp.done_at is not null)::integer as les,
      (select count(*) from public.lesson_progress lp where lp.user_id = per.user_id and lp.done_at is not null
         and (lp.done_at at time zone per.tz)::date > per.today - 28)::integer as les28,
      (select count(*) from public.exercise_progress ep where ep.user_id = per.user_id and ep.done_at is not null)::integer as ex
    from per
  ),
  t as (
    select s.*,
      round(s.secs7 / 60.0)::integer as m7,
      round(s.secs28 / 60.0)::integer as m28,
      (round(s.camp / 19.0 * 60) + round(s.plan / 21.0 * 20) + round(least(round(s.secs7 / 60.0), 70) / 70.0 * 20))::integer as score,
      case when s.last_day is null then null else private.pl_streak(s.pdays, s.last_day) end as streak_at_last
    from s
  )
  select
    t.user_id, t.email, t.tz, t.today,
    t.last_day,
    case when t.last_day is null then null else (t.today - t.last_day) end,
    t.pd7, t.pd28, t.m7, t.m28,
    round(t.secs_week / 60.0)::integer,
    round(t.secs_all / 60.0)::integer,
    t.streak, t.best, t.plan, t.camp, t.score, t.les, t.les28, t.ex,
    private.pl_milestones(t.user_id),
    (t.pd7 > 0),
    (t.last_day is not null and t.today - t.last_day >= 7 and t.streak_at_last >= 5),
    case when t.last_day is not null and t.today - t.last_day >= 7 and t.streak_at_last >= 5
      then 'Had a ' || t.streak_at_last || '-day streak, then ' || (t.today - t.last_day) || ' days without practice (last practised ' || to_char(t.last_day, 'FMDD Mon YYYY') || ')'
    end,
    (t.pd28 >= 12 or t.secs28 >= 21600 or t.score >= 80 or t.plan >= 21),   -- six hours, from unrounded seconds
    nullif(concat_ws('; ',
      case when t.pd28 >= 12 then t.pd28 || ' practice days in the last 28 days' end,
      case when t.secs28 >= 21600 then round(t.secs28 / 3600.0, 1) || ' hours of practice in the last 28 days' end,
      case when t.score >= 80 then 'campfire-ready score ' || t.score end,
      case when t.plan >= 21 then '21-day plan finished' end), '')
  from t
$$;

-- ---------------------------------------------------------------- who may read it
revoke all on function private.pl_streak(date[], date) from public, anon, authenticated;
revoke all on function private.pl_best_streak(date[]) from public, anon, authenticated;
revoke all on function private.pl_true_count(jsonb, boolean) from public, anon, authenticated;
revoke all on function private.pl_milestones(uuid) from public, anon, authenticated;
revoke all on function private.player_stats_at(timestamptz) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.player_stats_at(timestamptz) to service_role;

create or replace view public.player_stats with (security_invoker = true) as
  select * from private.player_stats_at(now());

revoke all on public.player_stats from public, anon, authenticated;
grant select on public.player_stats to service_role;

comment on view public.player_stats is
  'F13: one row per player on the buyer list (practice, streaks, plan, lessons, milestones, team view flags). Service key only.';
