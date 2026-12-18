-- F16 undo: takes back everything 009-f16-encouragement-emails.sql added. No player row is
-- deleted or changed: the encouragement_emails column (made by 006-f14) and what each
-- player chose in it stay. Run only if F16 is being taken out; the n8n job must be off first,
-- because its unsubscribe link stops working once the functions are gone.

drop view if exists public.encouragement_facts;
drop function if exists private.encouragement_facts_at(timestamptz);
drop function if exists public.turn_off_encouragement(text);
drop function if exists public.encouragement_off_token(uuid);
delete from private.app_secrets where name = 'encouragement_off_link';

-- back to the grants before F16: the app may no longer write the column
revoke insert (encouragement_emails) on public.player_settings from authenticated;
revoke update (encouragement_emails) on public.player_settings from authenticated;
revoke insert (time_zone) on public.player_settings from authenticated;
revoke update (time_zone) on public.player_settings from authenticated;
-- The time_zone column itself stays: F15's weekly board uses the same column. If F15's 008 has
-- been run, run its grants again after this undo, so the board can still save the time zone.
