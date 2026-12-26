# F11: the video teacher check

Written 25 December 2026. Replaces the first F11 design (a sound take sent to the teacher by email, pull
request 3, not merged) and the $47 Zoom check. **Everything here is switched off.** The app still says "Coming soon".

Cliff, 25 December 2026: "I would prefer if the students were able to send a video recording instead. Up to five
minutes, then the teacher listens and records a short video ... all done within the app"; and "Go ahead and build
it. Happy to go with Mux. yes to the design, Mux, deleting after 90 days, and adults only."
Design: https://claude.ai/artifact/MxCCzzJgMgAiEFubJ45upU

## 1. What it does

1. **The student** films or chooses a video of up to 5 minutes, checks it, says what they want help with, ticks two
   boxes (18 or over with nobody under 18 in it; send it to a teacher), pays $47, and taps Send.
2. **The teacher** signs in at `/teacher.html` with an emailed code, plays the video, and leaves comments at a moment,
   over a section, on the picture or on the whole video. They can add a reply video, then write a message and send.
3. **The student** gets an email, opens the feedback in the app, plays each comment on their own video and ticks
   what they have practiced.
4. The videos are deleted 90 days after the feedback is sent, or when the student deletes them. The words stay.

Due 5 days after the video arrives. One payment gives one check. Student replies to comments are built but off
(`tc_settings.student_replies`) until a teacher agrees to answer them.

## 2. Done means

| # | Test | How it is checked |
|---|---|---|
| 1 | Switched off, the app is unchanged: no tab, no card, no request | `f11-real.mjs` part 1; the app's click test |
| 2 | A video goes from the phone to the teacher and the feedback comes back, on phone and computer widths | `f11-real.mjs` parts 2, 5, 6 |
| 3 | Nothing is uploaded before the payment and both boxes | part 2; the database refuses it too |
| 4 | One payment, one check: not on two phones, not after a refund, not for another product, not twice when a signal drops | parts 2 and 3; `payment_id` is unique |
| 5 | A lost signal or a closed app never loses the video or the payment | part 2 |
| 6 | Only the student and the reviewing teacher can play a video. Teachers never see an email address or a payment | part 3; `f11-teacher-check.test.mjs` |
| 7 | Over 5 minutes, unreadable or not a video: refused, and the student sends another without paying again | parts 2 and 3 |
| 8 | Deleted means gone from Mux, tried again until it is, and we are told when it fails | part 7 |
| 9 | On real Mux: sending in pieces through a dropped signal, playing, private links, a reply filmed in the browser, an unreadable file, deleting | **Passed 26 December 2026**, 37 checks, `f11-mux.mjs` (section 5) |
| 10 | Real GoHighLevel test-mode payment, a real iPhone and Android phone, the three jobs running inside n8n | **Not done.** Section 6 |

`(cd tests/sql && npm i) && node tests/click/f11-real.mjs` runs 1 to 8 on a Mac: the real app, SQL and job code, with
stand-ins for Mux, GoHighLevel, Resend and sign-in. It is not part of the pull request checks (it needs Chrome and ffmpeg).

## 3. The parts

| Part | Where |
|---|---|
| Student screens, the app's switch `TC_ON`, the checkout address | `js/teacher-check.js`, `css/teacher-check.css` |
| Teacher's page | `teacher.html`, `js/teacher.js` |
| The review screen both use | `js/tc-review.js`, `css/tc-review.css` |
| Filming, uploading, playing | `js/tc-video.js` |
| Tables, rules, who may do what | `docs/sql/012-f11-teacher-check.sql` (**not run yet**) |
| Three n8n jobs: videos, clean-up, emails | `tools/n8n/f11-teacher-check.make.js` writes the `.json`. In n8n since 25 December 2026, unpublished: `WgKVMlAFlpNbpjNG`, `v2oLLADQ6nPGCOVJ`, `QI5NVwNow7SClmbt` |

- The app reads no table directly. It calls `tc_` functions that check who is asking; only n8n's server key can start
  a check, hand out a video or see an address.
- A play link is signed and lasts 6 hours. A paused video needs reopening after that.
- `teacher.html` and `js/teacher.js` are left out of the offline copy (`sw.js`): a teacher needs a connection
  anyway, and players should not download them.
- When GoHighLevel or Mux does not answer, the student is told to try again, never that they have not paid, and the
  run ends as failed so the error handler records it.
- hls.js 1.7.5 (Apache 2.0) loads from jsDelivr only when a browser can't play the stream by itself.

## 4. Privacy and wording

Paragraph for the privacy policy, to go live **before** the switch:

