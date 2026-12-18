# Requirements: the stuck-point feedback loop

Asked for by Cliff on 17 December 2026. Planned under the `adzup-app-build` skill
(`adzup-io/adzup-framework`, `Framework/App_Build/Feature_Into_Existing_App.md`). The build is run
part by part from the task file `adzup-io/adzup-framework` `docs/handoff/lg-stuck-feedback-loop.md`.

**This document is the memory of the feature.** Every build session starts from this file and the
task file, not from any chat, and updates the build tracker (section 10) before it ends.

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
   14 days, or 3 or more answers from different players point the same way in 14 days. Each fix is one desk card with an item code;
   Cliff's yes turns it into an app change under the `adzup-app-build` skill's rules for a live app.
10. **Free-text replies** go through the existing enquiry scan (n8n `CckZwwZORCeiqbvs`) into the
    customer voice records. A reply that needs an answer is handled by `adzup-customer-care`; any
    reply to a buyer is drafted and held for Cliff's yes, as today.
11. **Privacy:** the policy names PostHog (usage, and 1 in 5 sessions recorded with typed fields hidden), Resend
    (emails) and AI reading usage to choose and fill a question email; the app gets a "Usage data"
    switch under Account (off until the player says yes: the app asks once at first sign-in, and once to every
    player already using it the first time they open it after S2 is live, "Help us make the app better? We'll see
    how you use it, never your name, email or what you type. [Yes] [Not now]", and loads or sends nothing to
    PostHog before a yes; Cliff's decision of 18 Dec 2026, which replaces "on by default"; saved in
    `player_settings.usage_data`, a new boolean column added in S2, which S4
    reads; off stops PostHog for that player and stops question emails), and one line under it saying so. The policy wording is shown to Cliff before it goes
    live. Legal points are cautions, not asks.
