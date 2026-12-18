# F9 build plan: coach notes after every exercise

Written 18 December 2026 on branch `f9-coach-notes-impl`, from the instruction "Lean Guitarist app F9
coach notes, preparation and build on its own branch" (Cliff, 18 December 2026). The requirement is
row F9 of `docs/001-app-next-version-prd.md`, section 5:

> Coach notes after every exercise (numbers from the phone, words from an AI model through n8n and
> Kie), and "what your coach has seen improve". Done means: a note appears within a few seconds;
> only numbers are sent.

**Status: prepared, not live.** Everything that does not need F8's code is built and tested on this
branch. Nothing here is loaded by the app yet, so merging this branch changes nothing a player sees.
What waits, and on what, is in section 7.

## 1. Where F9 stands, and what it needs from F8

F9 was not started before this branch: its tracker row says "Not started", and there was no branch,
file or n8n job for it. Wave 3 puts F9 after F6 (live since 1 December 2026) and F8 (built in pull
request 16, not merged).

F9 needs four things from F8:

| What | Where it is in pull request 16 | How F9 uses it |
|---|---|---|
| The strum numbers | `js/f8.js`, `flushRun`: `msAdd("strum", name, {c, on, of, e, l, m, r, x, p, md}, bpm)` | The note for a strum run is written from `on`, `of`, `e`, `l`, `m` and the tempo |
| The place for the strum note | `#f8Result` (the round's result) and `#f8Trend` (timing over time, on the Strum tab) | The note card goes into the first of the two that is on the page |
| When a run is saved | A run is saved when the next run starts, the coach closes or the app goes to the background | The strum note can only appear then, so it shows on the Strum tab's timing card, not on the coach screen |
| `index.html` and `sw.js` | Pull request 16 adds its own lines to both | F9's four lines go in after F8 merges, so the two never clash |

Everything else F9 uses is already on `main`: the measurement store (`msAdd`, `msView` in
`js/drill.js`), the chord drill's and chord check's result cards, and the sign-in token.

## 2. The note after each exercise

1. An exercise saves its numbers with `msAdd`. `js/f9.js` wraps `msAdd`, so every measured exercise
   gets a note without a change to that exercise's own file: the chord drill, the chord check, and
   F8's live coach once it is merged.
2. `js/f9-engine.js` turns the saved numbers and the player's earlier ones into **facts**: whole
   numbers and fixed codes only (section 4).
3. A card headed "Coach note" appears under the exercise's own result. It says "Your coach is
   writing a note..." while the app asks n8n.
4. n8n asks an AI model through Kie for one short note and checks it against the wording rules
   (section 5). The app checks it again and shows it.
5. If no note comes back within 4 seconds, or the note breaks a rule, or the player is offline, the
   card shows a note written by the app's own rules from the same facts. The player always gets a
   note within a few seconds; they are never shown an error.

| Exercise | Numbers used | A rules note reads |
|---|---|---|
| Chord drill (F6) | Changes this minute; earlier scores for the pair: how many, the last, the best, the average of the last 5 | "25 changes between G and C, up 3 on your best of 22. Your hands are learning this change." |
| Chord check (F12) | Strings in the chord, strings that rang, how many were muted, wrong or not heard, the string that fails most often lately | "5 of 6 strings rang on G. The A string is the one to watch: press with the fingertip, just behind the fret." |
| Strum run (F8) | Strums on the beat, strums counted, early, late, missed, beats a minute | "On the beat for 39 of 48 strums at 90 beats a minute. Most of the others came early, so let the click lead you." |
| Tuner, takes | None saved yet | No note |

Notes are kept on the device (the latest 60). Notes written by the AI model are also saved in
`coach_notes` by n8n.

## 3. "What your coach has seen improve"

A card at the foot of the Campfire Ready screen (reached from the three figures on Home). It is
worked out on the phone from the player's saved numbers, with no AI model and no cost:

- one line per chord pair, chord or strum timing that got better between the player's first tries
  and their latest ones (the average of up to 3 at each end);
- only where there are tries on at least 2 different days;
- the biggest gain first, 5 lines at most;
- then the latest coach note, and the line "Worked out from your scores only. The app never records
  or sends sound."

Example lines: "G ↔ C changes: 16 to 24 a minute since 1 December." "G chord: 59% to 100% of strings
ringing since 1 December."

## 4. Only numbers are sent

The app sends n8n this, and nothing else:

```json
{ "v": 1, "id": "<the measurement's id>", "k": "drill", "l": "G-C",
  "f": { "days7": 3, "v": 25, "ear": 0, "n": 3, "prev": 22, "best": 22, "avg": 18 } }
```

- `f9PayloadOk` is the gate. It runs on the phone before sending and again in n8n, from the same
  code. It allows a fixed list of keys for each kind of exercise, each a whole number in a set
  range. The label is one of the 6 chord pairs, or a chord name (at most 7 characters, matched
  against a pattern), or empty for strum.
- Anything else is refused: an extra key, text where a number belongs, a fraction, a nested value,
  an unknown kind, more than 600 characters.
- No sound, no email, no name and no free text is in it. The player is identified by their sign-in
  token in the request's header, which n8n checks with Supabase; n8n never trusts an id or email in
  the body.
- The AI model receives the fixed instructions and the kind, label and facts. It does not receive
  the measurement's id, the player's id or their email.

## 5. The wording rules for a note

`f9NoteOk` checks every note from the AI model, in n8n and again on the phone:

- 20 to 280 characters, 1 to 3 sentences, plain text, no line break, no markup, no emoji;
- at least one number from the facts, and no number that is not a fact or the gap between two facts
  (so the model cannot invent a score);
- no link, no email address, no money, no question;
- none of these subjects: a guarantee or promise, health, pain or injury, refunds, buying, prices,
  the club or an upgrade, being an AI, having heard or recorded the player.

A note that breaks a rule is dropped and the rules note is shown. The rules notes are fixed
sentences in `js/f9-engine.js`; they have not been through `adzup-legal` yet (section 7).

## 6. The n8n and Kie route

The job is `tools/n8n/f9-coach-note.json` (17 nodes), written by `tools/n8n/f9-coach-note.make.js`.
Since 18 December 2026 it exists in n8n as **"LEA112 | App - coach note (on each exercise)"**, id
`KCqh1kWcFWG4IjPd`, tag LEA112: an unpublished draft, switched off, run only from n8n's editor as
test runs (below). Its webhook path has a
random ending that is kept only in n8n (this repository is public, so the file keeps the placeholder
`SET-A-RANDOM-ENDING`). Read back the same day: its 17 nodes and 16 links equal the file's, and n8n's
validation found 0 errors.

1. **From the app:** a POST webhook, open only to app.leanguitarist.com and leanguitar.netlify.app.
2. **Check the numbers:** the gate in section 4. A bad body is refused with 400.
3. **Who is signed in:** Supabase `/auth/v1/user` with the player's token.
4. **On the buyer list:** the email is looked up in `access`.
5. **Notes in the last 24 hours:** counted in `coach_notes`. Over 40 notes from the AI model for one
   player in 24 hours, n8n answers "no note" and the app's rules write it.
6. **Write the note (Kie):** `POST https://api.kie.ai/claude/v1/messages`, model `claude-haiku-4-5`,
   160 tokens at most, 3.5 seconds at most, no retry. This is the same address and credential
   ("ADZ | Kie | all ai billing") as the live job "Adzup | Client media - AI sort". That job's model,
   `claude-haiku-5-5`, was the first choice here: on 18 December 2026 Kie answered it with "Internal
   error, please try again later" on 4 test calls of 4, so the job asks `claude-haiku-4-5`, which answered.
7. **Check the note:** the wording rules in section 5.
8. **Save the note:** one row in `coach_notes`, keyed by the measurement's id, so a note asked for
   twice is stored once.
9. **Send the note** back to the app.

The table is drafted in `docs/sql/008-f9-coach-notes.sql`: only n8n writes; a player on the buyer
list reads their own notes and can change nothing. **It was run on 18 December 2026** in the Supabase
SQL editor and read back: 9 columns, row level security on, the one policy "coach_notes: read own rows"
(select, signed-in players), read rights for signed-in players only and full rights for the server key.
A signed-out request to read it, and one to write to it, both answer 401 "permission denied".

**Test runs, 18 December 2026** (from n8n's editor, the job unpublished; the app's test buyer's sign-in
token; 9 paid Kie calls of the 10 approved). The test rows were deleted afterwards.

| Test | Answer | Time, request to answer | Kie's count |
|---|---|---|---|
| A body with a text field (`name`) | 400, "unknown key name"; nothing passed on | 0.7 s | no call |
| A bad sign-in token | no note, "not signed in"; Kie not asked | 1.7 s | no call |
| Drill, `claude-haiku-5-5`, 4 calls (3 request shapes) | no note: Kie's "Internal error, please try again later" | 2.4 to 2.7 s | no tokens reported |
| Drill (G-C, 25, last 22) | "Nice work on G-C today—you hit 25 changes this minute, up from 22 last time. Keep the transitions smooth and steady, and that speed will feel more natural soon." Passed `f9NoteOk` | 5.1 s (Kie 3.0 s) | 3,028 in, 183 out, 0.31 credits |
| Chord check (G, 5 of 6, last 6), first prompt | "You got 5 of 6 strings ringing on the G chord today—that's solid progress from last time. The second string is giving you trouble most often lately, so give that one a little extra attention when you practice." Passed `f9NoteOk`, but wrong: 5 is down from 6, and it should name the A string | 3.9 s (Kie 2.4 s) | 3,030 in, 237 out, 0.33 credits |
| Strum (39 of 48, 81%, last 63%) | "You nailed 81 percent of the strums on the beat today, up from 63 last time. Keep that steady tempo going, and try tightening up those early strums next session." Passed | 4.0 s (Kie 2.2 s) | 3,029 in, 180 out, 0.32 credits |
| Chord check again, prompt tightened | "You got 5 of 6 strings ringing today—that's solid. The A string is still the tricky one, so give it a little extra focus next time you work on G." Passed | 13.5 s at the Mac; the run itself took 4.9 s in n8n (Kie 3.3 s) | 3,035 in, 165 out, 0.33 credits |
| The drill's measurement id again | A new note came back; `coach_notes` still held one row for that id | 5.5 s (Kie 3.2 s) | 3,034 in, 126 out, 0.32 credits |

What the runs showed:

- **Rows.** Each good call stored one row; the repeat stored none. A repeat still asks Kie and pays for
  a second note that is never stored.
- **Speed: too slow for the app's 4 second wait.** Of 5 good calls, 2 answered in 4.0 seconds or less.
  Kie takes 2.2 to 3.3 seconds; the three Supabase reads and the save add 1.1 to 1.6 seconds; the trip
  from the Mac added about 0.5 seconds. The Kie step's own limit is 3.5 seconds, and two calls came
  within 0.3 seconds of it. Proposed, not done: the app waits 7 seconds, not 4; the job answers the
  app before it saves the row, and reads the buyer list and the day's count side by side (about 0.5
  seconds saved); the Kie limit goes to 5 seconds.
