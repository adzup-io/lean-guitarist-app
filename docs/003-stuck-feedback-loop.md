# Requirements: the stuck-point feedback loop

Asked for by Cliff on 17 December 2026. Planned under the `adzup-app-build` skill
(`adzup-io/adzup-framework`, `Framework/App_Build/Feature_Into_Existing_App.md`). The build is run
part by part from the task file `adzup-io/adzup-framework` `docs/handoff/lg-stuck-feedback-loop.md`.

**This document is the memory of the feature.** Every build session starts from this file and the
task file, not from any chat.

## 1. What it does

Every day the app's own records show which players are stuck and exactly where. A player who is
stuck gets one short email asking why, with one-tap answers. What players do and what they answer
is read by AI across all players, and the fixes it suggests for the app, its lessons and its design
are shown to Cliff in the Adzup desk's morning report. Cliff says yes or no to each fix.

Cliff's words: "a system to constantly glean feedback using AI based on actions ... find where people
are getting stuck and then send them emails asking them clarifying questions ... I want to have a
constant feedback loop and all of this needs to be fed back into my Adzup desk session in the morning."

## 2. Cliff's decisions (17 December 2026)

1. **Who:** every signed-in app user (about 1,001 buyers on the access list, 84 founding members).
   Nobody who has not signed in is tracked or emailed.
2. **Tracking:** finish F13 (PR #7, PostHog identify by account number only, no email or name)
   and add events (section 4). Capture as much app usage as PostHog allows. Read together with the
   Supabase tables the app already writes.
3. **Session recordings:** 1 in 5 sessions, every typed field hidden, named in the privacy policy.
4. **Stuck rules:** the five rules in section 5, with those numbers.
5. **Question emails:** one short email per stuck rule, worded and approved by Cliff once, then sent
   automatically. **Each email must be as specific as the record allows:** not "an exercise" but
   which exercise and which part of it, for example the change from G to C (Cliff: "That is the most
   important part"). Section 6.
6. **One-tap answers:** four answers fitted to the stuck point plus "reply and tell me more"; every
   tap saved against the player, the rule and the detail.
7. **How many:** at most one question email per player every 30 days, never within 3 days of any
   other app email.

### Settled by Claude on Cliff's "go ahead" (17 December 2026); Cliff can change any of these

8. **The morning report:** a numbered item inside the Lean Guitarist part of the desk report,
   "Where players get stuck" (section 8).
9. **Fixes:** a fix is proposed when 3 or more different players hit the same specific stuck point in
   14 days, or 3 or more answers point the same way. Each fix is one desk card with an item code;
   Cliff's yes turns it into an app change under the `adzup-app-build` skill's rules for a live app.
10. **Free-text replies** go through the existing enquiry scan (n8n `CckZwwZORCeiqbvs`) into the
    customer voice records. A reply that needs an answer is handled by `adzup-customer-care`; any
    reply to a buyer is drafted and held for Cliff's yes, as today.
11. **Privacy:** the policy names PostHog (usage and 1 in 5 recordings, typed fields hidden), Resend
    (emails) and AI reading usage to choose and fill a question email; the app gets a "Usage data"
    switch under Account (on by default; off stops PostHog for that player and stops question
    emails), and one line under it saying so. The policy wording is shown to Cliff before it goes
    live. Legal points are cautions, not asks.
12. **AI:** Claude Haiku through OpenRouter, as the customer voice job uses. Cap US$10 a month; at the
    cap the AI steps stop and the desk says so.
13. **Sender:** the same sender, reply-to and sign-off as the live engagement emails (n8n
    `N6wBPknHd4yHPXgO`, info@leanguitarist.com).

## 3. Running costs

| Part | Cost a month |
|---|---|
| PostHog (free plan: 1M events, 5,000 recordings) | US$0 at about 450k events and 1 in 5 recordings for 300 active players; confirm the free limits in PostHog's billing page at the build |
| AI (Claude Haiku via OpenRouter) | about US$1 to US$5, capped at US$10 |
| Resend, n8n, Supabase | already paid; a few hundred extra emails a month at most |

## 4. Tracking (F13 plus new events)

F13's events stay (`app_opened`, `practice_logged`, `plan_day_ticked`, `lesson_done`,
`milestone_earned`, `board_joined`, `points_switched`). Add:

| Event | Properties |
|---|---|
| `screen_opened` / `screen_left` | screen id, seconds on screen |
| `lesson_paused` / `lesson_left` | lesson id, position in seconds, share watched |
| `exercise_retried` | lesson id, exercise number, tempo, target tempo |
| `drill_done` | chord pair (for example `G-C`), changes in the minute, best before |
| `chord_check_done` | chord, strings ringing, muted, wrong, finger named |
| `routine_stopped` | step reached (tune, changes, strum, song), seconds in |
| `song_stopped` | song id, part of the song map reached, tempo |

No email, name or typed text is ever sent to PostHog. A player with "Usage data" off sends nothing.

## 5. The stuck rules

| Rule | A player is stuck when | Read from |
|---|---|---|
| Lesson given up | started a lesson, watched under half, not back in 3 days | `lesson_progress`, `lesson_left` |
| Exercise stuck | retried 5 or more times at the same tempo over 3 or more days, no step up | `exercise_progress`, `exercise_retried`, drill and chord check results |
| Practice stopped | practised on 3 or more days, then nothing for 4 days | `practice_log` |
| Screen left | opened a screen and left within 30 seconds, 3 times in a week | `screen_opened`, `screen_left` |
| Plan stalled | the same plan day unticked for 5 days while still opening the app | `progress`, `app_opened` |

## 6. The detail finder (Cliff's most important point)

Before an email is chosen, the job finds the most specific stuck point the records show, and the
email names it. Only what a record shows is used; where the record cannot say, the email asks.

- **Exercise:** the lesson, the exercise number, its chords (`lessons.chords`), the target tempo
  (`practice_bpm`) and the player's best clean tempo; the drill's chord pair whose changes a minute
  have not gone up; a chord check that keeps showing the same muted string and finger.
  Example: "the change from G to C in lesson 4, where you have been at 52 of 60 beats a minute".
- **Lesson:** the point where they stopped, as minutes and seconds and the lesson part around it.
- **Routine:** the step they stop at. **Song:** the song and the part of the song map.
- **Screen:** which screen.

The one-tap answers fit the detail. For a chord change: "my fingers can't get there in time",
"a string buzzes or goes quiet", "I don't know which finger moves first", "something else".

## 7. The emails and the limits

- One template per rule, with slots for the detail; worded by `adzup-email-marketing`, checked by
  `adzup-legal`, shown to Cliff in the chat, and sent only after his yes is written in section 9.
- At most one question email per player every 30 days; never within 3 days of any other app email,
  across every app email kind (one shared sent log, n8n data table `SY27pojzXfDKAiHB`).
- Never sent to a player with "Usage data" or encouragement emails off, on the do-not-email list
  (`jb6tg3ysuBkkX2z2`), or unsubscribed.
- Each tap opens a small thank-you page and saves the answer (player, rule, detail, answer).

## 8. The morning report item

"Where players get stuck", inside the Lean Guitarist part: yesterday's stuck players by rule; the top
three specific stuck points across players (for example "G to C change, lesson 4: 7 players");
answers received and what they say; fixes waiting for Cliff's yes, one card each.

## 9. Approvals and status

| What | Status |
|---|---|
| Plan (sections 1 to 8) | Approved by Cliff, 17 Dec 2026 ("Go ahead") |
| Email wording | Waiting: shown to Cliff in part 4 of the task file |
| Privacy policy wording | Waiting: shown to Cliff in part 1 of the task file |
