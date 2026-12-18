# Instruction: Lean Guitarist app F9 coach notes, preparation and build on its own branch

- **Goal:** prepare and, where it can be done without F8 merged, build F9 (coach notes after every
  exercise) on its own branch, so it is ready when F8 (open PR #16) is merged.
- **Asked by:** Cliff, 18 December 2026, 12:35pm Brisbane time.
- **Status:** in progress (everything that does not need F8 is built and tested on branch `f9-coach-notes-impl`, draft pull request 27 in `lean-guitarist-app`; the rest waits for F8, pull request 16, to merge)
- **Ledger row:** 207 (also tracked in `lean-guitarist-app` `docs/001-app-next-version-prd.md` section 6, row F9)

Format: `Instructions/README.md` in adzup-framework. This file was a local draft until 18 December 2026, when the first run added it to GitHub by pull request.

## 0. Inputs from Cliff, up front

Ask for everything this run may need in one message, before any other work. Secrets go into a
masked field, the vault or the service that holds them, never into chat and never into a file in git.

- **Approvals already given:** see the scope below. Do not ask for them again.
- **GitHub write access** to push this session's own branch and open a pull request. If the session
  cannot push, it keeps its work in its branch locally, says so in the end-of-run report, and puts
  the report in the ledger handover note.
- **Ledger write access:** the run key the pending work job uses, read the way
  `Tools/pending_work.py` and `Tools/adzup_keys.py` read it (`Framework/Overseer/Pending_Work.md`).
  If it cannot be reached, ask Cliff once, up front, through the masked field or the vault.
- **Never asked, never done:** sending any email or message, publishing or switching on an ad,
  changing a budget, merging any pull request, publishing an n8n change, changing a price.

- **Access:** `adzup-io/lean-guitarist-app`.

## Scope and branch

- Branch: `f9-coach-notes-impl` in `adzup-io/lean-guitarist-app`, off `main`. Do not push to PR #16's branch.
- May add: new `js/` and `css/` files for F9, tests, and an n8n JSON draft for the coach note job.
- Dependency: wave 3 says F9 starts after F6 and F8. F8 is built in open PR #16 but not merged.
  Build only what does not depend on F8's code, and keep F9 code in its own files.

## Parallel running (read before starting)

Other Claude Code sessions may be running jobs from `Instructions/2026-12-18-*` at the same time.
To keep them apart:

- Work only on the branch named in the scope below. Never push to `main`, and never push to
  another session's branch or to an existing pull request's branch.
- Change only the files the scope lists. Do not edit shared tracker files (the build trackers in
  `lean-guitarist-app` `docs/001-app-next-version-prd.md`, `docs/002-ccf-course-in-app.md` and
  `docs/003-stuck-feedback-loop.md`), `Workflow_Inventory.md`, or another job's files. Put any
  proposed tracker change in your report instead.
- Write your progress and report only in this file's own report folder (section 4).
- n8n is read-only for this run: read and export workflows, never save, publish, activate or run
  one that changes anything. New n8n jobs are written as JSON files on your branch.
- Plaza Works is excluded.

## 1. Read first

1. `adzup-rules` `OPERATING_RULES.md` and `CLIFF_PREFERENCES.md`; `lean-guitarist-app` `CLAUDE.md`.
2. `lean-guitarist-app` `docs/001-app-next-version-prd.md`: section 1 (coach note line), section 5 row F9, waves, section 6.
3. `skills/adzup-app-build/SKILL.md`, `Framework/App_Build/Feature_Into_Existing_App.md`.
4. PR #16 description (read only).

## 2. Autonomous steps

1. Confirm F9 is not started and list what it needs from F8.
2. Write the F9 build plan: the note after each exercise, "what your coach has seen improve", the
   n8n and Kie route, only numbers sent.
3. Build the parts that do not need F8: the n8n JSON draft, the note wording rules, tests with sample numbers.
4. If the rest can be built against `main` without touching F8 files, build it; otherwise record what waits for F8.
5. Run unit and click tests. Open a pull request, not merged. End-of-run report.

## 3. End-of-run report

In the chat, and saved as the report file in section 4:

- **Completed:** each item done, with read-back evidence (branch, commit, pull request link, test output).
- **Pending:** each item not done, and why.
- **Next steps:** exactly what input Cliff must give for each pending item, where he gives it, and
  what happens if he says nothing. If nothing is needed from him, say "Nothing needed from you."
- **Proposed tracker changes:** the lines another session or Cliff would add to the shared trackers.

## 4. Write back before stopping

Before stopping for any reason (finished, stopped part way, out of credits, out of time):

1. Commit your work to your own branch and open a pull request (not merged). Add the progress
   log line for this run to this instruction file **on your own branch only**, so parallel
   sessions do not clash on `main`.
2. Save the full end-of-run report as
   `Instructions/reports/<this instruction file name>/<YYYY-MM-DD-HHMM>-<runner>.md` on your branch,
   in the same pull request. Brisbane time; runner name letters, numbers and hyphens only.
3. Update this job's handover note on the pending work ledger (Baserow table 859, `Tools/pending_work.py`
   or the pending work job): what was asked, what is done, the single next step, what is left,
   what it waits on. Do not mark the ledger item done.
