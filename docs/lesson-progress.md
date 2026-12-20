# Lesson progress: where completion is stored and saved

This note records where a lesson's completion state lives and how it is saved. Every claim cites
the file and line it rests on. Line numbers are from the files as they stood on branch
`factory/lesson-progress-doc`.

## 1. The two places progress is kept

1. **Supabase, the account's copy.** Table `public.lesson_progress`, one row per signed-in player
   per lesson. The completion date is the column `done_at` (`docs/sql/004-fl-lessons.sql:228`,
   where the table is created; `done_at` is declared at line 234 as "ticked done (90% watched, or
   by hand); null = not done"). Row-level security limits each player to their own rows and to
   buyers (`docs/sql/004-fl-lessons.sql:245-263`).
2. **localStorage, this device's mirror.** Progress is kept per signed-in user under the key
   `lg_lesson_prog:<user id>` (`js/lessons.js:72`). It is read at `js/lessons.js:76` and written at
   `js/lessons.js:78`, every time progress changes on this device.

## 2. Reading progress

- `loadProg()` reads the account's rows from the table `lesson_progress`
  (`js/lessons.js:79-88`; the select is at line 88).
- It merges them with any unsaved local changes (`js/lessons.js:94-100`), then writes the merged
  record to localStorage (`js/lessons.js:102`, via `progKeep()`).
- A done lesson is one whose `done_at` is set. `isDone()` checks this (`js/lessons.js:115`).

## 3. Saving progress

- `save(id)` queues a save for one lesson (`js/lessons.js:126-131`). `doSave(id)` does the work
  (`js/lessons.js:132-156`).
- The save goes through the database function `public.lesson_progress_save`, called as an RPC at
  `js/lessons.js:138`. The function itself is defined at `docs/sql/004-fl-lessons.sql:305`. The
  comment above it (`docs/sql/004-fl-lessons.sql:292-303`) explains that it joins the seconds
  watched to the account's record in one step, so two devices saving together do not undo each
  other.
- The function takes a `p_mark` argument: `'done'` (by hand), `'undo'` (by hand), `'auto'` (90%
  watched) or null (no change to the done date). Any other value raises an error
  (`docs/sql/004-fl-lessons.sql:313`).
- The function writes into `public.lesson_progress` and returns the stored record
  (`docs/sql/004-fl-lessons.sql:321-343`).

## 4. Marking a lesson done or undone by hand

- `setDone(id, on)` sets `mark` to `"done"` or `"undo"` and sets or clears `done_at`
  (`js/lessons.js:158-161`; the change is at line 159). An undo also clears the watched seconds
  (`js/lessons.js:159`, `if(!on) x.seen=""`).
- It then calls `save(id)` (`js/lessons.js:160`).
- In the database, an undo clears `done_at`, clears the watched record, and raises `rev` by one
  (`docs/sql/004-fl-lessons.sql:323-331`).

## 5. Completing a lesson at 90% watched

- The threshold is a constant: `FL_DONE_SHARE = 0.9` (`js/lessons.js:14`).
- While the player plays, `onTime()` checks the share watched and, once it reaches the threshold
  for a lesson not yet done, sets `done_at` and `mark: "auto"` (`js/lessons.js:207-208`). It then
  saves and shows "Lesson done" (`js/lessons.js:209`).
- The database also ticks the lesson when the joined watched seconds reach 90% of the lesson's
  length, so two devices that each watched part of a lesson tick it together
  (`docs/sql/004-fl-lessons.sql:334-341`; the threshold `ceil(0.9 * seconds)` is at line 337).
- A save from an older revision adds no seconds and no automatic tick
  (`docs/sql/004-fl-lessons.sql:317-320`, `336`), so an undo made on another device sticks.

## 6. Summary of the flow

| Step | Where |
|---|---|
| Player watches; seconds recorded | `js/lessons.js:194-197` (`addSeen`) |
| 90% reached on this device | `js/lessons.js:207-208` |
| Mark done or undo by hand | `js/lessons.js:158-161` (`setDone`) |
| Save to the account | `js/lessons.js:126-156` (`save`, `doSave`) → RPC at line 138 |
| Database saves and may tick at 90% | `docs/sql/004-fl-lessons.sql:305-345` |
| Local mirror written | `js/lessons.js:78` |
| Account copy read | `js/lessons.js:88` |
