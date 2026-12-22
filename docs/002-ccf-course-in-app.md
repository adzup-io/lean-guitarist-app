# Requirements: Core Chord Formula and its order bumps inside the app

Approved by Cliff on 3 December 2026. The plan and its clickable mock-up are at
https://claude.ai/artifact/3JiZZNiuv6BznwC6gNT7bA (version 1.1, "Settled by you"). Built under the
`adzup-app-build` skill (`adzup-io/adzup-framework`, `Framework/App_Build/Feature_Into_Existing_App.md`)
with `adzup-product-delivery` for the portal side.

**This document is the memory of this build.** Every build session starts from this file, not from
any chat, and updates its own row of the build tracker (section 6) before it ends. The rules of
`docs/001-app-next-version-prd.md` section 8 (one feature per session, own branch and preview,
click test, the check before the merge, merge queue, reports up) hold here unchanged.

## 1. Cliff's decisions, 3 December 2026

- Move every Core Chord Formula lesson into the app, with its videos on Bunny Stream like the club
  library. **Transcribe every video and save the transcript in Baserow like the club lessons**
  (table 876, "Transcript" and "Captions (VTT)"), so they can be used wherever needed.
- Move both order bumps too: Finger Autopilot and Rhythm Range System.
- The portal lessons (m.leanguitarist.com) become buttons that open the same lesson in the app.
  **All course tracking happens inside the app.**
- Tell existing buyers by email.
- The app's buyer list records **every purchase**, Finger Autopilot and Rhythm Range System included.
- Emails go through the **main Resend account**.
- The Vimeo login is Cliff's: the source videos come from Vimeo's downloads, with Cliff typing the
  password when the browser asks.
- **"I want one place to cross sell everything. The app is perfect for that."** The app becomes the
  place every Lean Guitarist offer is shown and sold to buyers; the portal keeps the community and
  links into the app (feature C5).

## 1a. Cliff's decisions, 22 December 2026

"Yes, as recommended", to the plan for moving all course content into the app:
- **P1, words first.** App emails 1, 2 and 4 say "practice plan" and that the course is in the app
  (adzup-framework pull request 398). The app's own "21-day plan" and "Day N" become "practice plan"
  and "practice day N", so they are not mistaken for the course's 21 days (tracker row P1).
- **C5 gains three labels** at the top of Home and Lessons: "In your order" (owned shelves with
  progress), "Add to your course" (locked cards: picture, one line, the Offers list price, one buy
  button), "Free with your account" (the toolkit). Cliff sees the mock-up with the labels before it is
  built. The buyer list is updated on each purchase, not only every 30 minutes.
- **C4 after C5, then C3.** Every word of the emails, and the send, still need his yes. The portal keeps
  the community.
- **Notion last:** its pages stay for 30 days after the announcement, then he decides. Nothing is deleted
  before that.

"Remove Same day guitarist from the app" (same day): it is not a product here; its buyers keep Core
Chord Formula (pull request 50).

## 2. What is there now (main, commit a3073aa)

- The portal course: Start Here, Module 1 (2 lessons), Module 2 (3), Module 3 (1), Module 4 (2),
  Bonus Vault. 8 Vimeo videos, 11,560 seconds (3 h 13 min). Finger Autopilot and Rhythm Range System
  are one-lesson courses: 1,056 s and 2,545 s. Lesson words and video ids are in the import files of
  the portal build (`~/.adzup-video-builds/lg-ghl-course/content/`, on the Mac, outside every repo).
- The Bonus Vault holds 7 links: Printable Chord Chart, Song Library Catalog (104 songs), Sore Finger
  Survival Kit, Daily Practice Tracker, Strumming Pattern Guide, Campfire Ready Checklist, and the
  getting-started sheet with the E minor lesson (a sign-up page, not a file). The record:
  `adzup-framework` `Projects/LEA112_Lean_Guitarist/Products/CCF_Core_Chord_Formula/Product_Info/LEA112_Course_Portal_Access.md`.
