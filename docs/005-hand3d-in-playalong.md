# 005: the 3D chord hand in play-along

Status: ready to build. Written 26 Dec 2026 against `main` at 8eaba9d. Branch: `hand3d-in-playalong`.

**The job:** a player taps "Show hand" in play-along and a realistic 3D hand changes chords in time with the song.
Cliff wants this finished in one run. Ask everything once, at the start, then work to the end without stopping.

The working demo is in `tools/hand3d/web/`. How it was made, and its traps, are in `tools/hand3d/CLAUDE.md`.
`AGENTS.md` and `CLAUDE.md` in the repo root win over this file if they disagree.

---

## Part 1. Before any code: check, then ask once

### 1a. Check these first, without asking

1. Read `AGENTS.md`, `CLAUDE.md`, and what they tell you to read first.
2. Merge the newest `main` into this branch. See whether play-along, `sw.js` or the tests changed since 8eaba9d.
3. Can you push this branch and open a pull request? Do Node, Playwright and Chromium run here?
4. Run every unit test, `click-test.mjs local` and `visits.mjs` before changing anything. Write down the results.
5. Run `tools/hand3d/web` on a local server and take a screenshot. It needs cdn.jsdelivr.net.
6. Is the app test link key available (`docs/app-test-link.md`)?

### 1b. Then ask Cliff all of this in ONE message

Put any access problem from 1a in the same message, with the exact fix. Show the default for each. If he answers
"defaults", use them all.

| # | Question | Default |
|---|---|---|
| 1 | When every check passes, how far may I go? **A:** live but hidden, only people with a special link see it. **B:** live for players straight away. **C:** stop at the preview link | A |
| 2 | Who should see it once it is switched on? Everyone who can use play-along, or paying players only? | Everyone who can use play-along |
| 3 | Has a guitar teacher approved the five hand shapes (G, C, D, Em, Am)? | No, so it stays hidden |
| 4 | Five Songbook songs need G7, E, A or F. Build those chords now, or show the normal chord picture for them? | Show the normal picture |
| 5 | Should the hand be on when play-along opens, or only after a tap? | Only after a tap |

Answer A or B is Cliff's yes to merge for this pull request only, on the conditions in Part 5. If the answer to 3 is no
and the answer to 1 is B, use A and say why in the final report.

Save his answers at the bottom of this file, under "Cliff's answers", before starting.

### 1c. After that, do not ask again

- A choice about looks, wording, names or structure: take the safer option, write it down, carry on.
- Something fails: fix it. Still failing after three different tries: take the closest option that keeps play-along
  working as it does today, write it down, carry on.
- A step is blocked by access: finish everything else, then report that one step with the exact fix.
- Never do without a separate yes: change stored data, billing, what paying users get beyond question 2, messages to
  buyers, new paid services, or weakening a test so that it passes.

---

## Part 2. What to build

Use the app's own clock, songs, sounds and speed slider. **Do not bring over the demo's player, songs, sounds or its
"Use your own song" form.**

### Files

| File | What |
|---|---|
| `js/hand3d.js` | Small plain script. Makes `window.LGHand3D`, the button and the loading. In `index.html` and in `ASSETS` |
| `css/hand3d.css` | Its styles. In `index.html` and in `ASSETS` |
| `hand3d/v1/engine.js` | The 3D code, as a module. Loaded on the first tap. **Not** in `ASSETS` |
| `hand3d/v1/hand.bin` | All the 3D data in one file. **Not** in `ASSETS` |
| `tools/hand3d/pack.py` | Makes `hand.bin` from `tools/hand3d/web/` |
| `tests/hand3d.test.js` | Unit tests |

### The interface

Copy how play-along handles `pa.sv` (`js/strumvis.js`): create, start, mark, stop.

    LGHand3D.supported()                 WebGL and import maps are here, and the switch is on
    LGHand3D.has(chord)                  the hand knows this chord
    LGHand3D.create(element, options)    -> { ready, pose(now, next, k), strum(time, dir), view(name), start(), stop(), destroy() }

