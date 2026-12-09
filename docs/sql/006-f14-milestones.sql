-- F14: milestones and points (Supabase project leanguitar, xoyatbnihfnbovnstewu).
-- Run once in the SQL editor. Safe to run again: it replaces the triggers,
-- functions and policies and leaves the rows alone.
--
-- Rules: docs/001-app-next-version-prd.md, sections 4 and 5d. The app works out
-- which milestones are earned from the practice log, the lessons and the tempo
-- ladder (js/milestones.js) and stores each one here once, so every device shows
-- it earned and only one device ever pops it up. Points are never stored: the app
-- adds them up from the same rows. Players on the buyer list read and write only
-- their own rows. n8n and the player_stats view (F13) read them with the service key.

-- ---------- player_settings: one row per player ----------
create table if not exists public.player_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  -- Show my points (F14): off to start
  show_points boolean not null default false,
  -- the weekly practice goal on Home (F14), in minutes, Monday to Sunday
  weekly_goal_min integer not null default 70,
  -- the practice board (F15): off to start, and how the name shows on it
  on_board boolean not null default false,
  board_name_style text not null default 'first',
  nickname text,
  -- encouragement emails (F16): on to start
  encouragement_emails boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint player_settings_goal_ok check (weekly_goal_min between 30 and 300),
  constraint player_settings_name_style_ok check (board_name_style in ('first','initial','nickname')),
  constraint player_settings_nickname_ok check (nickname is null or char_length(nickname) between 1 and 24)
);

alter table public.player_settings enable row level security;

revoke all on public.player_settings from anon, authenticated;
grant select on public.player_settings to authenticated;
-- F14 writes only these two; F15 and F16 grant their own columns when they ship
grant insert (user_id, show_points, weekly_goal_min) on public.player_settings to authenticated;
-- an upsert sets every column it sends, user_id included (the trigger keeps it the player's own)
grant update (user_id, show_points, weekly_goal_min) on public.player_settings to authenticated;
grant all on public.player_settings to service_role;

drop policy if exists "player_settings: read own row" on public.player_settings;
drop policy if exists "player_settings: insert own row" on public.player_settings;
drop policy if exists "player_settings: update own row" on public.player_settings;
create policy "player_settings: read own row" on public.player_settings
  for select to authenticated using (user_id = (select auth.uid()) and exists (select 1 from public.access a where a.email = lower((select auth.jwt()) ->> 'email')));
create policy "player_settings: insert own row" on public.player_settings
  for insert to authenticated with check (user_id = (select auth.uid()) and exists (select 1 from public.access a where a.email = lower((select auth.jwt()) ->> 'email')));
create policy "player_settings: update own row" on public.player_settings
  for update to authenticated using (user_id = (select auth.uid()) and exists (select 1 from public.access a where a.email = lower((select auth.jwt()) ->> 'email')))
  with check (user_id = (select auth.uid()));

create or replace function public.player_settings_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.role() = 'authenticated' and new.user_id is distinct from auth.uid() then
    raise exception 'player_settings: row belongs to another account' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.player_settings_before_write() from public, anon, authenticated;

drop trigger if exists player_settings_before_write on public.player_settings;
create trigger player_settings_before_write before insert or update on public.player_settings
  for each row execute function public.player_settings_before_write();

-- ---------- milestones: one row per player and milestone ----------
create table if not exists public.milestones (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- one of the 17 milestones in section 5d (js/milestones.js MS_LIST)
  code text not null,
  -- the player's own calendar day the milestone was earned on
  earned_on date not null,
  -- when a device first showed its pop-up; null until then
  shown_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, code),
  constraint milestones_code_ok check (code in ('first','streak3','streak7','streak30','weeks4',
    'h1','h5','h10','h25','h50','plan21','campfire','lesson1','lesson10','tempo','goal1','goal4'))
);

alter table public.milestones enable row level security;

revoke all on public.milestones from anon, authenticated;
grant select on public.milestones to authenticated;
grant insert (user_id, code, earned_on, shown_at) on public.milestones to authenticated;
-- a milestone is never taken away: players can only mark it shown
grant update (shown_at) on public.milestones to authenticated;
grant all on public.milestones to service_role;

drop policy if exists "milestones: read own rows" on public.milestones;
drop policy if exists "milestones: insert own rows" on public.milestones;
drop policy if exists "milestones: mark own rows shown" on public.milestones;
create policy "milestones: read own rows" on public.milestones
  for select to authenticated using (user_id = (select auth.uid()) and exists (select 1 from public.access a where a.email = lower((select auth.jwt()) ->> 'email')));
create policy "milestones: insert own rows" on public.milestones
  for insert to authenticated with check (user_id = (select auth.uid()) and exists (select 1 from public.access a where a.email = lower((select auth.jwt()) ->> 'email')));
create policy "milestones: mark own rows shown" on public.milestones
  for update to authenticated using (user_id = (select auth.uid()) and shown_at is null and exists (select 1 from public.access a where a.email = lower((select auth.jwt()) ->> 'email')))
  with check (user_id = (select auth.uid()));

-- Keeps every row honest: the player's own id, an earned day no later than 1 day
-- ahead of the server's date (time zones are up to a day apart) and not before
-- the practice log began, and a shown time that is set once and never in the future.
create or replace function public.milestones_before_write()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.role() = 'authenticated' and new.user_id is distinct from auth.uid() then
    raise exception 'milestones: row belongs to another account' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if new.earned_on > (now() at time zone 'utc')::date + 1 or new.earned_on < date '2026-01-01' then
      raise exception 'milestones: day % is out of range', new.earned_on using errcode = '22008';
    end if;
    new.created_at := now();
  else
    new.user_id := old.user_id; new.code := old.code; new.earned_on := old.earned_on; new.created_at := old.created_at;
    if old.shown_at is not null then new.shown_at := old.shown_at; end if;
  end if;
  if new.shown_at is not null and new.shown_at > now() then
    new.shown_at := now();
  end if;
  return new;
end;
$$;
revoke all on function public.milestones_before_write() from public, anon, authenticated;

drop trigger if exists milestones_before_write on public.milestones;
create trigger milestones_before_write before insert or update on public.milestones
  for each row execute function public.milestones_before_write();

-- ---------- points from days older than the app keeps ----------
-- The app holds the last 400 days of the practice log. Points are never taken
-- away, so for older days it asks for the two things points count: minutes (each
-- day's timer minutes, up to 120 a day) and which 21-day plan days were ticked.
-- Runs as the player (security invoker), so it sees only their own rows.
create or replace function public.practice_points_before(p_before date)
returns table (minutes integer, plan_days integer[])
language sql
stable
security invoker
set search_path = public
as $$
  select
    coalesce((select sum(least(d.secs / 60, 120))::integer
              from (select sum(seconds) as secs from public.practice_log
                    where user_id = (select auth.uid()) and day < p_before and kind <> 'tick'
                    group by day) d), 0),
    coalesce((select array_agg(distinct routine_day::integer order by routine_day::integer)
              from public.practice_log
              where user_id = (select auth.uid()) and day < p_before and kind = 'tick' and routine_day between 1 and 21), '{}');
$$;
revoke all on function public.practice_points_before(date) from public, anon;
grant execute on function public.practice_points_before(date) to authenticated;
