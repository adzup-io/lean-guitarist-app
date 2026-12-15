# Lean Guitarist app

The Lean Guitarist Toolkit (Core Chord Formula): a static PWA, live at https://app.leanguitarist.com.

- **Working on it (any person or AI tool):** `AGENTS.md`, then `CLAUDE.md` for the app's facts and
  change rules.
- **Run it locally:** `python3 -m http.server 8080` in this folder, then http://localhost:8080.
- **Tests:** `node tests/<name>.test.js` (unit tests) and `tests/click/click-test.mjs` (click test);
  both run on every pull request.
- **Deploy:** Netlify (site `leanguitar`) publishes `main` on its own; every pull request gets a
  preview at `https://deploy-preview-<PR>--leanguitar.netlify.app`. The Netlify GitHub app has been
  connected to this repo since 27 Sep 2026.
