-- S2 (the stuck-point feedback loop): the "Usage data" switch
-- (Supabase project leanguitar, xoyatbnihfnbovnstewu).
-- Run once in the SQL editor, after 006-f14-milestones.sql. Safe to run again.
--
-- Rules: docs/003-stuck-feedback-loop.md, decision 11. One true or false per player, on to
-- start. The app's Account screen writes it (js/activity.js). Off: the app sends nothing to
-- PostHog for that player, and the question email job (part S4) does not email them.
-- Only adds a column and its grants: no stored data is changed or removed.

alter table public.player_settings
  add column if not exists usage_data boolean not null default true;

-- a player writes only their own row (the policies and the trigger in 006-f14-milestones.sql)
grant insert (usage_data) on public.player_settings to authenticated;
grant update (usage_data) on public.player_settings to authenticated;