Take from the demo's `index.html`: `blend`, `makeStrings`, `moveStrings`, `badge`, `pose`, `boot`, `VIEW`, `place`,
`controls`. Drop `SONGS`, `prep`, `pluck`, `drum`, `click`, `schedule`, `beat`, `drawLane`, `words` and the song form.

### Timing

- The hand is drawn on `requestAnimationFrame` and worked out from audio time. Never use a timer to move it.
- Each time a step is booked, keep its `t`, its step number and the step length `sd`. While drawing, the place in the
  song is `step + (ctx.currentTime - (ctx.outputLatency || 0) - t) / sd`. Do this from the newest step that has
  already sounded, so a speed change does not make the hand jump.
- Steps are only booked up to 0.25 s ahead, which is less than the hand needs. **Read the next chord from the song, not
  from the steps:** `pa.chords` in the plain loop (one bar each, 8 steps), or `smPlan.bars[].beats` with a song map or
  tune (`P.bpb * 2` steps a bar, and a chord can change inside a bar).
- The move starts before the change and lands on the beat. Its length in beats is
  `min(half this chord's beats, max(0.75, half a second of beats))`.
- During the count-in, hold the first chord. At the end of a song or on Stop, hold the last chord.

### Where it joins

- `js/playalong.js`: `openPlayAlong` (button and picture area), `paTick`, `paPlay`, `paStop`, `closePlayAlong`.
- `js/songmap.js`: `smTick` runs in place of `paTick` when a song map or tune is on. **Both must drive the hand.** Tunes
  open through their own function here: check that screen too.
- The strum picture stays. Put the hand above it.

### How it should behave

- "Show hand" is a chip beside Drums and Bass. Tapping it again hides the hand and stops the drawing. Remember the
  choice on the phone, and wrap storage in try/catch.
- Under the hand: Front, Player's view, Close up, Behind the neck, and Finger numbers (on by default).
- While loading, say so and show real progress. Play-along must work normally the whole time.
- A chord the hand does not know: fade the hand out and show the app's own `chordDiagram(name)`. Bring the hand back at
  the next chord it knows. **Never show a wrong shape.**
- No WebGL, no import maps, or a failed download: play-along works as it does today, with one short friendly line.
- `prefers-reduced-motion`: change views at once, with no flying camera. The chord changes still move.
- Dragging on the hand turns it. Dragging anywhere else still scrolls the card.
- Colours, fonts and buttons match the app, in its light and dark looks if it has both.
- The switch: `HAND3D_CFG = { live: false }` at the top of `js/hand3d.js`. While false, the button only shows after the
  app is opened once with `#hand3d` in the address (remembered on that phone; `#hand3d-off` clears it). Check
  `js/deeplink.js` first so this does not upset sign-in links.

---

## Part 3. Traps found in this repo

1. **Requests cost credits.** `visits.mjs` fails above 85 requests on a first visit and 5 on a repeat. It was 78 and 3.
   Two new small files take the first visit to about 80. Nothing under `hand3d/` may load before a tap.
2. **The service worker would download the 3D data again after every deploy.** In `sw.js`, other same-origin files go to
   `cacheFirst` in `CACHE`, the build is part of that name, and `activate` deletes every other cache. A `.js` file outside
   `ASSETS` is also fetched from the network every time (`stampedFile`). So give `/hand3d/` its own cache with a fixed
   name (such as `hand3d-v1`), handle it before those rules, and make `activate` keep it. A change to the 3D files means
   a new folder, `v2`, and a new cache name.
3. **`putInCache` and `cacheFirst` always write to `CACHE`.** Do not reuse them for the hand.
4. `tools/stamp-build.js` stops the deploy if a file in `index.html` is missing from `ASSETS`.
5. three.js add-ons import the bare name `three`, so they need an import map in `index.html`. Use version 0.170.0 from
   jsDelivr, which costs no Netlify credits. The worker treats that host as network first, so test the hand offline after
   one use.
6. `hand.json` and the five `hand_*.jpg` belong together. Never mix sets.
7. String numbers: the demo uses 1 for the high E. The app's arrays run low E to high E.
8. `body_*.jpg` textures need `flipY = false`; `hand_*.jpg` do not.
9. Play-along can open and close many times. On close, stop drawing, dispose of the shapes, textures and renderer, and
   release the WebGL context. Phones allow only a few.
