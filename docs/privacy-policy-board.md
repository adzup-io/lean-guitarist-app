# Privacy policy line: the weekly practice board (F15)

The paragraph below goes into the Lean Guitarist privacy policy (https://leanguitarist.com/privacy-policy,
a GoHighLevel page) before F15 goes live, as section 5d of `001-app-next-version-prd.md` asks
("The privacy policy gains lines for PostHog and the board before F13 and F15 go live"). F13 adds its
own PostHog paragraph. Every sentence is true of the code in this pull request
(`js/board.js`, `docs/sql/008-f15-weekly-board.sql`). Checked with the `adzup-legal` checklist on
17 Dec 2026 (items on misleading claims and on privacy); a check against our written list, not legal advice.

Put it under the heading about the Lean Guitarist app, after the paragraph on practice progress:

> **Weekly practice board (Lean Guitarist app).** The board is off unless you join it in the app
> (Progress, or your account screen, then "Weekly practice board"). If you join, other customers
> signed in to the Lean Guitarist app can see the name you choose (your first name, your first name
> and the initial you type, or a nickname), your place on the board, your practice minutes this week
> as the board counts them (from the practice you log in the app, up to 2 hours a day) and how many
> days you practised. Your first name comes from your purchase record
> unless you type one. We keep your choice and your device's time zone with your account so your
> week runs Monday to Sunday where you are. We never show your email, photo, country, plan or points
> on the board. You can leave at any time in the same place; you come off the board as soon as you
> save, and your own practice record stays in your account. Nicknames are checked against a list of
> rude words and staff names.

## What each sentence rests on

| Sentence | Where it is true |
|---|---|
| Off unless you join | `player_settings.on_board` defaults to false (006); `practice_board()` returns only `on_board` rows (008) |
| Who can see it ("customers signed in") | `practice_board()` is granted to signed-in users only and returns rows only to a caller on the buyer list (`public.access`) |
| "as the board counts them, up to 2 hours a day" | `practice_board()` adds each day's logged seconds capped at 7,200 |
| What they see | `practice_board()` returns place, name, minutes, days, a flag for the caller's own row and the player count, nothing else |
| First name from the purchase record | `public.access.first_name` (from Baserow Buyers); `board_first` only when there is none |
| Time zone | `player_settings.time_zone`, from the device when the player saves |
| Leaving | the board is worked out on every read from `on_board`, so the next read after the save leaves the player out |
| Word list | `public.board_name_ok()` and the trigger on `player_settings` |
