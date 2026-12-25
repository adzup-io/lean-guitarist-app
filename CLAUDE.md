# Lean Guitarist app: notes for every change

The facts a session needs before changing this app (adzup-framework
`Framework/App_Build/Feature_Into_Existing_App.md` section 10). Read them first; build steps and
traps live in that playbook and in `Framework/App_Build/Live_Test_Gate.md`.

## What it is and where it runs

- A static PWA with no build step: `index.html`, `css/`, `js/` (one file per feature), `sw.js`
  (the service worker), `manifest.webmanifest`.
- Hosted on **Netlify** (site `leanguitar`, `netlify.toml` publishes the repo root). The live app is
  **https://app.leanguitarist.com**.
- **A merge to `main` is a deploy.** Netlify publishes `main` on its own. Every pull request gets a
  Netlify preview at `https://deploy-preview-<PR>--leanguitar.netlify.app`; test there, never on the
  live app. Netlify deploys are atomic and immutable: nothing on the host is ever edited by hand, and
  a bad deploy is undone by a new pull request (or by Cliff publishing an earlier deploy in Netlify).

## Its data and services

- **Supabase** project `xoyatbnihfnbovnstewu`: sign-in by an emailed 6-digit code, the buyer list
  (`public.access`, filled from Baserow by n8n) and synced progress. The publishable key in
  `js/account.js` is public by design; supabase-js is pinned (2.112.4, in `index.html`).
- Schema changes are SQL files in `docs/sql/` (numbered), run in the Supabase SQL editor. Add before
  removing; anything that drops or rewrites stored data needs Cliff's yes first.
- Timed jobs and anything that talks to GHL, Baserow, Resend or an AI model live in **n8n**
  (`tools/n8n/`), tagged LEA112. Keys stay in n8n and Netlify, never in this repo.
- The app test link (signed in as a test buyer, no code): `docs/app-test-link.md`,
  `bash tools/test-link.sh` on Cliff's Mac.

## The checks on every pull request

- **Unit tests** (`node tests/<name>.test.js`, each exits 1 on a failure): the workflow "App unit tests".
- **Click test, local copy**: `tests/click/click-test.mjs`, the workflow "App click test". Each
  Netlify preview, the live app after every deploy of `main`, and the live app every morning get
  only its light check (every screen shown once, no buttons pressed). Never run the full test
  against a Netlify address: it uses up the credits every live update needs (25 Dec 2026).
- A pull request that changes nothing the app serves takes `[skip netlify]` in its title: Netlify
  then builds no preview, and no live update (15 credits) once merged.
- `main` requires both to pass, takes pull requests only and refuses forced pushes.

## Rules for a change

1. Its own branch and pull request; never push to `main`, never merge with a failing check.
2. A new feature's code goes in its own `js/<feature>.js` / `css/<feature>.css`; add each new file to
   `ASSETS` in `sw.js` and to `index.html`.
3. Set the cache version in `sw.js` (`ccf-toolkit-vN`) only at merge time, to one more than `main`'s.
4. Test on the preview, then the fresh reader's check against the `app_build` playbook (playbook
   section 7a), then merge, then click-test the live app (`Live_Test_Gate.md`) and give Cliff the
   test link and the taps.
5. Cliff's yes first for: dropping or rewriting stored data, billing or what paying users get, emails or
   messages to buyers, new paid services. Wording users see goes through `adzup-legal`.
