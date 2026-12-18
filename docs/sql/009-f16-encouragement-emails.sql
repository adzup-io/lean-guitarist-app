-- F16: encouragement emails (Supabase project leanguitar, xoyatbnihfnbovnstewu).
-- docs/001-app-next-version-prd.md, sections 4 (row player_settings), 5 (row F16) and 5d
-- ("Encouragement emails").
--
-- NOT RUN YET. A draft for Cliff's yes. Run once in the SQL editor, after 002 (reminders),
-- 003 (practice log) and 006-f14 (milestones and player_settings). Safe to run again: it
-- replaces the functions and the view and changes no rows except its own secret (made once).
-- Tested by tests/sql/f16-encouragement.test.mjs. Undo: 009-f16-encouragement-emails-undo.sql.
--
-- What it adds, and nothing else:
--   1. The app may write two more columns of a player's own player_settings row:
--      encouragement_emails (made by 006-f14, on to start; js/encourage.js is the switch) and
--      time_zone (the device's time zone, so "6pm" is the player's own 6pm).
--   2. The unsubscribe link: a signed token per player, and the function the n8n job's
--      unsubscribe webhook calls to switch that player's encouragement emails off.
--   3. public.encouragement_facts, one row per player on the buyer list with the numbers the
--      emails use (last week's minutes and days, the best earlier week, the day they came
--      back, milestones earned in the last 3 days) and the reminder facts the job needs to
--      keep off a reminder day. Read by n8n with the service key only; a player's key is refused.
--
-- No new table. One column, public.player_settings.time_zone, is added if it is not there yet
-- (F15's 008 adds the same column the same way, so either file may run first). The sends are logged where the live engagement emails are
-- (n8n data table "LEA112 | App - engagement emails sent"), so both jobs count against the
-- same caps. The rules that pick who gets which email are in tools/n8n/f16-encouragement.js.

-- ---------------------------------------------------------------- 1. the switch
-- Column grants add up: F14 gave user_id, show_points and weekly_goal_min.
grant insert (encouragement_emails) on public.player_settings to authenticated;
grant update (encouragement_emails) on public.player_settings to authenticated;

-- The device's time zone (for example Australia/Brisbane), saved by the app when the player
-- opens it. The same column, check and meaning as F15's 008. A name the database does not
-- know is never used: the facts below read it only when pg_timezone_names has it.
alter table public.player_settings add column if not exists time_zone text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'player_settings_time_zone_ok') then
    alter table public.player_settings add constraint player_settings_time_zone_ok
      check (time_zone is null or char_length(time_zone) between 1 and 64);
  end if;
end $$;
grant insert (time_zone) on public.player_settings to authenticated;
grant update (time_zone) on public.player_settings to authenticated;

-- ---------------------------------------------------------------- 2. the unsubscribe link
-- The same pattern as the reminders' "Turn off these reminders" link (002): the token is
-- "<user id>.<HMAC-SHA256 of the user id>", signed with a random secret the database makes
-- for itself and keeps in the private schema. Nobody types or pastes a key.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.app_secrets (
  name text primary key,
  value bytea not null,
  created_at timestamptz not null default now()
);
revoke all on private.app_secrets from public, anon, authenticated;
alter table private.app_secrets enable row level security;
insert into private.app_secrets (name, value)
  values ('encouragement_off_link', extensions.gen_random_bytes(32))
  on conflict (name) do nothing;

