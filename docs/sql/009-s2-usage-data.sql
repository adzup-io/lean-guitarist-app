-- S2 (the stuck-point feedback loop): the "Usage data" switch
-- (Supabase project leanguitar, xoyatbnihfnbovnstewu).
-- Run once in the SQL editor, after 006-f14-milestones.sql. Safe to run again.
--
-- Rules: docs/003-stuck-feedback-loop.md, decision 11 (as changed 18 Dec 2026: the app asks
-- before it tracks). One answer per player: true = yes, false = not now or switched off,
-- empty (null) = not asked yet. There is no default: only a player's own Yes makes it true.
-- The app asks once and writes the answer (js/activity.js); the Account screen's switch
-- changes it. Anything but true: the app loads and sends nothing to PostHog for that player,
-- and the question email job (part S4) does not email them (it must read "is true", never
-- "is not false").
-- Only adds a column and its grants: no stored data is changed or removed.

alter table public.player_settings
  add column if not exists usage_data boolean;

-- a player writes only their own row (the policies and the trigger in 006-f14-milestones.sql)
grant insert (usage_data) on public.player_settings to authenticated;
grant update (usage_data) on public.player_settings to authenticated;