4. If GitHub cannot be written, say so in the report and put the report in the ledger handover note.

## Resume

1. Read the newest report for this job in `Instructions/reports/<this instruction file name>/` on
   this job's branch and on `main`.
2. Read this file and its progress log, then continue from the first step not marked done.
3. Write back as section 4 says before stopping.

## Progress log

| Date and time (Brisbane) | Runner and model | What was done | Status after |
|---|---|---|---|
| 18 Dec 2026, 12:45pm | Grok Bot | Draft written locally for Cliff's review. Not in GitHub yet. | not started |
| 18 Dec 2026, 2:05pm | mac (Claude Code, Fable 5.2) | Steps 1 to 3 done, 4 in part, 5 done. F9 confirmed not started; plan written (`docs/004-f9-coach-notes-plan.md`); rules, note card, improve card, n8n job draft and table draft built as new files on `f9-coach-notes-impl`, not loaded by the app; 70 rule examples, 19 database checks, 22 browser checks and the app's full click test (1,073 checks) passed; draft pull request 27 open, not merged; ledger item 207. Waits for F8 (pull request 16): the wiring lines, the table, the n8n job. Report: `reports/2026-12-18-lg-app-f9-coach-notes-prep/2026-12-18-1405-mac.md` | in progress |
| 18 Dec 2026, 2:10pm | mac (Claude Code, Fable 5.2) | Connected session, after Cliff approved the table, the unpublished n8n draft and up to 10 paid test calls. Done: the n8n job "LEA112 \| App - coach note (on each exercise)" built as an unpublished draft, switched off (`KCqh1kWcFWG4IjPd`, tag LEA112, random webhook ending kept only in n8n), read back equal to the file, validated with 0 errors. Not done: the `coach_notes` table and the test runs, because the Chrome this session reached is signed in to Google as another account and has no Supabase session, and the switch to the other open Chrome was refused by the session's permission mode. No paid call made. Report: `reports/2026-12-18-lg-app-f9-coach-notes-prep/2026-12-18-1410-mac.md` | in progress |
| 18 Dec 2026, 2:28pm | mac (Claude Code, Fable 5.2) | Same connected session, after Cliff signed in to Supabase and n8n. Done: `docs/sql/008-f9-coach-notes.sql` run and read back (9 columns, row level security on, 1 policy; signed-out read and write answer 401). The n8n draft `KCqh1kWcFWG4IjPd` tested from the editor, unpublished: text field refused with 400, bad token refused, drill, chord check and strum notes written, saved and passed the wording rules, a repeated id stored one row; 9 of 10 paid Kie calls used; the 4 test rows deleted. Found: Kie fails on `claude-haiku-5-5` (the job now asks `claude-haiku-4-5`); a note takes 3.9 to 5.5 seconds, too slow for the app's 4 second wait; US$0.0016 a note. Report: `reports/2026-12-18-lg-app-f9-coach-notes-prep/2026-12-18-1428-mac.md` | in progress |
| 18 Dec 2026, 2:35pm | mac (Claude Code, Fable 5.2) | Same connected session. Done in the files and in the unpublished draft `KCqh1kWcFWG4IjPd` (18 steps, read back equal to the file, validation 0 errors): the four Supabase reads go out together, the app is answered before the row is saved, Kie gets 5 seconds, a repeated measurement id is answered with the saved note, and `f9NoteOk` refuses improvement words when today is below last time. Tests: `tests/f9-rules.test.js` 82 of 82, the other 12 unit files, the database test 19 of 19, `tests/click/f9-real.mjs` 22 of 22. Not done: the retest in n8n's editor (the session's permission check refused the click on "Execute workflow"; it waits for Cliff's yes), so no paid call was made, the speed is not measured and the app's wait is still 4 seconds | in progress |
| 18 Dec 2026, 2:44pm | mac (Claude Code, Fable 5.2) | Same connected session, after Cliff's yes to the test-run button. Retested the 18-step unpublished draft `KCqh1kWcFWG4IjPd` from n8n's editor: text field refused with 400; bad token refused; drill, chord check and strum notes written and stored; the same id twice gave the same words and one paid call; the new rule refused a real note that called 5 of 6 "progress" after 6. Six notes took 3.3 to 4.5 seconds, so the app's wait is now 5 seconds. 7 of 10 paid Kie calls used; the 6 test rows deleted. Tests: rules 83 of 83, the other 12 unit files, database 19 of 19, F9 click test 22 of 22. Report: `reports/2026-12-18-lg-app-f9-coach-notes-prep/2026-12-18-1444-mac.md` | in progress |