> **Teacher checks (Lean Guitarist app).** If you buy a teacher check, you send us a video of your playing, your
> first name and a note. The video is uploaded only after you have paid and agreed. It is stored privately with our
> video service, Mux, a company in the United States. Only you, the teacher who reviews it and the people who run the app can
> see it. The teacher sees your first name, your note and your video, not your email address or payment. We delete
> your video and any reply video 90 days after your feedback is sent, or sooner if you delete them in the app. The
> teacher's written comments stay in your account. Teacher checks are for people aged 18 or over, and nobody under
> 18 may be in the video.

The Lean Guitarist fact sheet for privacy pages needs Mux added the same day.

Legal check, student and teacher screens, the four emails and the paragraph above, 25 December 2026. Three
cautions, nothing stopped. A check against our written list, not legal advice.

- "Your feedback is due by <day>": a promise the teacher has to keep. The teacher's agreement needs the 5 days
  in it. A late review is raised to us once a day.
- "We refund the student" (a reported video): the refund is made by hand in GoHighLevel. Nothing does it by itself.
- "Your payment isn't returned automatically" (a student deletes before the review): fair, as they can still ask.
  Someone has to answer that email.

Worst case if every student asked for the refund: $47 each, the price paid.

## 5. Switching it on

Nothing below happens without Cliff's yes. In this order:

1. **Mux.** The free account needs no card and stores up to 10 videos, enough to test. The card (pay as you go, with a
   $20 monthly credit) is needed before selling. Cliff opens the account and pastes the keys into three n8n logins,
   made on 25 December 2026. **Done and tested on 26 December 2026: all three work.**

   | Mux page | What it gives | n8n login |
   |---|---|---|
   | Access tokens: Mux Video, read and write | Token ID and secret | `LEA112 / Mux / teacher check videos` (`cQl7ynfStvK2K6fM`) |
   | Signing keys, for Video | Key ID (public, goes in `KEY_ID` in the make file) and private key | `LEA112 / Mux / teacher check play links` (`HikNqkgZ5m6RKlCZ`) |
   | Webhooks: `https://n8n.srv895579.hstgr.cloud/webhook/lea112-teacher-check-mux-c80d41e7a92f` | Signing secret | `LEA112 / Mux / teacher check webhook` (`1QB0s6LwuxIMEJ8e`) |

   All three belong to the same Mux environment, "Lean Guitarist app".

   `tests/click/f11-mux.mjs` runs the app, the teacher's page and the jobs' code against the real Mux, with our own test
   pictures (passed 26 December 2026). It needs a temporary n8n job at a random address that saves no run data and does
   three things with the logins: `{op:'mux', method, path, body}` calls Mux's uploads and assets, `{op:'sign', playback}`
   signs a play link, `{op:'inbox'}` gives Mux's last messages with the signature n8n worked out. Delete it afterwards.
   Still to do by hand: a real iPhone and a real Android phone (filming, sending, playing), and the three jobs inside n8n.
2. Run the SQL in Supabase. It changes nothing players see: `on_sale` starts false.
3. Put the signing key's id in the make file and in the job's "Sign the link" step, publish the three jobs in test mode
   (`LIVE = false`), and run row 10 of section 2 with a preview that has `TC_ON` on.
4. A teacher agrees (price, 5 days, replies or not). Add them: `insert into public.tc_teachers (email, name, active) values (...)`.
5. The privacy paragraph goes live. The fresh reader's check and the legal check run again on anything that changed.
6. The live $47 checkout: its address in `TC_CFG.checkout`, `LIVE = true` in the make file, then `TC_ON = true`,
   then `update public.tc_settings set on_sale = true`. `tests/tc-review.test.js` holds both switches off on purpose
   and changes in that pull request.

**To stop selling:** `update public.tc_settings set on_sale = false`. Checks already started carry on; anyone who has paid but not yet sent a video is told to email us. **To hide it all:**
`TC_ON = false`. Leave the clean-up job running either way while any video is stored.

## 6. What the real Mux showed, and the phone test

Two faults that the stand-ins had hidden, both fixed on 26 December 2026:

- Chrome 159 says it can play Mux's stream by itself, then fails (error 4). Only Apple's browsers now use their own
  player; everything else uses hls.js first (`js/tc-video.js`).
- The student's page showed the teacher's first name. It says "your teacher", and `tc_mine()` no longer returns the name.

A video never passes through n8n: the phone sends it straight to Mux's address and plays it straight from Mux. n8n
handles only short messages (start, sign a link, "ready").

The phone test needs, in this order, each on Cliff's yes: the SQL run; the three jobs published with `LIVE = false`; a
pull request that is never merged, with `TC_ON` on and the test-mode checkout, for its Netlify preview;
`on_sale = true`; one test account as a teacher. The live app shows nothing of it, because its own `TC_ON` is off.
To undo: `on_sale = false`, unpublish the three jobs once no video is stored, close that pull request, remove the
teacher row and the test checks. The empty tables can stay.