- **Wording.** The first chord check note called a lower score "progress" and named the string by its
  number. Two lines were added to the instructions (say a lower score plainly; name the string by its
  letter) and the retest was right. The wording rules passed the wrong note, because its numbers were
  all facts: `f9NoteOk` cannot tell "up" from "down".
- **Kie counts about 3,030 tokens in** for instructions of about 550 tokens, and more than 160 tokens
  out, so Kie adds its own text and does not hold the 160 limit. The cost is what Kie reports.

**Changes made after those runs, 18 December 2026 (in the files and in the unpublished draft; not yet
retested in n8n, so the speed they give is not measured and the app's wait is still 4 seconds):**

- **Speed.** The job now has 18 steps. One step sends four reads to Supabase together: who the token
  belongs to, the buyer list, the player's notes in 24 hours, and a note already saved for this
  measurement. The reads are made for the player the token names and count only when Supabase's own
  answer names the same player. The app is answered before the row is saved. Kie gets 5 seconds, not 3.5.
- **A repeated measurement id** is answered with the saved note; Kie is not asked again.
- **Up from down.** `f9NoteOk` refuses a note that uses a word such as "progress", "improved", "better",
  "up" or "higher" when today's figure is below the last one (drill: changes; chord check: strings that
  rang; strum: percent on the beat). A level score and a first score are not refused. The note Kie
  wrote on 18 December is one of the examples in `tests/f9-rules.test.js` (82 checks).
