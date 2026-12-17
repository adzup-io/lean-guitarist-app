# The app test link

One hard-to-guess link that opens the Lean Guitarist app already signed in as a test buyer: past
the sign-in gate, with syncing working, and with no email or sign-in code. Cliff's decision,
1 Dec 2026: every app-build report that asks him to test ends with this link and the exact taps
(adzup-framework `Framework/App_Build/App_Test_Link.md`). Built 2 Dec 2026.

## How it works

1. The link goes to the n8n job **"LEA112 | App - test link sign-in (on open + every 6 h)"**
   (`zSKkSfbMvck4pFyz`, tag LEA112): `https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=<key>[&to=<address>]`.
2. The job hashes `k` (SHA-256) and compares it with the hash in its "Check key and address" step.
   Only the hash is kept there; a wrong key gets "This link didn't work" (404).
3. `to` picks where the app opens: `https://app.leanguitarist.com` (the default),
   `https://leanguitar.netlify.app` or any `https://<name>--leanguitar.netlify.app` (Netlify previews and
   branch addresses), with no port and no path. Anything else, localhost included, is refused: a session is
   only ever handed to the app's own addresses.
4. It puts the test buyer on the buyer list (`access`, upsert, `updated_at` now, Club open for 2 days),
   makes a one-time sign-in for the test buyer through Supabase's admin API (`generate_link`, type
   `magiclink`, which sends no email), swaps it at once for a session (`/auth/v1/verify`), and sends the
   browser to `<address>/#access_token=...&refresh_token=...`.
5. The app already reads a session in its address (`detectSessionInUrl`, implicit flow, `js/account.js`),
   so it signs in, runs the normal buyer check and opens. **No app code changed.**
6. Every 6 hours the job refreshes the test buyer's `access` row too: the buyer list copy job
   (`WvxWqs9KksQIG7fd`) deletes rows older than 24 hours.

The job keeps no run history (its settings save no executions), so neither the key nor a session is
stored in n8n's logs. It uses the existing key `LEA112 | Supabase | app accounts`; no new service.

## The test buyer

`delivered+lg-test-link@resend.dev` (Resend's test inbox, so anything it is sent goes nowhere),
first name "Tester", Core Chord Formula, Lean Guitarist Club active. Created 2 Dec 2026 with Cliff's yes.
Never a real buyer's account. Its progress is shared by everyone who uses the link; leave it tidy.

## The buyer outside the club (`as=buyer`, FP, 2 Dec 2026)

Adding `&as=buyer` signs in a second test account instead, `delivered+lg-test-buyer@resend.dev`, put on
the buyer list with no club (`club_until` and `club_status` null), for testing what a buyer outside the
club sees and is refused. Everything else (key, allowed addresses) is the same; the 6-hourly refresh keeps
only the club test buyer, so the buyer row drops off the list within 24 hours of its last use.
`tests/click/fp-real.mjs <preview> <folder> buyer` uses it. Tested 2 Dec 2026: preview with `as=buyer` 302
with a session; `http://localhost:8080`, an empty `to` and `app.leanguitarist.com.evil.com` 404.

## Founding-member test accounts (`as=founder`, `as=granted`, FD, 9 Dec 2026)

`&as=founder` signs in `delivered+lg-test-founder@resend.dev` (founder, no club, no library) and `&as=granted`
signs in `delivered+lg-test-granted@resend.dev` (founder with `library_granted`). The job writes both flags on the
row itself; the buyer list copy job only writes its own buyers' rows, so the flags hold. A step "Make sure the test
account exists" creates the sign-in the first time (Supabase admin, confirmed email, no password, no email sent).
`tests/click/fd-real.mjs` uses all four accounts against the live database, serving the branch on the Mac.
Tested 9 Dec 2026: all four answer 302 with a session; 16 of 16 rows pass. (That was the branch served on the Mac.) On a Netlify preview: `BASE=https://deploy-preview-<PR>--leanguitar.netlify.app/ node tests/click/fd-real.mjs <screenshot folder>`; only 127.0.0.1, the leanguitar deploy previews and app.leanguitarist.com are accepted, and the run exits 1 if any row fails. The latest result is in the pull request.

## Making the link

On any computer or cloud session: `bash tools/test-link.sh` (live app) or `bash tools/test-link.sh <preview address>`.
The key is read from the `LEA112_TEST_LINK_KEY` environment variable, else from `~/.adzup_lea112_test_link_key`
(Cliff's Mac), and is never written into this repo. It is also in
the n8n credential **"LEA112 | n8n | app test link"** (`h9jRb8XFzgaIbpu1`, query auth, name `k`; n8n refuses an update of it through the API, so a new key
means deleting it and making it again with the same name).

## Revoking or replacing it

- **Stop it now:** switch the n8n job off. The link then answers 404 (tested 2 Dec 2026), and the test
  buyer drops off the buyer list within 24 hours.
- **New key:** make one (`python3 -c "import secrets;print(secrets.token_urlsafe(32))"`), write it to
  `~/.adzup_lea112_test_link_key` (mode 600), put its SHA-256 (`tr -d '\n\r ' < ~/.adzup_lea112_test_link_key | shasum -a 256 | awk '{print $1}'`, the bare hex)
  in the job's `KEY_SHA256`, and remake the n8n credential. The old link answers 404 at once (tested 2 Dec 2026).
- **End sessions already open:** sign the test buyer out everywhere (Supabase dashboard, Authentication,
  Users, the test buyer, "Sign out user", or `POST /auth/v1/logout?scope=global` with its token).

## Tested (2 Dec 2026)

| Check | Result |
|---|---|
| Wrong key | 404 "This link didn't work" |
| Address not allowed (`leanguitar.netlify.app.evil.com`, `app.leanguitarist.com@evil.com`, `javascript:`) | 404 |
| Preview `deploy-preview-37--leanguitar.netlify.app`, phone A then phone B (fresh browsers, 390 px) | Both open past the gate, signed in as the test buyer; a day ticked on A shows on B; unticked on B, gone on A. Pass |
| Live app, the same two-phone test | Pass |
| Live app signed in: Home, Lessons, Practice, Songs, Tools, Progress, account button | Each opens, no script errors; account screen "Signed in as delivered+lg-test-link@resend.dev", Club "active" |
| Key replaced (2 Dec 2026, after the outside check's round 1) | Old link 404; new link 302 to the live app and to the preview; the two-phone test passes again on both; live walk passes |
| Job switched off, then on | Off: the link answers 404 with no session; on again: 302 |
| `to` = http://localhost:8080 or http://127.0.0.1:8080 | 404 |
| Error log | Only PostHog's own config 404 and flags 401 (analytics, already there before this change) |

## Outside check

Round 1 (#38-TL-r1-b4802aa, US$0.27): GPT-6.2 blocking on 2 (localhost targets; key change and switch-off not
tested), Grok on 1 (the hash command printed "<hash>  -"); all fixed and tested. Round 2 (#38-TL-r2-f2c344d,
US$0.17): Grok passed; GPT-6.2 on 1 (an empty `to` opened the live app), fixed in the job and the helper.
Round 3 (#38-TL-r3-32ac6cd, US$0.18): Grok passed; GPT-6.2 on 1 (the helper treated an empty argument as
none), fixed and tested after the round in f38e423, not re-checked because the 3 rounds are used. Total US$0.62.