12. **AI:** a small Claude model (Haiku) through Kie (Cliff's rule that paid AI goes through Kie); if Kie gives no
    answer, that day's AI step is skipped and the desk says so. Cap US$10 a month; at the
    cap the AI steps stop and the desk says so.
    The AI steps get practice records and one-tap answers under the account number only, never the
    player's name or email address; a free-text reply or customer voice row goes to the AI with the
    name and email address removed (set 18 Dec 2026 in S1, so the privacy policy can say so; parts
    S3 and S5 build to it).
13. **Sender:** the same sender, reply-to and sign-off as the live engagement emails (n8n
    `N6wBPknHd4yHPXgO`, info@leanguitarist.com).

## 3. Running costs

| Part | Cost a month |
|---|---|
| PostHog (free plan: 1M events and 5,000 recordings a month) | US$0 at about 450k events and 1 in 5 sessions recorded, for 300 players who open the app in a month; confirm the free limits in PostHog's billing page at the build |
| AI (Claude Haiku via Kie) | about US$1 to US$5, capped at US$10 |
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
| Exercise stuck | retried 5 or more times at the same tempo over 3 or more days, no step up | `exercise_progress`, `exercise_retried`, `measurements` (drill and chord check rows) |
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
  `adzup-legal`, shown to Cliff in the chat, and sent only after his yes is written in section 10, Approvals.
- At most one question email per player every 30 days; never within 3 days of any other app email,
  across every app email kind (one shared sent log, n8n data table `SY27pojzXfDKAiHB`).
- Never sent to a player with "Usage data" or encouragement emails off, on the do-not-email list
  (`jb6tg3ysuBkkX2z2`), or unsubscribed.
- Each tap opens a small thank-you page and saves the answer (player, rule, detail, answer) to the n8n data table "LEA112 | Stuck answers".

## 8. The morning report item

"Where players get stuck", inside the Lean Guitarist part: yesterday's stuck players by rule; the top three specific stuck points across players over the last 14 days (for example "G to C change, lesson 4: 7 players");
answers received and what they say; fixes waiting for Cliff's yes, one card each.

## 9. Needs confirmation

Checked by the part named, before it relies on it:

- PostHog's free limits (1M events, 5,000 recordings a month): part 2, in PostHog's billing page.
- The buyer counts in decision 1 (about 1,001 on the access list, 84 founding members), read from the
  `access` table on 17 Dec 2026; recount in part 3.
- Whether practice reminders (n8n `bTwOmNM9O7cJr8ro`) write to the sent log `SY27pojzXfDKAiHB`; if
  not, part 4 makes every app email job write to it, so the 3-day gap covers all of them.
- Where replies to emails from info@leanguitarist.com land, and whether the enquiry scan reads them:
  part 4; if not, part 4 routes them there.
- Which Haiku model Kie offers and its price: part 5, on its own cost test.

## 10. Build plan and tracker

A session takes, in this order: first a part "Waiting on Cliff" whose wait is now answered (his yes
recorded under Approvals below, or the key in n8n); then a part "Waiting on S<n>" whose part S<n> is now "Done"; then the first "Not started" part
whose "Needs" are met. At the start a session sets its row to "In progress: <session>" and merges
that pull request; before it stops it merges the tracker pull request with the row's result. A part that waits on another part is set to "Waiting on S<n>". A part that waits on Cliff is set to "Waiting on Cliff: <what>" with everything else in it
done, and the next session moves on. A row can hold two waits ("Waiting on Cliff: PostHog key; Waiting on S2"); it is taken only when
both are answered. At the start a session also writes its work branch in the row's Pull request cell; a row "In
progress" whose branch has no commit for 24 hours is taken as "Not started". "S3 (Supabase rules)"
means: Practice stopped in full, and Lesson given up, Exercise stuck and Plan stalled on their
Supabase tables only (Screen left needs PostHog). When no part can be taken, the session writes the ledger handoff for item 182 with
`waits_on` naming who the blocking rows wait on (cliff only when every open row waits on Cliff)
and stops.

| Part | What | Needs | Done means | Status | Session | Pull request | Preview tested | Outside check | Notes |
|---|---|---|---|---|---|---|---|---|---|
| S1 | Privacy policy lines and the "Usage data" wording (decision 11) | none | Cliff's yes on the wording is recorded here; the live policy names PostHog, recordings, Resend and AI | Waiting on Cliff, two things, both asked in the S1 session's chat on 18 Dec 2026: (1) GoHighLevel signed in in Chrome, so the lines that are true today (the wording file's "Now" list) can be published: the builder showed its sign-in page and no saved login reaches it; (2) his yes on the notice email (Option 9). Then waiting on S2: Cliff approved the wording on 18 Dec 2026 (Approvals below). The session that merges S2 publishes it on the policy page in the same sitting, reads the live page back signed out and sets this row to Done; no separate S1 session is needed | S1 privacy session, 18 Dec 2026 (Claude Code on Cliff's Mac) | [adzup-framework #313](https://github.com/adzup-io/adzup-framework/pull/313) (wording and fact sheet, merged); [#26](https://github.com/adzup-io/lean-guitarist-app/pull/26) (start); work branch `s1-privacy-wording` (this row) | Not applicable: no app code | Not applicable: no app code. The fresh reader read the wording and the fact sheet twice; its findings were fixed | The wording (Options 1 to 7), when each line goes live and the legal check: adzup-framework `Projects/LEA112_Lean_Guitarist/Brand_Core/LEA112_Privacy_Wording_App_Usage.md`. The fact sheet: `LEA112_Privacy_Facts.md` beside it. **Publishing:** Options 1 to 4, 6 and 7 go on the policy page in the same sitting as S2 merges (the wording first, the merge straight after); Option 5 ships inside S2. The page is edited in GoHighLevel's page builder (sub-account `tMXbUsls4sxBMSU2aCYm`, funnel "Legal Pages" `1zHuZR8hc64wsJEHhKDL`, page "Privacy Policy" `6Fxv75hO5OJCS5C9Z413`, a custom code block), in a signed-in browser. **For S2:** the PostHog project key is in the live app's page code today (`posthog.init` in the Netlify snippet); S2 also confirms in PostHog that session recording is on and a test player's recording appears, or the "1 in 5" sentence comes out. **For S3 and S5:** decision 12's account-number rule. **For the session that takes Cliff's yes:** write it under Approvals with the date and the file, publish as above, open the live page signed out and read it back |
| S2 | Tracking: F13 (PR #7) with section 4's events and the "Usage data" switch | none to build and test on the preview; S1 live before the merge | A test player's new events show in PostHog under the account number only; switch off sends nothing; live test gate passed | Waiting on Cliff, the same two things as S1, asked in the S1 session's chat on 18 Dec 2026: GoHighLevel signed in in Chrome (to publish the policy lines) and his yes on the notice email (Option 9). Both go out in the sitting that merges this part. Built, preview-tested, the real PostHog key in, SQL 008 run, events seen in PostHog | S2 tracking session, 18 Dec 2026 (Claude Code on Cliff's Mac) | [#7](https://github.com/adzup-io/lean-guitarist-app/pull/7) (the build, open, head `055723a`); [#29](https://github.com/adzup-io/lean-guitarist-app/pull/29) (start); [#30](https://github.com/adzup-io/lean-guitarist-app/pull/30) (the drafts session's S2 draft, closed as superseded) | 18 Dec 2026 on `https://deploy-preview-7--leanguitar.netlify.app` with the test account, `tests/click/s2-real.mjs`, the real key and the column in place: every row passes, 0 fail. Signed out: 0 requests to PostHog. Before an answer to the question: 0 requests. Yes: events under the account number only, no email, name or token; the answer saved in the account and read on a second device. Not now, switch off, and a third device after an Off: 0 requests, PostHog not downloaded. **In PostHog itself** (project 630321, read in the dashboard): the test player's `app_opened`, `screen_opened`, `screen_left`, `routine_stopped`, `song_stopped`, `drill_done`, `practice_logged` and `milestone_earned` arrived under the account number. Not yet exercised outside unit tests: `lesson_paused`, `lesson_left`, `exercise_retried`, `chord_check_done` (a playing video or a guitar at the microphone). A recording was not looked for (1 session in 5) | Two rounds on 18 Dec 2026 (`lean-guitarist-app-app_build-adzup-io-lean-guitarist-app-7-S2-tracking-the-stuc-r1` and `-r2`), both "fix"; every code finding fixed, answers on the pull request. The agreed finding (events not proven in PostHog, SQL not run) is answered since round 2; the live gate is still to run. Round 3, the last, is for the merge sitting. Fresh reader: one blocking fault and three smaller, all fixed | **Changed 18 Dec 2026, after this part started:** decision 11 now has the app ask before it tracks. S1's wording is approved (18 Dec 2026). Before merging: publish what the "When each line goes live" section lists for S2 (Options 1, 3, 4 and 8; Options 2, 6 and 7 go live earlier) of adzup-framework `Projects/LEA112_Lean_Guitarist/Brand_Core/LEA112_Privacy_Wording_App_Usage.md` on the policy page (GoHighLevel, where the S1 row says), then merge; build Option 5: the question at first sign-in, nothing loaded or sent to PostHog before a yes, and the "Usage data" switch; send Option 9's notice email and show its in-app line once Cliff has approved that wording; confirm in PostHog that session recording is on. Then set S1 to Done **From the S2 session, 18 Dec 2026.** Built as decision 11 now reads: the question shows once per player, nothing is loaded or sent before a Yes, and `usage_data` has **no default** (empty = not asked, true = yes, false = no), so S3 and S4 read "is true", never "is not false", and S4 does not add the column (SQL 008 is run). Option 9's line above the question is built but off: set `POLICY_NOTE` to true in `js/activity.js` once that wording is approved. **The PostHog key:** the key in Netlify's snippet on the live app was dead (PostHog answered 401), so the live app has stored nothing with it; the real public key of project 630321 is now in `PH_KEY`. The same dead key is in adzup-framework `Projects/LEA112_Lean_Guitarist/Landing_Pages_And_Websites/CCF_Astro_Landing/src/layouts/Base.astro`. Project 630321 is shared with other Adzup sites, so S3 filters on the properties `brand` = `LEA112` and `site` = `member-toolkit`. PostHog is on the free plan with no card on file (its usage limits are hard, so it cannot charge); "Record user sessions" is on. **What the events are:** screens are the app's tabs; `app_opened` is sent when PostHog starts for a signed-in player who said yes; `routine_stopped` fires on Pause, Close or End before the routine's end, once per stop, not when the app is closed mid-routine; `song_stopped` fires when a play-along is stopped before the song's end, and `song` is the app's song key (title, artist, genre); extra properties `by_ear`, `strings`, `plan_day`, `seconds`. Recordings hide all text; taps are recorded without their text. One visit sends at most 600 app events. **Seen in passing:** `milestone_earned` with code `first` is sent again at each sign-out on the test account (F14's code, not changed here); S3 should not count it twice. **The merge sitting, in order:** Cliff's yes on Option 9 and GoHighLevel signed in; publish the policy lines and send the notice; set `POLICY_NOTE`; outside check round 3; bring the branch up to date, `sw.js` cache version, the upgrade check; merge; remove Netlify's PostHog snippet; live test gate with all nine events tapped and one recording looked at; set S1 and S2 to Done |
| S3 | Stuck finder: daily n8n job, the five rules and the detail finder | none for the Supabase rules; S2 merged and the PostHog key for the PostHog rules | On the test player, each rule writes one row with its detail to "LEA112 \| Stuck points" | Not started | | | | | |
| S4 | Question emails, one-tap answers, limits (section 7) | S3 (Supabase rules); the `usage_data` column (S4 adds it by its SQL file if S2 has not) | Cliff's yes on every template recorded here; a test player gets the right email once, the limits hold, a tap is saved | Not started | | | | | |
| S5 | Patterns and proposed fixes (decision 9) | S3 (Supabase rules) | A run on test data writes a proposal to "LEA112 \| App fix proposals" and stays under the cap | Not started | | | | | |
| S6 | "Where players get stuck" in the morning report (section 8) | S3 (Supabase rules) | The desk report shows the item and passes `check_desk_report.py` | Not started | | | | | |
| S7 | App record, engagement email index, one full day checked end to end | S1 to S6 | The record file exists; one real day shows in the morning report | Not started | | | | | |

### Approvals

| What | Status |
|---|---|
| Plan (sections 1 to 8) | Approved by Cliff, 17 Dec 2026 ("Go ahead") |
| Privacy policy wording | Approved by Cliff, 18 Dec 2026 ("Yes, with both lines"): Options 1 to 5 as written, plus the two lines the legal check suggested (PostHog on the website; Do Not Track), now Options 6 and 7. The file: adzup-framework `Projects/LEA112_Lean_Guitarist/Brand_Core/LEA112_Privacy_Wording_App_Usage.md` Then, the same day, "approve all legal changes": the app asks before it tracks (decision 11), and the file's Options 8 and 9 and the company countries are added. The notice email in Option 9 waits for his yes |
| Email wording | Waiting: shown to Cliff in S4 |