10. The repo root is published, so everything in `tools/hand3d/` is public. It holds nothing secret. Keep it that way.
11. This repo's `CLAUDE.md` says to set the cache version in `sw.js` only at merge time.

---

## Part 4. Order of work

Commit after each step. Open the pull request as a draft after step 3. While nothing visible has changed, put
`[skip netlify]` in its title so that it uses no credits. Take it out when a preview is needed.

1. `pack.py` and `hand.bin`. Check that what comes out equals what went in.
2. `engine.js` on a small local test page: all five chords, all ten changes, all four views, compared with the demo.
3. `js/hand3d.js`, the switch, loading, and the service worker cache. Run `visits.mjs`.
4. The plain chord loop.
5. The song map and the tunes.
6. Unknown chords, failures, tidy-up on close.
7. If Cliff said yes to question 4: G7 first, then E and A, then F. F is a barre chord and needs new solver code. A chord
   that does not look natural from all four views is left out and reported, not shipped.
8. Tests, then the fresh reader's check that `CLAUDE.md` asks for, then fixes.
9. Update `CLAUDE.md`, the PRD table in `docs/001-app-next-version-prd.md`, and this file.

---

## Part 5. Done means all of this is true

**Unit tests** (`tests/hand3d.test.js`): every library song uses only chords the hand knows; finger numbers match
`js/chordlib.js`; the next chord is right in the plain loop, in a song map with a change inside a bar, in a 3/4 tune,
and at the loop end; the move is 0 before it starts and lands on the beat at 50, 80 and 140 bpm; an unknown chord never
returns a pose.

**In a real browser, at 390 x 780 and on a desktop:**

- No request under `/hand3d/` before the tap. After it, the data loads once, and not again on the next visit or after a
  new build.
- Play, Stop, speed change in mid-song, song map on and off, a tune, and close and open 10 times: no script error and no
  lost WebGL context.
- A picture at every chord change of one song shows the right chord name and the right hand.
- Works offline after one use. Works with WebGL switched off and with `hand.bin` blocked.
- Recording, hands-free stop, drums, bass and guide strums all still work.
- The click test covers the new button. `visits.mjs`, the click test and every unit test pass, with no limit raised.

**Merging** (only on answer A or B): all checks pass on the newest `main`, the preview's light check passes, and the
fresh reader's items are fixed. Follow `Live_Test_Gate.md`: set the cache version, merge, then check the live app. If the
live check fails, put it right with a new pull request that undoes the change, then report.

---

## Part 6. The final report to Cliff

Short and in plain words, for reading on a phone:

1. What works, and the link to see it.
2. The exact taps to try it, on an iPhone and on an Android phone. No real phone has been tested before this: say so.
3. Pictures of the five chords for the teacher, D first. Its knuckles sit too far forward.
4. What you chose for him, and anything not finished, with the reason.
5. The one change that switches it on for everyone.

## Cliff's answers

(Fill in at the start.)

## Log

(One line per step: date, what was done, what was chosen.)

- 26 Dec 2026, Part 1 checks. `main` is still at 8eaba9d, so there was nothing to merge. Push and pull request access work. Before any
  change: 19 of 19 unit test files pass; `visits.mjs` all pass (77 requests on a first visit, 2 on the next); `click-test.mjs local`
  passes ("Every control works"). The demo runs from `tools/hand3d/web` and draws the hand. The app test link key is not on this Mac.
- 26 Dec 2026, a correction to question 4, counted from `js/data.js` and `js/tunes.js`: all 105 library songs use only G, C, D and Em.
  Of the 8 Songbook tunes that open in play-along, 3 use a chord the hand does not know: Amazing Grace (G7), Home on the Range (D7) and
  She'll Be Comin' Round the Mountain (D7 and G7). E, A and F are only on song sheets that have no play-along.
- 26 Dec 2026, on this Mac Playwright 1.49.1 stalls while unpacking Chromium under Node 26. The downloaded zip was unpacked by hand.