- The app: the club library (FL), printables (FP), exercise ticks (FE) and tempo ladder (FM) are live.
  `lessons` has `shelf` in (course, replay, training); the signed player address comes from a
  security-definer function that checks the club or `lessons.free` (`docs/sql/004-fl-lessons.sql`).
  Bunny library 825533, embed token authentication on.
- The buyer list: `access`, one row per buyer email, copied by n8n `WvxWqs9KksQIG7fd` from Baserow
  Buyers (table 857) and the GHL club subscription every 30 minutes. The app reads `email`,
  `club_until`, `club_status` and `first_name` from it today.
- Course tracking today: GHL workflow "LEA112 | Course - progress events to n8n (Core Chord Formula)"
  into the daily engagement report (n8n `rRkcMOfHoM5eFXUK`).

## 3. Features, one session each

| # | Feature | Waits on | Done means |
|---|---|---|---|
| C0 | **Every purchase on the buyer list.** The copy job writes what each buyer owns into `access`, one entry per product from Baserow Buyers (Core Chord Formula, Finger Autopilot, Rhythm Range System and every other product sold), plus a database function the app and the lesson function can ask: "does this signed-in player own product X". Column names are this feature's choice and are written into section 4 | nothing | For 5 real buyers picked across products, the `access` row lists exactly the products their GHL orders show; a buyer who bought only Core Chord Formula is not shown owning a bump; counts per product equal the buyer tags in GHL (`ccf sale`, `finger autopilot`, `rhythm range system`) or each difference is explained |
| C1 | **Intake: videos, transcripts and lesson cards.** The 10 videos downloaded from Vimeo (Cliff's login) and uploaded to Bunny library 825533; each transcribed (whisper, as the club intake did) with a VTT; 12 lesson cards in Baserow table 876 (Brand LEA112) carrying the product, module, order, title, the lesson's words from the portal, length, Bunny video id, transcript, captions, practice tool and setting where the lesson teaches one, and the downloads. The 6 PDF downloads into the app's private storage, under a folder per product | nothing | All 10 videos play on Bunny at their full length; every card has a transcript and captions; every lesson's words read back against its portal page; the 6 PDFs open from storage; the getting-started sheet stays a link |
| C2 | **The course shelves in the app.** `lessons` gets a product (null for club lessons); the lesson and printable functions open a product lesson to its owners (C0's function), the club rule unchanged; a shelf per owned product at the top of Lessons, by module, with ticks, resume, "3 of 8 done", the Bonus Vault and Practise this; Home's Today's lesson points to the next course lesson for an owner. Lesson cards copied by the existing n8n job | C0, C1 | On the preview: a Core Chord Formula owner plays a lesson to 90% and it ticks on a second device; a club member who does not own the course sees it locked; a Finger Autopilot owner sees only that bump; a non-owner's request for a course video address or PDF is refused by the database; the club library still behaves as before (FL, FP, FE, FM tests pass); click test green; outside check passed |
| C3 | **The engagement report reads the app.** n8n `rRkcMOfHoM5eFXUK` takes course starts, minutes, lessons done and drop-off by lesson from `lesson_progress`, beside the GHL workflow, marking the switch day | C2 live | Two weeks of daily reports where the app figures and the GHL figures for the same buyers are compared and every gap explained; then the GHL progress workflow is switched off and archived (JSON saved first) |
| C4 | **The words and the switch.** Through `adzup-email-marketing` and `adzup-legal`: the announcement email to existing buyers, the 4 delivery emails in "FE - CCF and Bump - Delivery" pointing to the app, the portal's Start Here, each portal lesson replaced by one "Open this lesson in the app" button (the course, its thumbnails and the access workflows stay). Sent through the main Resend account over several days, checking its daily and monthly limits first; the sign-in code emails go through the same account. The promise check of `Course_in_Members_Portal.md` section 6 step 7 on every sales page, ad and email first | C2 live | Every word approved by Cliff and passed by the legal check; nothing sent before his yes; every portal lesson's button opens the right app lesson; the send log shows every buyer emailed once |
| C5 | **The app as the one place to cross-sell.** Every Lean Guitarist offer shown to buyers inside the app, at its normal price from the Baserow Offers list (table 812), with its buy button to its checkout; owned products open, the rest locked cards; "Recommended next" at the natural points; the portal links into it. Its own plan and mock-up first, shown to Cliff; prices only from the Offers list (`Members_Hub.md` section 3); the offer check before go-live | C2 live | Cliff's yes to its plan; each card shows the Offers list price and promise and reaches the right checkout in Live mode (stopped before paying); an owner sees the product open; the offer check passes |

Waves: C0 and C1 at once; C2 when both are done; C3, C4 and C5 when C2 is live.

## 4. Data

- `access.product_keys text[]` (C0, `docs/sql/006-c0-products-owned.sql`): what each buyer owns, one key
  per product: `core-chord-formula`, `finger-autopilot`, `rhythm-range-system`,
  `1-on-1-coaching`, and for any product sold later its name in lower case with dashes. Written by the
  copy job `WvxWqs9KksQIG7fd` from Baserow Events (table 858, Kind Purchase and Refund); the rules are in
  `tools/n8n/c0-owned-products.js`. An order refunded in full gives nothing; Same Day Guitarist is not
  a product in the app (Cliff, 22 Dec 2026) and its order gives `core-chord-formula` only; the club is not a product (club access stays `club_until`). A refund
  that cannot be tied to an order, or whose order has no usable amount, removes nothing and is listed in
  the job's output for a person. When the purchases cannot be read the job leaves the column as it was.
- `public.owns_product(p_product text) returns boolean` (C0): does the signed-in player own this product.
  False when a signed-in player does not own it. Anonymous (signed-out) calls are refused with a
  permission error, so the app asks for sign-in first.
- `public.my_products() returns text[]` (C0): every product the signed-in player owns, empty when they own
  none. Anonymous calls are refused the same way.
- `lessons`: C2 adds the product a lesson belongs to; null means the club library.
- `lesson_progress`, `exercise_progress`, `practice_log`: unchanged; they carry the course too.
- Baserow table 876: the product is the existing `Course` field (Core Chord Formula, Finger Autopilot, Rhythm Range System; club rows say G4 Senior Level 1). C1 added no field. The lesson's words are in `Lesson words (portal)` as the portal's HTML, the module in `Module`, the Vimeo id in `Vimeo id`, and the PDFs in `Downloads` (Bonus Vault card). C2: the two club n8n jobs that copy cards must filter on Course (adzup-framework PR #613) or they would copy these 12 cards into the club library.

## 5. Needs confirmation

- Answered by C0 (5 Dec 2026): Baserow Buyers (table 857) has no field per bump. Each purchase is an
  event in Events (table 858) whose Product is the GHL order's name, for example "Core Chord Formula +
  Rhythm Range System @ $12 + Finger Autopilot @ $32"; Buyers' "Products owned" joins those names and
  ignores refunds, which are separate Refund events naming the order. C0 reads the events, not Buyers.
- Which address the Supabase sign-in codes are sent from today, and whether that is the main Resend
  account (C4).
- Whether any live ad or page plays these Vimeo videos (C4, before anything on Vimeo changes).

## 6. Build tracker

| # | Status | Session | Pull request | Preview tested | Notes |
|---|---|---|---|---|---|
| P1 | Done (23 Dec 2026): merged as `ee0dfa8` and live, cache `ccf-toolkit-v43`. The emails half is merged as files (adzup-framework pull request 398); the new wording of emails 1, 2 and 4 has been live in the email job since 23 Dec 2026, 7:13am Brisbane time (n8n `N6wBPknHd4yHPXgO`, version `0b49df8d`) | LG: plan moving all course content into the app | [#51](https://github.com/adzup-io/lean-guitarist-app/pull/51) | Unit tests; click test passed on the local copy, the preview and the live app (run 51161728697); 19 signed-in screens at 360 px on the live app, none of the old words. Fresh reader's read against app_build: 9 checks, 9 pass, 0 fail, 0 ask, 0 not checked, commit `7adb11e` | Kept: the reminder preview line in `js/reminders.js`, because it repeats the reminder email. Cliff, 22 Dec 2026, on the "Day N" and "21-day plan" lines left in app emails 1 to 5 and the reminder: "No, leave them" |
| C0 | Done: merged 12 Dec 2026 with Cliff's yes after 3 outside-check rounds; SQL and n8n job live | c0-buyer-products (worktree c0-buyer-products-impl-1408ef) | #2 (was Adzup-Aus #45) | Not app code: database tested in PGlite (`tests/sql/c0-products.test.mjs`), rules 38 of 38 (`tests/c0-products.test.js`), SQL run in Supabase by Cliff 5 Dec 2026 and the per-key check 9 Dec 2026, copy job live; live signed-in check 9 Dec: a Core Chord Formula only buyer owns no bump, a buyer of all three owns all three, signed-out refused | Live run: 1,001 rows, owners Core Chord Formula 990, Finger Autopilot 203, Rhythm Range System 183, Same Day Guitarist 5, 1-on-1 Coaching 3; 12 orders refunded in full give nothing. 5 buyers across products match their GHL orders. GHL tags vs owners (people): `ccf sale` 989 vs 983, `finger autopilot` 201 vs 199, `rhythm range system` 180 vs 179; every difference is a buyer refunded in full who still has the tag, one staff contact tagged without a purchase, or Cliff's test purchase that has no tags. 8 buyers whose app email differs from the order email are paired inside the n8n job only (never in this repo) |
| C1 | Done (9 Dec 2026) | c1-ccf-intake (worktree c1-ccf-intake-08f6a8) | docs only; adzup-framework PR #613 (Course filter on both club n8n jobs) merged 9 Dec | Bunny and Baserow checked; no app preview | 10 videos on Bunny library 825533, each finished at its full length with English captions; 12 cards in table 876 (rows 74 to 85, Brand LEA112, Course = the product name, Status Hosted, or Card written for Welcome and Bonus Vault, which have no video); every card's words match its live portal page; the 6 PDFs are in private storage printables/core-chord-formula/ and open; the getting-started sheet stays a link. Playback in a browser was not tested because Bunny's token security refuses an unsigned address. Working files in ~/.adzup-video-builds/lg-ccf-app-intake/ |
| C2 | Done (17 Dec 2026). Merged 14 Dec 2026 (cache v34) on Cliff's "merge PR11"; went live 17 Dec 2026: SQL 007 run in Supabase (the live functions matched the repo first), n8n `X4nhFUO5j057yowI` published (version `86bf1677`, also locked to the run key with the global error handler), and the no-video fix merged (cache v37) | c2-course-shelves; c2-no-video-lessons | [#11](https://github.com/adzup-io/lean-guitarist-app/pull/11), [#19](https://github.com/adzup-io/lean-guitarist-app/pull/19) | Live app, 17 Dec: a course owner sees the Core Chord Formula, Finger Autopilot and Rhythm Range System shelves, and every course video plays; Welcome and the Bonus Vault show no player box; the vault PDF opens. A Finger Autopilot owner sees only that shelf. A non-owner, and a library opened by hand, get "product" for a course video and no PDF. Signed out: 135 club lessons and no course cards. Club lesson 68 plays. Click test passed on the #19 preview | Fresh reader passed the n8n change (round 3). Outside check passed #19 in round 2. The live job had copied the course cards as club lessons until the publish (self-fix log, adzup-framework #274) |
| C3 | Not started | | | | |
| C4 | Not started (the emails and the portal buttons). Its lesson links are merged to `main` on Cliff's yes (18 Dec 2026, cache `ccf-toolkit-v40`) | lesson-deep-link | [#23](https://github.com/adzup-io/lean-guitarist-app/pull/23); round 3 fixes in [#33](https://github.com/adzup-io/lean-guitarist-app/pull/33), merged into `lesson-deep-link` 18 Dec 2026 | Unit and click tests; the preview with the test accounts (17 Dec 2026); the tab cases in real tabs on the preview with the test buyer, 16 of 16 rows (18 Dec 2026, commit `c370289`); the click-through on the live app is reported in a comment on #23 | `https://app.leanguitarist.com/#lesson-<id>` opens one lesson (`js/deeplink.js`); the id is the card's row id in Baserow table 876 (course and bump cards: rows 74 to 85). Signed out, the lesson is kept for an hour through the code or the emailed link; a locked or unknown id stays on the Lessons tab. Outside check: 3 rounds on #23 (17 Dec 2026), the third not passed. Its two findings about tabs (another tab erasing the waiting lesson; the plain app in another tab taking it) are fixed in #33 (18 Dec 2026, unit and local click tests, tabs included) and proven on the preview. Its open item, proof of sign-in with a real code and a real emailed link, was put to Cliff, who said to merge (18 Dec 2026). Still not tested: the real 6-digit code and the real emailed link with a working inbox, a real phone |
| C5 | Built, waiting on Cliff: PR #22 open, not merged (19 Dec 2026) | Built, waiting on the merge order (after PRs 7, 50, 51, 18) and Cliff's yes through LEA112 Re-launch: PR #22 open, not merged (23 Dec 2026) | 19 Dec 2026: full click test passed on GitHub and section 13 (offers) passed on the preview at `058e662`; preview walked with the 4 live offers, as a club member and as a buyer outside the club. Later commits: results in the comments on #22 | 19 Dec 2026: full click test passed on GitHub and section 13 (offers) passed on the preview at `058e662`. 23 Dec 2026, after the course rows were ticked: preview walked with the 7 live offers as a buyer (Core Chord Formula $67, Finger Autopilot $32, Rhythm Range System $27, each to its own course checkout; no funnel price, no free call) and as a club member (the three courses and the club open); the three checkouts opened without paying at $67.00, $32.00 and $27.00, live mode. Later commits: results in the comments on #22 | Plan and mock-up: https://claude.ai/artifact/ESuxVs86kqUwG4P6wVc5jX (v5). In-app prices set by Cliff 9 Dec: Finger Autopilot $47, Rhythm Range System $27 (Offers rows 484, 485), Core Chord Formula $67 (row 497; its $67 checkout exists, link on the row). Live now through n8n eKqPLKDnpvGn0a0f and SQL 008: club, teacher check, 4 teacher checks, Coaching Room. Held unticked for Cliff: rows 497, 484, 485 (the GHL Finger Autopilot and Rhythm Range System offers charge $32 and $15, not $47 and $27). Portal lesson "Everything in the Lean Guitarist app" in Draft. Open after round 3: course flows not walked on the preview until the course rows are ticked; a checkout opened from the browser's menu shows no wait card. Cards: picture, name, one line, one button with the price; card pictures from the portal's course pictures, the rest made to match (Cliff 11 Dec); sixth read, 23 Dec: "19 checks, 15 pass, 2 fail, 0 ask, 2 not checked" at `91a3193` (both fails fixed: Same Day Guitarist also caught by name; this row) | Plan and mock-up: https://claude.ai/artifact/ESuxVs86kqUwG4P6wVc5jX (v5). Prices outside the funnel set by Cliff 23 Dec: Core Chord Formula $67 (row 497), Finger Autopilot $32 (row 484, replacing his $47 of 9 Dec), Rhythm Range System $27 (row 485, his 9 Dec figure); the app never shows or links to the funnel prices ($9, $32 with CCF50, $12) and mentions no free call. Live now through n8n eKqPLKDnpvGn0a0f and SQL 008: club, teacher check, 4 teacher checks, Coaching Room and the three courses (rows ticked 23 Dec; the GHL Rhythm Range System course offer changed from $15 to $27 the same day). Same Day Guitarist is never shown (Cliff 22 Dec; refused by key or name in the job and the app). Portal lesson "Everything in the Lean Guitarist app" in Draft. Not yet proven: a real purchase through an app checkout reaching the buyer list. Cards: picture, name, one line, one button with the price; card pictures from the portal's course pictures, the rest made to match (Cliff 11 Dec) 
