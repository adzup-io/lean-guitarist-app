# Lean Guitarist app (for Codex, Gemini CLI, Claude and any tool that reads AGENTS.md)

The entry file for any AI tool working on this repo. The app's own facts and change rules are in
`CLAUDE.md` beside this file: read it in full first. The GitHub copy on `main` is the master; a
checkout is only a copy.

## Read first

1. The Adzup rules: `gh api repos/adzup-io/adzup-rules/contents/OPERATING_RULES.md -H 'Accept: application/vnd.github.raw'`
   and `CLIFF_PREFERENCES.md` the same way.
2. `CLAUDE.md` here (what the app is, its data, the checks, the rules for a change).
3. The app-build playbook in `adzup-io/adzup-framework`: `Framework/App_Build/Feature_Into_Existing_App.md`
   and `Framework/App_Build/Live_Test_Gate.md` (skill `skills/adzup-app-build/SKILL.md`).

## What it is

The Lean Guitarist Toolkit (Core Chord Formula): a static PWA with no build step (`index.html`,
`css/`, `js/`, `sw.js`), live at https://app.leanguitarist.com. Supabase for sign-in and synced
progress; n8n (tag LEA112, `tools/n8n/`) for timed jobs and anything that talks to GHL, Baserow,
Resend or an AI model.

## Build, test, deploy

| Step | How |
|---|---|
| Build | The repo root is the site. On Netlify only, `tools/stamp-build.js` marks the deployed copy (`CLAUDE.md`, "Requests cost credits"); never run it on the repo |
| Run it | `python3 -m http.server 8080` in the repo root, then http://localhost:8080 |
| Unit tests | `node tests/<name>.test.js` for each test file; each exits 1 on a failure (workflow "App unit tests") |
| Click test | `cd tests/click && npm ci && npx playwright install chromium && node click-test.mjs local` (workflow "App click test"; each Netlify preview, the live app after every deploy of `main` and the live app every morning get only its light check: every screen shown once, no buttons pressed). Never run the full test against a Netlify address: it uses up the credits every live update needs |
| Requests per visit | `cd tests/click && node visits.mjs` (about 40 seconds, on a local copy) |
| Deploy | Netlify site `leanguitar` publishes `main` on its own. **A merge to `main` is a deploy.** Each pull request gets `https://deploy-preview-<PR>--leanguitar.netlify.app` |

`main` takes pull requests only; `CLAUDE.md` says both checks must pass (GitHub's branch protection currently names only "Click test (local copy)"). Never push to `main`.

## Where secrets live

- None in this repo. The Supabase publishable key in `js/account.js` is public by design.
- Service keys (Supabase admin, GHL, Baserow, Resend, AI models): n8n credentials (tag LEA112) and
  the Netlify site's environment variables.
- The app test link key (`docs/app-test-link.md`): master copy in the n8n credential
  "LEA112 | n8n | app test link". `bash tools/test-link.sh` reads it from the `LEA112_TEST_LINK_KEY`
  environment variable (any computer, cloud session or AI tool), else from
  `~/.adzup_lea112_test_link_key` on Cliff's Mac. Never print it into a file in a repository.

## Handing over

- One branch and one pull request per change. The pull request description says what is done,
  what is left, how it was tested (preview address, test link taps), and anything waiting on Cliff.
- Unfinished work also goes in the pending work ledger, so any tool can resume it:
  `python3 Tools/pending_work.py handoff --json record.json --builder <maker>` in
  `adzup-io/adzup-framework` (`Framework/Overseer/Pending_Work.md`; needs `ADZUP_RUN_KEY`). If the
  ledger cannot be reached, say so in the pull request.
- Cliff's yes first for: dropping or rewriting stored data, billing or what paying users get,
  emails or messages to buyers, new paid services (`CLAUDE.md`, "Rules for a change").