- **Still to do:** the retest from n8n's editor (the refusals, the three good bodies, the same id
  twice), then the app's wait in `js/f9.js` set to the smallest whole second that covers the good
  calls, 7 at most, and `tests/click/f9-real.mjs` changed to match.

**Cost.** Kie charged 0.31 to 0.33 credits for each note. At US$0.005 a credit (adzup-framework
`Workflow_Inventory.md`, the Kie credential's line) that is **US$0.0016 a note**; the 5 notes of the
test cost 1.61 credits, under US$0.01. The failed calls reported no charge.

**The daily cap stays at 40** (recommended). At this cost the cap is a stop for a fault or misuse, not a
budget: a player who reached it every day would cost US$0.064 a day, about US$1.90 a month, and a
player with 5 notes a day costs about US$0.24 a month.

## 7. What is built, and what waits

**Built and tested on this branch**

| File | What it is |
|---|---|
| `js/f9-engine.js` | The rules: facts, the gate, the rules note, the wording rules, what improved |
| `js/f9.js` | The screen part: the note card, the request to n8n, the improve card |
| `css/f9.css` | Its styles |
| `tools/n8n/f9-coach-note.json`, `tools/n8n/f9-coach-note.make.js` | The n8n job draft and the file that writes it |
| `docs/sql/008-f9-coach-notes.sql` | The `coach_notes` table draft |
| `tests/f9-rules.test.js` | 70 examples with sample numbers, the n8n nodes' code included |
| `tests/sql/f9-coach-notes.test.mjs` | 19 checks of who may read and write notes |
| `tests/click/f9-real.mjs` | 22 checks in a real browser, with real taps through the chord drill |

**Waits for F8 to merge**

1. The four wiring lines. In `index.html`: `<link rel="stylesheet" href="css/f9.css">` in the head, and
   `<script src="js/f9-engine.js"></script>` then `<script src="js/f9.js"></script>` before
   `js/main.js`. In `sw.js`: the three files added to `ASSETS`. The cache version is set at merge time.
2. The strum note on a real F8 run: check F8's numbers and its two places on the merged code, and add
   the F9 checks to `tests/click/click-test.mjs` so CI runs them.

**Waits for other things**

3. Done 18 December 2026: the `coach_notes` table exists (section 6). It holds no rows.
4. The n8n job: built on 18 December 2026 as an unpublished draft (`KCqh1kWcFWG4IjPd`), read back,
   validated and tested (section 6). The speed changes, the saved-note answer and the up-or-down rule
   were then made in the files and the draft. Still to do before it is published: the retest of those
   changes from n8n's editor and the app's wait set from it (section 6), a second look at
   `claude-haiku-5-5` on Kie, its description in n8n, and the fresh reader. Its address then goes into `F9_CFG.url` in
   `js/f9.js`. Until then every note is a rules note and nothing is sent.
5. `adzup-legal` on the wording players see: the fixed rules notes, the card's lines and the
   instructions given to the AI model.
6. Done 18 December 2026: the cost is US$0.0016 a note and the daily cap stays at 40 (section 6).
7. Reading old notes on a second device from `coach_notes` (the notes show on the device that made
   them; the table makes the rest possible).
8. The preview test with a buyer-style account, the outside check, and the live click test, as every
   feature gets.

## 8. Choices made in this plan

Each is the plan's own choice where the requirements say nothing; any of them can be changed before
F9 is wired in.

| Choice | Why |
|---|---|
| A rules note stands in when the AI model is slow, offline or breaks a rule | "A note appears within a few seconds" must hold with no network, and a player is never shown an error |
| "What your coach has seen improve" is worked out on the phone, with no AI model | The lines are figures; a model adds cost and the risk of a made-up number |
| The improve card sits at the foot of the Campfire Ready screen | It is the app's progress screen, and F9 can add itself there without changing another feature's file |
| At most 40 AI notes for one player in 24 hours | A cost stop; a drill is a minute long, so real practice stays far under it |
| The model is `claude-haiku-4-5` through Kie | The requirement names Kie. `claude-haiku-5-5`, the model a live job uses on the same route, answered "Internal error" on every test call on 18 December 2026; `claude-haiku-4-5` answered |
| F9 adds no lock of its own: whoever can finish a measured exercise gets its note | The requirements put every tool beyond the chord chart and the songs behind the club (section 1, "Free and paid plans"), so the lock belongs to the exercise, and a note follows it. n8n still checks the player is on the buyer list |
