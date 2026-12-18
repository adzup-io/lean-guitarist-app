-- Stuck-point feedback loop, S2: the "Usage data" switch (Supabase project leanguitar,
-- xoyatbnihfnbovnstewu). docs/003-stuck-feedback-loop.md, decision 11.
-- Run once in the SQL editor, after 006-f14-milestones.sql. Safe to run again.
-- It only adds a column with a default and two column grants; no stored data is changed.
--
-- usage_data: on to start. Off (the player's switch under Account) stops PostHog for that
-- player (js/activity.js, js/usage.js) and stops the question emails (S4 reads it with the
-- service key). Players on the buyer list read and write only their own row (the policies
-- in 006-f14-milestones.sql already say so).

alter table public.player_settings
  add column if not exists usage_data boolean not null default true;

grant insert (usage_data) on public.player_settings to authenticated;
grant update (usage_data) on public.player_settings to authenticated;

-- Check (expect one row: usage_data, boolean, true):
-- select column_name, data_type, column_default from information_schema.columns
--  where table_schema = 'public' and table_name = 'player_settings' and column_name = 'usage_data';
