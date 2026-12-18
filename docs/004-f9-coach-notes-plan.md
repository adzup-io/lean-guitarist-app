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
`KCqh1kWcFWG4IjPd`, tag LEA112: an unpublished draft, switched off, never run. Its webhook path has a
random ending that is kept only in n8n (this repository is public, so the file keeps the placeholder
`SET-A-RANDOM-ENDING`). Read back the same day: its 17 nodes and 16 links equal the file's, and n8n's
validation found 0 errors.

1. **From the app:** a POST webhook, open only to app.leanguitarist.com and leanguitar.netlify.app.
2. **Check the numbers:** the gate in section 4. A bad body is refused with 400.
3. **Who is signed in:** Supabase `/auth/v1/user` with the player's token.
4. **On the buyer list:** the email is looked up in `access`.
5. **Notes in the last 24 hours:** counted in `coach_notes`. Over 40 notes from the AI model for one
   player in 24 hours, n8n answers "no note" and the app's rules write it.
6. **Write the note (Kie):** `POST https://api.kie.ai/claude/v1/messages`, model `claude-haiku-5-5`,
   160 tokens at most, 3.5 seconds at most, no retry. This is the same address, model and credential
   ("ADZ | Kie | all ai billing") as the live job "Adzup | Client media - AI sort".
7. **Check the note:** the wording rules in section 5.
8. **Save the note:** one row in `coach_notes`, keyed by the measurement's id, so a note asked for
   twice is stored once.
9. **Send the note** back to the app.

The table is drafted in `docs/sql/008-f9-coach-notes.sql`: only n8n writes; a player on the buyer
list reads their own notes and can change nothing. It has not been run: on 18 December 2026 a
signed-out request for `coach_notes` answered 404, "Could not find the table".

**Cost.** Not measured: no call has been made. Each note is one small request (about 500 tokens in,
160 out at most). The first test run reads the real cost per note from Kie's answer, and the 40-a-day
cap is set from it.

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

3. The `coach_notes` table: the SQL is run in the Supabase SQL editor (it only adds a table). Cliff
   approved it on 18 December 2026. Not run yet: the run of 18 December 2026, 2:10pm, had no browser signed
   in to Supabase (see the report of that time in `Instructions/reports/`).
4. The n8n job: built on 18 December 2026 as an unpublished draft (`KCqh1kWcFWG4IjPd`), read back and
   validated. Still to do: its test runs (a drill, a chord check and a strum body, a body with a text
   field, a bad token; at most 10 paid Kie calls, approved by Cliff on 18 December 2026), the fresh
   reader, then publishing; its address then goes into `F9_CFG.url` in `js/f9.js`. Until then every
   note is a rules note and nothing is sent. The test runs need the table and n8n's editor.
5. `adzup-legal` on the wording players see: the fixed rules notes, the card's lines and the
   instructions given to the AI model.
6. The real cost per note, from the first test call, and the daily cap set from it.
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
| The model is `claude-haiku-5-5` through Kie | The requirement names Kie; this is the model and route a live job already uses |
| F9 adds no lock of its own: whoever can finish a measured exercise gets its note | The requirements put every tool beyond the chord chart and the songs behind the club (section 1, "Free and paid plans"), so the lock belongs to the exercise, and a note follows it. n8n still checks the player is on the buyer list |