create or replace function public.encouragement_off_token(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p_user_id::text || '.' || translate(rtrim(encode(
           extensions.hmac(convert_to('encouragement-off:' || p_user_id::text, 'UTF8'), s.value, 'sha256'),
           'base64'), '='), '+/', '-_')
    from private.app_secrets s
   where s.name = 'encouragement_off_link';
$$;

-- Called by the n8n job's unsubscribe webhook (no sign-in): checks the token and switches
-- that player's encouragement emails off. A player with no settings row yet gets one, with
-- every other setting at its default. Returns 'off' (also when they were already off) or
-- 'invalid' (a wrong token, or an account that no longer exists).
create or replace function public.turn_off_encouragement(p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[A-Za-z0-9_-]{43}$' then
    return 'invalid';
  end if;
  uid := split_part(p_token, '.', 1)::uuid;
  if public.encouragement_off_token(uid) is distinct from p_token then
    return 'invalid';
  end if;
  if not exists (select 1 from auth.users u where u.id = uid) then
    return 'invalid';
  end if;
  insert into public.player_settings (user_id, encouragement_emails) values (uid, false)
    on conflict (user_id) do update set encouragement_emails = false;
  return 'off';
end $$;

-- ---------------------------------------------------------------- 3. the facts the emails use
-- p_now: the moment the facts are for (the view passes now(); the test passes fixed times).
-- Rules shared with the app and player_stats (F13):
--   a practised day   at least 60 seconds that day (every kind but a tick), or a plan day ticked
--   a week            Monday to Sunday, in the player's own calendar days as the device wrote them
--   a week's minutes  the week's seconds added up, then rounded to minutes (js/milestones.js)
--   the time zone     the one the app saved (player_settings.time_zone), else the one the player
--                     saved with a practice reminder (reminders.saved), and only a name the
--                     database knows. A reminder row made by the practised signal alone holds
--                     the default 'UTC' and is not a known zone.
--   reminder_today    today's date in the reminder's own saved zone, so "a reminder day" is judged on
--                     the calendar the reminders job uses
--   time_zone_known   false when neither is there: today and the hour are then UTC, and the
--                     job sends that player nothing until the app has saved their zone
create or replace function private.encouragement_facts_at(p_now timestamptz)
returns table (
  user_id uuid,
  email text,
  first_name text,
  time_zone text,
  time_zone_known boolean,
  today date,
  local_hour integer,
  encouragement_emails boolean,
  weekly_goal_min integer,
  last_practised date,
  prev_practised date,
  minutes_total integer,
  last_week_start date,
  last_week_minutes integer,
  last_week_days integer,
  last_week_best_day date,
  last_week_best_day_minutes integer,
  best_earlier_week_minutes integer,
  milestones text[],
  milestones_recent jsonb,
  reminder_enabled boolean,
  reminder_days smallint[],
  reminder_skip_if_practised boolean,
  reminder_last_handled_on date,
  reminder_last_outcome text,
  reminder_today date,
  off_token text
)
language sql
stable
security definer
set search_path = public
as $$
  with zones as (
    select u.id as user_id, lower(u.email) as email, nullif(trim(a.first_name), '') as first_name,
      coalesce(
        (select ps.time_zone from public.player_settings ps
          where ps.user_id = u.id and exists (select 1 from pg_timezone_names z where z.name = ps.time_zone)),
        (select r.time_zone from public.reminders r
          where r.user_id = u.id and r.saved and exists (select 1 from pg_timezone_names z where z.name = r.time_zone))) as known_tz
    from auth.users u
    join public.access a on a.email = lower(u.email)
  ),
  players as (
    select z.user_id, z.email, z.first_name, coalesce(z.known_tz, 'UTC') as tz, (z.known_tz is not null) as tz_known from zones z
  ),
  p as (
    select pl.*,
      (p_now at time zone pl.tz)::date as today,
      extract(hour from (p_now at time zone pl.tz))::integer as local_hour
    from players pl
  ),
  pw as (
    -- last week: the Monday-to-Sunday week before the one today is in
    select p.*, (p.today - (extract(isodow from p.today)::integer - 1) - 7) as lw from p
  ),
  days as (
    select l.user_id, l.day,
      sum(case when l.kind = 'tick' then 0 else l.seconds end)::integer as secs,
      count(*) filter (where l.kind = 'tick')::integer as ticks
    from public.practice_log l
    group by l.user_id, l.day
  ),
  d as (
    select pw.user_id, x.day, x.secs, (x.ticks > 0 or x.secs >= 60) as practised,
      (x.day - (extract(isodow from x.day)::integer - 1)) as wk
    from pw join days x on x.user_id = pw.user_id and x.day <= pw.today
  ),
  weeks as (
    select d.user_id, d.wk, round(sum(d.secs) / 60.0)::integer as mins from d group by d.user_id, d.wk
  ),
  last2 as (
    select q.user_id,
      max(q.day) filter (where q.rn = 1) as last_day,
      max(q.day) filter (where q.rn = 2) as prev_day
    from (select d.user_id, d.day, row_number() over (partition by d.user_id order by d.day desc) as rn
          from d where d.practised) q
    where q.rn <= 2
    group by q.user_id
  )
  select
    pw.user_id, pw.email, pw.first_name, pw.tz, pw.tz_known, pw.today, pw.local_hour,
    coalesce(s.encouragement_emails, true),
    coalesce(s.weekly_goal_min, 70),
    l2.last_day,
    l2.prev_day,
    coalesce((select round(sum(d.secs) / 60.0)::integer from d where d.user_id = pw.user_id), 0),
    pw.lw,
    coalesce((select w.mins from weeks w where w.user_id = pw.user_id and w.wk = pw.lw), 0),
    coalesce((select count(*)::integer from d where d.user_id = pw.user_id and d.wk = pw.lw and d.practised), 0),
    (select d.day from d where d.user_id = pw.user_id and d.wk = pw.lw and d.secs > 0 order by d.secs desc, d.day limit 1),
    coalesce((select round(d.secs / 60.0)::integer from d where d.user_id = pw.user_id and d.wk = pw.lw and d.secs > 0 order by d.secs desc, d.day limit 1), 0),
    coalesce((select max(w.mins) from weeks w where w.user_id = pw.user_id and w.wk < pw.lw), 0),
    coalesce((select array_agg(m.code::text order by m.code::text) from public.milestones m where m.user_id = pw.user_id), '{}'),
    coalesce((select jsonb_agg(jsonb_build_object('code', m.code, 'earned_on', m.earned_on) order by m.earned_on, m.code)
              from public.milestones m
              where m.user_id = pw.user_id and m.earned_on >= pw.today - 3 and m.earned_on <= pw.today), '[]'::jsonb),
    coalesce(r.enabled, false),
    coalesce(r.days, '{}'),
    coalesce(r.skip_if_practised, true),
    r.last_handled_on,
    r.last_outcome,
    -- "today" on the reminder's own calendar: the reminders job works in the zone the reminder was
    -- saved with, which can differ from the zone the app saved (a player who travelled)
    case when r.saved and exists (select 1 from pg_timezone_names z where z.name = r.time_zone)
         then (p_now at time zone r.time_zone)::date else pw.today end,
    public.encouragement_off_token(pw.user_id)
  from pw
  left join last2 l2 on l2.user_id = pw.user_id
  left join public.player_settings s on s.user_id = pw.user_id
  left join public.reminders r on r.user_id = pw.user_id
$$;

-- ---------------------------------------------------------------- who may use it
revoke all on function public.encouragement_off_token(uuid) from public, anon, authenticated;
revoke all on function public.turn_off_encouragement(text) from public, anon, authenticated;
grant execute on function public.turn_off_encouragement(text) to service_role;
revoke all on function private.encouragement_facts_at(timestamptz) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.encouragement_facts_at(timestamptz) to service_role;

create or replace view public.encouragement_facts with (security_invoker = true) as
  select * from private.encouragement_facts_at(now());

revoke all on public.encouragement_facts from public, anon, authenticated;
grant select on public.encouragement_facts to service_role;

comment on view public.encouragement_facts is
  'F16: one row per player on the buyer list with the numbers the encouragement emails use. Service key only.';
