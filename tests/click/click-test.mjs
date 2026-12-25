// Click test for the Lean Guitarist app (app.leanguitarist.com).
// Method: adzup-framework Framework/App_Build/Live_Test_Gate.md (27 Nov 2026). It opens the app in a
// real browser at phone size, fails on any script error, and clicks every control on every screen it
// can reach, including the ones behind other controls (the metronome, the tuner, the play-along, the
// account and reminder screens, the Songbook songs).
// The app needs a signed-in buyer (the sign-in gate, PR #9). The click pass signs in as a pretend
// buyer inside the test browser only: a made-up Supabase session is put in the browser's storage and
// every Supabase request is answered by the test (the buyer check says yes, saves are accepted, nothing
// reaches Supabase). The app's code is not changed and has no test switch. A separate signed-out pass
// checks that the gate shows, cannot be closed, keeps everything behind it still, and that its own
// sign-in and code screens work.
//
//   node click-test.mjs local          every pull request: serves this repo on this machine, clicks every control
//   node click-test.mjs <address>      a Netlify preview, e.g. https://deploy-preview-19--leanguitar.netlify.app
//   node click-test.mjs live           app.leanguitarist.com, after every deploy and every morning
//
// On an address it is the light check: the app is loaded three times (signed in, signed out, and once for the
// service worker), every screen is shown once and a script error fails it; it presses no buttons. The full
// test loads the app afresh for every control, and on Netlify those loads used up a month's credits, which stops
// every live update (25 Dec 2026). CT_CLICK=1 clicks every control on an address: only when Cliff asks for it.
//
// Read only everywhere: the requests that would send a sign-in email or write to Supabase are
// answered by the test itself (every write to any address is held back in the browser), and outside
// links are checked, not opened.
// Each line printed is one control and what it did; that table is the evidence a pull request or
// report quotes (it is also written to the GitHub run summary). A control fails when clicking it
// raises a script error or when nothing at all happens (no screen, sound, text or state change).
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = process.argv[2] || 'local';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MARK = 'click-test: code refused on purpose';
// the pretend buyer: exists only inside the test browser
const strayLoads = []; // page loads the test did not ask for (see makeWorker)
let cutByReload = 0; // saves cancelled by the test's own reload (see makeWorker)
const SB_KEY = 'sb-xoyatbnihfnbovnstewu-auth-token';
const BUYER = { id: '00000000-0000-4000-8000-00000000c7e5', email: 'click-test-buyer@example.com' };
const rows = [];
let failed = 0;
// a link-style button shows as a link, not as the browser's plain grey button
const linkLook = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); if (!e) return 'not on the screen'; const c = getComputedStyle(e); return c.borderTopStyle === 'none' && c.backgroundColor === 'rgba(0, 0, 0, 0)' && c.textDecorationLine === 'underline' ? 'link' : `grey button: border ${c.borderTopWidth} ${c.borderTopStyle}, background ${c.backgroundColor}`; }, sel);
// the $12 Level 1 practice pack's checkout; packOnSale is set from the shipped config in the teacher check block.
// packStep: whether the cancel steps still have the pack step (Cliff, 18 Dec 2026: not at $12, so it comes out);
// read from the shipped config, so this file passes against the app before and after the step is taken out.
const PACK_URL = 'https://link.fastpaydirect.com/payment-link/6b0e5bdf21a48a3872d2add6';
let packOnSale = false, packStep = true;
const row = (pass, control, what) => { rows.push([pass ? 'PASS' : 'FAIL', control, what]); if (!pass) failed++; };

// ---------- where the app is ----------
let base, server;
// what the app's host has to serve for one run (local copy only): requests, and MB as sent compressed, as Netlify does
const served = { requests: 0, bytes: 0, gz: 0 }, gz = {};
if (arg === 'local') {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
  server = createServer(async (req, res) => {
    served.requests++;
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = normalize(join(ROOT, p));
    if (!f.startsWith(ROOT) || /node_modules|\/\.git/.test(f)) { res.writeHead(404); return res.end(); }
    try { const body = await readFile(f); res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(body); served.bytes += body.length; served.gz += (gz[f] ??= /\.(html|js|css|json|webmanifest|svg)$/.test(f) ? gzipSync(body).length : body.length); }
    catch { res.writeHead(404); res.end('not found'); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}/`;
} else {
  base = arg === 'live' ? 'https://app.leanguitarist.com/' : new URL(arg).href;
}
const origin = new URL(base).origin;
const LIGHT = process.env.CT_LIGHT ? true : arg !== 'local' && !process.env.CT_CLICK; // CT_LIGHT=1 tries the light check on the local copy
let screens = 0;

// ---------- the browser ----------
const browser = await chromium.launch({
  ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}), // PW_CHANNEL=chrome uses the Mac's own Chrome
  args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
let held = 0;
const heldHosts = new Set();
// The teacher check's hold (C5_SOON and C5_NEVER in js/more.js), taken off and put back in the page
const TC_SELL = () => { const a = C5_SOON.indexOf('teacher-check'), b = C5_NEVER.indexOf('teacher-check-4'); if (a >= 0) C5_SOON.splice(a, 1); if (b >= 0) C5_NEVER.splice(b, 1); };
const TC_HOLD = () => { if (!C5_SOON.includes('teacher-check')) C5_SOON.push('teacher-check'); if (!C5_NEVER.includes('teacher-check-4')) C5_NEVER.push('teacher-check-4'); };
// C5: the offers the walk sees (public.offers, filled by n8n from the Baserow Offers list). Made-up words and
// prices for the courses (the test checks the app shows what the table says, not the real prices); the
// teacher check offers carry their real buy links, which section 6 checks.
const OFFERS_FIX = [
  { key: 'core-chord-formula', name: 'Core Chord Formula', line: 'The beginner course.', button: 'Get it · $67', note: null, price: 67, checkout_url: 'https://example.com/ct-ccf', picture_url: null, sort: 1 },
  { key: 'finger-autopilot', name: 'Finger Autopilot', line: 'Finger drills.', button: 'Get it · $47', note: null, price: 47, checkout_url: 'https://example.com/ct-fa', picture_url: null, sort: 2 },
  { key: 'rhythm-range-system', name: 'Rhythm Range System', line: 'Strum patterns.', button: 'Get it · $27', note: null, price: 27, checkout_url: 'https://example.com/ct-rrs', picture_url: null, sort: 3 },
  { key: 'club', name: 'Lean Guitarist Club', line: 'The full lesson library.', button: 'Try 7 days for $1', note: 'Then $19 a month.', price: 19, checkout_url: 'https://leanguitarist.com/club-checkout', picture_url: null, sort: 4 },
  { key: 'teacher-check', name: 'Teacher check', line: '45 minutes on Zoom.', button: 'Book · $47', note: null, price: 47, checkout_url: 'https://api.leadconnectorhq.com/widget/bookings/teacher-check', picture_url: null, sort: 5 },
  { key: 'teacher-check-4', name: '4 teacher checks', line: 'Within 12 months.', button: 'Get 4 · $159', note: null, price: 159, checkout_url: 'https://link.fastpaydirect.com/payment-link/6b0e5ba921a48a3872d2add4', picture_url: null, sort: 6 },
  { key: 'coaching-room', name: 'The Guitar Coaching Room', line: '13 weeks of live coaching.', button: 'Join · $637', note: null, price: 637, checkout_url: 'https://link.fastpaydirect.com/payment-link/6b0e5e3821a48a3872d2addf', picture_url: null, sort: 7 },
];
// Supabase's answers for the pretend buyer: the buyer check finds the email, the account has no saved
// progress yet, every save is accepted (and counted as held back). Nothing is sent to Supabase.
const WALK_LESSONS = [
  { id: 9101, shelf: 'course', position: 1, level: 1, skill: 'getting started', title: 'Walk test lesson one', exercises: null, seconds: 120, summary: 'Walk test summary.', chords: null, app_tools: [], free: true },
  { id: 9102, shelf: 'course', position: 2, level: 1, skill: 'picking', title: 'Walk test lesson two', exercises: '1', seconds: 90, summary: null, chords: 'Em', app_tools: [], free: false },
  { id: 9103, shelf: 'course', position: 11, level: 2, skill: 'rhythm', title: 'Walk test lesson three', exercises: '11 to 15', seconds: 300, summary: null, chords: null, app_tools: [], free: false },
];
function buyerAnswer(req) {
  const u = new URL(req.url()), m = req.method(), path = u.pathname;
  const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }, body: body === undefined ? '' : JSON.stringify(body) });
  if (m === 'OPTIONS') return json(200, {});
  // C2: what this player owns. The pretend buyer owns nothing, so no course shelf is drawn on the walk.
  if (path.endsWith('/rpc/my_products')) return json(200, []);
  if (!['GET', 'HEAD'].includes(m)) { held++; heldHosts.add(u.host); }
  const user = { id: BUYER.id, aud: 'authenticated', role: 'authenticated', email: BUYER.email, app_metadata: { provider: 'email' }, user_metadata: {} };
  if (path.endsWith('/auth/v1/user')) return json(200, user);
  if (path.endsWith('/auth/v1/logout')) return json(204);
  // signed out from the account screen and back in: the code is accepted for the pretend buyer
  if (path.endsWith('/auth/v1/token') || path.endsWith('/auth/v1/verify')) return json(200, { access_token: 'click-test', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'click-test-refresh', user });
  if (path.startsWith('/auth/')) return json(200, {});
  const table = path.split('/').pop();
  const one = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
  // FL: the library the walk sees (the pretend buyer is not in the club: lesson 1 is free, the rest locked)
  if (m === 'GET' && table === 'lessons') return json(200, WALK_LESSONS);
  if (m === 'GET' && table === 'offers') return json(200, OFFERS_FIX); // C5
  if (table === 'lesson_play') return json(200, { ok: false, reason: 'club' });
  if (table === 'lesson_progress_save') { let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (_) {} return json(200, { lesson_id: b.p_lesson, position_s: b.p_position || 0, seen: b.p_seen || '', watched_s: 0, done_at: null }); }
  // S2: the pretend buyer answered the "Help us make the app better?" question before ("Not now"), so its card
  // does not lie over the controls of every screen; the card has its own check (section: usage question)
  if (m === 'GET' && table === 'player_settings' && /usage_data/.test(u.search)) return json(200, one ? { usage_data: false } : [{ usage_data: false }]);
  const rows = m === 'GET' ? (table === 'access' ? [{ email: BUYER.email, first_name: 'Test' }] : []) : (table === 'progress' ? [{ user_id: BUYER.id }] : []);
  if (one) return rows.length ? json(200, rows[0]) : json(406, { code: 'PGRST116', details: 'The result contains 0 rows', hint: null, message: 'JSON object requested, multiple (or no) rows returned' });
  return json(m === 'GET' ? 200 : 201, rows);
}
// The click pass runs with service workers blocked, so every request goes through the guard below
// (a service worker's own requests can bypass it); the service worker is checked in its own tab.
async function makeWorker({ sw = false, signedIn = true, b = browser, keepTakes = false } = {}) {
  const ctx = await b.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, permissions: ['microphone'], serviceWorkers: sw ? 'allow' : 'block' });
  // Count sounds, opened windows and media plays, so a Play button that makes no sound is seen
  await ctx.addInitScript(({ signedIn, key, buyer, keepTakes }) => {
    // every load starts as a new player on a new phone, so one trial's saved choices never change the next
    try { localStorage.clear(); sessionStorage.clear(); } catch (_) {}
    // F10: and with no takes kept on it
    if (!keepTakes) try { indexedDB.deleteDatabase('lg_takes'); } catch (_) {}   // F10's reload test keeps them
    // the pretend buyer's session, as supabase-js stores it after a real sign-in (the token is made up and
    // only ever shown to the test's own answers below)
    if (signedIn) try {
      const b64 = o => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
      const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
      const user = { id: buyer.id, aud: 'authenticated', role: 'authenticated', email: buyer.email, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-11-01T00:00:00Z' };
      localStorage.setItem(key, JSON.stringify({ access_token: b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: buyer.id, email: buyer.email, role: 'authenticated', aud: 'authenticated', exp }) + '.click-test', token_type: 'bearer', expires_in: 30 * 86400, expires_at: exp, refresh_token: 'click-test-refresh', user }));
    } catch (_) {}
    window.__ct = { sounds: 0, opened: [], media: 0 };
    // whether the control being tried got the tap itself: seen before the app's own handlers, so a redraw cannot hide it
    for (const ev of ['pointerdown', 'click']) window.addEventListener(ev, e => { if (e.isTrusted && e.target.closest && e.target.closest('[data-ct="1"]')) window.__ctGot = true; }, true);
    // remove Netlify's preview toolbar (an iframe over the bottom bar on preview addresses)
    new MutationObserver(() => document.querySelectorAll('iframe[src*="netlify.com"]').forEach(f => { const box = f.closest('body > *') || f; box.remove(); })).observe(document, { childList: true, subtree: true });
    const s = AudioScheduledSourceNode.prototype.start; AudioScheduledSourceNode.prototype.start = function (...a) { window.__ct.sounds++; return s.apply(this, a); };
    const mp = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function (...a) { window.__ct.media++; return mp.apply(this, a); };
    window.open = (u) => { window.__ct.opened.push(String(u)); return null; };
    // every visible control the player can tap now, in page order
    window.__ctControls = () => {
    const vis = e => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !e.closest('[aria-hidden="true"]') && !e.disabled; };
    const els = [...document.querySelectorAll('button, a[href], input, select, textarea, [onclick], [role=button]')]
      .filter(e => !(e.closest('button,a,[onclick]') !== e && e.closest('button,a,[onclick]')))
      .filter(vis);
    // with a sheet open, only the sheet's own controls count
    const ovs = [...document.querySelectorAll('.show, .gate')].filter(e => e.id !== 'toast' && (e.classList.contains('show') || getComputedStyle(e).display !== 'none') && e.getBoundingClientRect().height > 0);
    const inOv = ovs.length ? els.filter(e => ovs.some(o => o.contains(e))) : els;
    // a control under something else cannot be tapped: keep only those on top
    // a control scrolled out of view counts only inside the top-most open sheet: one under another sheet
    // (the chord pop-up over play-along) cannot be tapped however far it is scrolled (F12, 2 Dec 2026)
    const zOf = o => { let z = 0; for (let n = o; n && n !== document.body; n = n.parentElement) { const v = parseInt(getComputedStyle(n).zIndex, 10); if (!isNaN(v)) z = Math.max(z, v); } return z; };
    const topOv = ovs.length ? ovs.slice().sort((a, b) => zOf(b) - zOf(a))[0] : null;
    const top = inOv.filter(e => { const r = e.getBoundingClientRect(); const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), y = r.top + r.height / 2; if (y < 0 || y > innerHeight) return !topOv || topOv.contains(e); const h = document.elementFromPoint(x, y); return h && (h === e || e.contains(h) || h.contains(e) || (e.tagName === 'INPUT' && e.labels && [...e.labels].some(l => l.contains(h)))); });
      return top;
    };
  }, { signedIn, key: SB_KEY, buyer: BUYER, keepTakes });
  // Netlify's own preview toolbar (an iframe over the bottom bar on preview addresses) is not part of the app
  await ctx.route(/\/\.netlify\/scripts\/cdp|app\.netlify\.com\/cdp/, route => route.abort());
  // Fail closed: nothing but reads leaves the browser, to any address. Supabase's sign-in email and
  // code check get a made-up answer; every other write (saves, error rows, analytics) gets an empty one
  await ctx.route('**/*', route => {
    const req = route.request(); const u = req.url();
    // signed in, every Supabase request (reads too: the made-up token means nothing to Supabase) is answered here
    if (signedIn && /supabase\.co\/(auth|rest)\/v1\//.test(u)) return route.fulfill(buyerAnswer(req));
    // the test never has a real session: a played signed-in player's own progress reads get an empty
    // answer (the real database refuses them, which the app would log as an error)
    if (req.method() === 'GET' && /\/rest\/v1\/lesson_progress/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', body: /vnd\.pgrst\.object/.test(req.headers()['accept'] || '') ? 'null' : '[]' });
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.continue();
    held++; heldHosts.add(new URL(u).host);
    if (/supabase\.co\/auth\/v1\/otp/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    if (/supabase\.co\/auth\/v1\/verify/.test(u)) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 400, error_code: 'otp_expired', msg: MARK }) });
    return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' });
  });
  const page = await ctx.newPage();
  // CT_SLOW=8 runs the app 8 times slower, as on a busy machine: for finding checks that only race the clock
  if (process.env.CT_SLOW) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CT_SLOW) });
  const errs = [];
  page.on('pageerror', e => errs.push('script error: ' + String(e.message || e).split('\n')[0]));
  page.on('console', m => {
    const t = m.text(); const u = (m.location() && m.location().url) || '';
    if (t.includes(MARK)) return;
    if (m.type() === 'error' && u.startsWith(origin) && !/^Failed to load resource/.test(t)) errs.push('console error: ' + t.slice(0, 200));
    // an entry in the app's own error log names the last control used on this page and the last request
    // that failed on it, so an error between controls can be traced
    // the test reloads the page before each control: a save still on its way then is cancelled by Chrome
    // (net::ERR_ABORTED) and the app logs "Failed to fetch"; only the test does that, so it is counted, not
    // failed (the entry stays on the device, marked unsent, and goes with the next sync)
    if (m.type() === 'warning' && /^\[LG ops\] error/.test(t) && /Failed to fetch/.test(t) && page.__leaving && page.__failedAt >= page.__leftAt && /ERR_ABORTED/.test(page.__lastFailed || '')) { cutByReload++; return; }
    if (m.type() === 'warning' && /^\[LG ops\] error/.test(t) && !/sign-in: (verify|check) code/.test(t)) errs.push('app error log: ' + t.slice(0, 200) + ` (after "${page.__last || 'the page load'}"${page.__lastFailed ? '; last failed request: ' + page.__lastFailed : ''})`);
  });
  page.on('response', r => { const u = r.url(); if (u.startsWith(origin) && r.status() >= 400 && !/favicon\.ico$/.test(u) && !(r.request().resourceType() === 'document' && r.request().frame() === page.mainFrame())) errs.push(`HTTP ${r.status()} ${r.request().method()} ${r.request().resourceType()} ${u.replace(origin, '') || '/'}`); });
  page.on('requestfailed', r => { page.__failedAt = Date.now(); page.__lastFailed = `${r.method()} ${r.url().replace(/^https:\/\/[^/]+/, '').slice(0, 120)}: ${(r.failure() || {}).errorText || '?'} (after "${page.__last || 'the page load'}")`; });
  // a page load the test did not ask for through fresh() (its own direct page.goto calls are listed too): printed
  // with the failures, since one in the middle of a check ends it with "Execution context was destroyed"
  page.on('domcontentloaded', () => { if (!page.__leaving && page.url() !== 'about:blank') strayLoads.push(`${Math.round((Date.now() - t0) / 1000)} s ${page.url()} (after "${page.__last || 'the page load'}")`); });
  page.on('crash', () => strayLoads.push(`${Math.round((Date.now() - t0) / 1000)} s the browser tab crashed (after "${page.__last || 'the page load'}")`));
  page.on('dialog', d => { page.__dialog = d.message(); d.dismiss().catch(() => {}); });
  page.__errs = errs; page.__ctx = ctx; page.__signedIn = signedIn;
  return page;
}
// The local copy clicks every row of every list (105 songs, 21 days). A Netlify address is loaded once per
// control, and Netlify refuses a browser that loads it hundreds of times in a few minutes, so there each long
// list is tried at its first, middle and last row (the rows share one template, and the local run on every
// pull request has already clicked each one). CT_FULL=1 clicks every row anywhere; CT_SAMPLE=1 samples locally.
const SAMPLE = process.env.CT_FULL ? false : process.env.CT_SAMPLE ? true : arg !== 'local';
const WORKERS = LIGHT ? 1 : Number(process.env.CT_WORKERS || (arg === 'local' ? 4 : 3));
const pages = [];
for (let i = 0; i < WORKERS; i++) pages.push(await makeWorker());
const page = pages[0], ctx = page.__ctx;
const allSigned = [];
const allErrs = () => [...pages, ...allSigned].flatMap(p => p.__errs);

// ---------- helpers that run in the page ----------
// Every visible control, in page order, with a group key that stays the same after a reload
async function controls(page) {
  return page.evaluate(() => {
    const top = window.__ctControls();
    const groups = {}; const out = [];
    for (const e of top) {
      const oc = (e.getAttribute('onclick') || '').replace(/\(.*$/s, '');
      const key = [e.tagName.toLowerCase(), e.type || '', e.id || '', oc, (typeof e.className === 'string' ? e.className : '').replace(/\b(on|playing|active|show|done|sel|red)\b/g, '').trim().replace(/\s+/g, '.'), e.dataset && Object.keys(e.dataset).filter(k => k !== 'ct' && k !== 'nb').join(',')].join('|');
      groups[key] = (groups[key] || 0) + 1;
      const lb = e.getAttribute('aria-labelledby'); const lbt = lb && document.getElementById(lb) ? document.getElementById(lb).textContent : '';
      const label = (e.getAttribute('aria-label') || lbt || e.innerText || e.value || e.placeholder || e.getAttribute('title') || e.id || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 48);
      out.push({ key, n: groups[key] - 1, label, on: /\b(on|sel|active)\b/.test(typeof e.className === 'string' ? e.className : '') || e.getAttribute('aria-pressed') === 'true' || e.getAttribute('aria-selected') === 'true', tag: e.tagName.toLowerCase(), type: e.type || '', href: e.tagName === 'A' ? e.href : '', target: e.getAttribute('target') || '' });
    }
    return out.map(c => ({ ...c, of: groups[c.key] }));
  });
}
// What the screen is: the open tab and every open overlay or sheet
async function state(page) {
  return page.evaluate(() => {
    const tab = (document.querySelector('.tab.active') || {}).id || '';
    const ov = [...document.querySelectorAll('.show, .gate')].filter(e => e.id !== 'toast' && (e.classList.contains('show') || getComputedStyle(e).display !== 'none') && e.getBoundingClientRect().height > 0).map(e => e.id || e.className.split(' ')[0]).sort();
    const sb = document.getElementById('sbSheet'); if (sb && sb.style.display !== 'none') ov.push('sbSheet');
    const si = document.querySelector('#siBody [id^=si]'); if (si && ov.includes('loginGate')) ov.push('signin:' + [...document.querySelectorAll('#siBody input')].map(i => i.id || i.type).join(','));
    // an open sheet is the same screen whichever tab is under it
    return ov.length ? ov.join(' + ') : tab;
  });
}
// A fingerprint of everything the player can see or hear
async function snap(page) {
  return page.evaluate(() => {
    let el = null;
    const all = [...document.querySelectorAll('button, a[href], input, select, textarea, [onclick], [role=button]')];
    // the control itself, found the same way as in controls() (approximate: same key and order)
    const vis = [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; });
    const text = vis.filter(e => !e.children.length).map(e => e.textContent).join('|');
    let h = 0; for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
    const cls = vis.map(e => (typeof e.className === 'string' ? e.className : '')).join(' ');
    let hc = 0; for (let i = 0; i < cls.length; i++) hc = (hc * 31 + cls.charCodeAt(i)) | 0;
    // a switch or toggle shows its state in aria-checked / aria-pressed
    const vals = all.filter(e => 'value' in e || 'checked' in e).map(e => (e.checked ? '1' : '0') + (e.value || '')).join('|') + '#' + all.map(e => (e.getAttribute('aria-checked') || '') + (e.getAttribute('aria-pressed') || '')).join('');
    const toast = document.getElementById('toast');
    const st = [...document.querySelectorAll('[style]')].map(e => e.getAttribute('style')).join(';');
    let hs = 0; for (let i = 0; i < st.length; i++) hs = (hs * 31 + st.charCodeAt(i)) | 0;
    return { text: h, cls: hc, style: hs, vals, toast: toast && toast.classList.contains('show') ? toast.textContent : '', sounds: window.__ct.sounds, media: window.__ct.media, opened: window.__ct.opened.length, scroll: Math.round(scrollY), focus: document.activeElement ? document.activeElement.id || document.activeElement.tagName : '', ls: Object.keys(localStorage).map(k => k + '=' + localStorage.getItem(k).length).join(',') };
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Netlify sometimes refuses a page load (HTTP 403) when the same address is loaded hundreds of times in a
// few minutes, as this test does on a preview. A refused load is tried again, up to 3 times, and counted;
// only a load refused every time fails, and it fails the control being tried
const refused = { loads: 0, retried: 0 };
async function fresh(page) {
  for (let t = 1; ; t++) {
    page.__leaving = true; page.__leftAt = Date.now();
    const r = await page.goto(base, { waitUntil: 'load' }).finally(() => { page.__leaving = false; });
    if (r && r.ok()) break;
    refused.loads++;
    if (t >= 4) throw new Error(`the host refused the page ${t} times (HTTP ${r ? r.status() : 'no answer'})`);
    refused.retried++;
    // leave the refused page before waiting: one that reloads itself would start the app unseen, and what the app
    // shows once (new milestones) would be used up before the check looks
    await page.goto('about:blank').catch(() => {});
    await sleep(3000 * t);
  }
  // the bottom bar is in the page, though hidden behind the gate while signed out (the head's pre-paint gate)
  await page.waitForSelector('#nav button', { state: 'attached', timeout: 20000 });
  await sleep(400);
  // signed in: wait until the buyer check has passed and the account button says so; signed out: the gate
  if (page.__signedIn) await page.waitForSelector('[aria-label="Your account"]', { timeout: 15000 });
  else await page.waitForFunction(() => { const g = document.getElementById('loginGate'); return g && g.style.display === 'flex'; }, null, { timeout: 15000 });
  await sleep(150);
}
async function locate(page, step) {
  const list = await controls(page);
  const c = list.find(x => x.key === step.key && x.n === step.n);
  if (!c) return null;
  const idx = list.indexOf(c);
  // tag every control in the same order, then use the tag
  await page.evaluate(({ idx }) => {
    const top = window.__ctControls();
    document.querySelectorAll('[data-ct]').forEach(e => e.removeAttribute('data-ct'));
    if (top[idx]) top[idx].setAttribute('data-ct', '1');
  }, { idx });
  return { c, loc: page.locator('[data-ct="1"]') };
}
// A control that is not there yet: a slow machine draws a screen later than the short pauses allow for
async function locateSoon(page, step, ms = 10000) {
  for (const end = Date.now() + ms; ;) { const f = await locate(page, step); if (f || Date.now() > end) return f; await sleep(250); }
}
// The longest a tap may take. GitHub's machines stall for some seconds now and then: with 4 s, taps the app had
// already answered were called failures (23 Dec 2026, seen again here with the browser slowed 7 to 16 times).
// A control that is covered or does not answer still fails, only later, and the row then says what lies over it.
const TAP_MS = 15000;
const onTop = loc => loc.evaluate(e => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !t ? 'nothing (off the screen)' : e === t || e.contains(t) ? 'the control itself' : (t.closest('[id]') ? '#' + t.closest('[id]').id + ' ' : '') + t.tagName.toLowerCase() + ' "' + (t.textContent || '').trim().slice(0, 40) + '"'; }, null, { timeout: 2000 }).catch(() => 'the control is gone');
// Use one control the way a player would
async function use(c, loc) {
  if (c.tag === 'input' && c.type === 'range') {
    await loc.evaluate(e => { const v = Number(e.value), lo = Number(e.min || 0), hi = Number(e.max || 100); e.value = v + (v + 5 <= hi ? 5 : -5); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  } else if (c.tag === 'select') {
    await loc.evaluate(e => { e.selectedIndex = (e.selectedIndex + 1) % e.options.length; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
  } else if ((c.tag === 'input' && !['checkbox', 'radio', 'button', 'submit'].includes(c.type)) || c.tag === 'textarea') {
    // different from what fillBoxes() put there, so the change shows
    const v = c.type === 'email' ? 'click-test+2@example.com' : c.type === 'time' ? '07:30' : c.type === 'number' ? '3' : /code|digit/i.test(c.label + c.key) ? '123456' : 'love';
    // a box whose change redraws the screen (the reminder's own time) is gone once filled: that is fine
    await loc.fill(v); await loc.dispatchEvent('input', {}, { timeout: 2000 }).catch(() => {});
  } else {
    await loc.scrollIntoViewIfNeeded().catch(() => {});
    await loc.tap({ timeout: TAP_MS });
  }
}
// Fill the code and email boxes on a screen first, so its buttons do their real job
async function fillBoxes(page) {
  await page.evaluate(() => document.querySelectorAll('input[type=email], input[autocomplete=one-time-code], input[inputmode=numeric]').forEach(i => {
    if (!i.value && i.getBoundingClientRect().height) { i.value = i.type === 'email' ? 'click-test@example.com' : '000000'; i.dispatchEvent(new Event('input', { bubbles: true })); }
  }));
}
function effect(a, b, sa, sb, dlg) {
  const out = [];
  if (sa !== sb) out.push('opens ' + sb);
  if (b.sounds > a.sounds) out.push('sound plays');
  if (b.media > a.media) out.push('media plays');
  if (b.opened > a.opened) out.push('opens a new window');
  if (dlg) out.push('asks "' + dlg.slice(0, 40) + '"');
  if (b.toast && b.toast !== a.toast) out.push('says "' + b.toast.slice(0, 40) + '"');
  if (b.vals !== a.vals) out.push('value changes');
  if (b.ls !== a.ls) out.push('saves on the device');
  if (b.text !== a.text) out.push('text changes');
  else if (b.cls !== a.cls || b.style !== a.style) out.push('look changes');
  if (b.scroll !== a.scroll) out.push('scrolls');
  return out;
}

// ---------- 1. the app loads ----------
const t0 = Date.now();
try {
  await fresh(page);
  const e = page.__errs;
  row(e.length === 0, 'App loads at ' + base, e.length ? e.join(' | ') : 'no script errors, ' + (await page.$$eval('#nav button', b => b.map(x => x.textContent.trim()).join(', '))) + ' in the bar');
} catch (e) { row(false, 'App loads at ' + base, String(e.message || e).split('\n')[0]); }

try {
  const swp = await makeWorker({ sw: true }); await fresh(swp);
  const want = (await (await ctx.request.get(base + 'sw.js')).text()).match(/CACHE\s*=\s*"([^"]+)"/)?.[1];
  const got = await swp.evaluate(async () => { const r = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(r, 8000))]); return r ? (await caches.keys()).join(',') : 'no service worker'; });
  row(!!want && got.split(',').includes(want) && got.split(',').filter(k => /^ccf-toolkit/.test(k)).length === 1 && swp.__errs.length === 0, 'Service worker', `sw.js says ${want}; caches: ${got}${swp.__errs.length ? '; ' + swp.__errs.join(' | ') : ''}`);
  await swp.__ctx.close();
} catch (e) { row(false, 'Service worker', String(e.message || e).split('\n')[0]); }

// ---------- the light check: every screen shown once, then the table ----------
if (LIGHT) {
  const ids = await page.evaluate(() => [...document.querySelectorAll('section.tab')].map(e => e.id.slice(2))).catch(() => []);
  row(ids.length > 5, 'The app has its screens', ids.join(', ') || 'none found');
  for (const id of ids) {
    const e0 = page.__errs.length; page.__last = 'screen ' + id; screens++;
    try {
      const on = await page.evaluate(id => { switchTab(id); return true; }, id); await sleep(700);
      const s = await page.evaluate(id => { const e = document.getElementById('t-' + id), b = e.getBoundingClientRect(); return { on: e.classList.contains('active') && b.width > 0 && b.height > 0, text: e.innerText.replace(/\s+/g, ' ').trim().length }; }, id);
      const errs = page.__errs.slice(e0);
      // a lesson's own screen is empty until a lesson is opened
      row(on && !errs.length && (id === 'lesson' || (s.on && s.text > 0)), 'Screen: ' + id, errs.length ? errs.join(' | ') : `${s.on ? 'shows' : 'nothing shows'}, ${s.text} characters, no script error`);
    } catch (e) { row(false, 'Screen: ' + id, String(e.message || e).split('\n')[0]); }
  }
  try {
    const out = await makeWorker({ signedIn: false }); allSigned.push(out); await fresh(out);
    row(!out.__errs.length, 'Signed out: the sign-in gate shows', out.__errs.length ? out.__errs.join(' | ') : 'no script error');
  } catch (e) { row(false, 'Signed out: the sign-in gate shows', String(e.message || e).split('\n')[0]); }
  await finish();
  await new Promise(() => {}); // finish() ends the run once the table is written out
}

// ---------- 2. every control on every screen ----------
// A screen is the path of taps from a fresh start. Each control is used on a freshly loaded app, so
// one control's effect never hides another's; several tabs share the work. Controls repeated down a
// list (song rows, practice days) are used at the first, middle and last row; the count is shown.
async function reach(p, path) {
  await fresh(p);
  for (const s of path) { const f = await locateSoon(p, s); if (!f) throw new Error('could not reach this screen again'); await fillBoxes(p); await use(f.c, f.loc); await sleep(600); }
}
async function tryControl(p, scr, sname, c) {
  await reach(p, scr.path);
  await fillBoxes(p);
  const f = await locateSoon(p, { key: c.key, n: c.n });
  if (!f) throw new Error('control not found after a reload');
  await f.loc.scrollIntoViewIfNeeded().catch(() => {}); await sleep(100);
  const e0 = p.__errs.length; p.__dialog = ''; p.__last = sname + ': ' + (c.label || c.tag) + (c.of > 1 ? ` (${c.n + 1} of ${c.of})` : '');
  const a = await snap(p); const sa = await state(p);
  const now = async () => { b = await snap(p); sb = await state(p); return effect(a, b, sa, sb, p.__dialog); };
  let b, sb; const began = Date.now();
  await p.evaluate(() => { window.__ctGot = false; });
  // a screen that redraws itself (the tuner while it listens) can replace the control mid-tap: find it again once,
  // but only when the control never got the first tap (a second one would undo a tick box the slow first one had
  // ticked). A change on the screen is no proof of that: a pop-up over the control changes the screen too
  try { await use(f.c, f.loc); } catch (e) {
    if (!/Timeout|detached/.test(String(e))) throw e;
    await sleep(400);
    if (!(await p.evaluate(() => window.__ctGot))) {
      const f2 = await locate(p, { key: c.key, n: c.n }), said = String(e.message || e).split('\n')[0];
      if (!f2) throw new Error(said + ' On top of it: ' + await onTop(f.loc));
      try { await use(f2.c, f2.loc); } catch (e2) { throw new Error(String(e2.message || e2).split('\n')[0] + ' On top of it: ' + await onTop(f2.loc)); }
    }
  }
  await sleep(400);
  let what = await now(), primed = '';
  // nothing yet, and the page is answering slowly (this takes about half a second normally): a little longer
  for (let i = 0; i < 4 && !what.length && Date.now() - began > 2500; i++) { await sleep(400); what = await now(); }
  // a slider or a list the test moved itself proves nothing by its own new value: the app must react
  // a slider, a list, a tick box or a round option changes its own value even when the app ignores it,
  // so for these only what the app does about it counts (a saved choice, a changed screen, a sound)
  if (['range', 'select-one', 'checkbox', 'radio'].includes(c.type) || c.tag === 'select') what = what.filter(w => w !== 'value changes');
  if (!what.length && !p.__errs.slice(e0).length) {
    // nothing changed: the control may already be at its setting (a filter already selected, a timer
    // already on 15 min, the capo already at 0). Use a neighbour in the same row first, then the control again.
    await reach(p, scr.path); await fillBoxes(p);
    const g = await locateSoon(p, { key: c.key, n: c.n });
    const nb = g && await g.loc.evaluate(e => {
      const list = window.__ctControls().filter(x => x !== e && x.tagName === e.tagName); const sib = list.find(x => x.parentElement === e.parentElement) || list.find(x => x.parentElement && x.parentElement.parentElement === e.parentElement.parentElement);
      if (!sib) return null; sib.setAttribute('data-nb', '1'); return (sib.getAttribute('aria-label') || sib.innerText || '').trim().slice(0, 30);
    });
    if (nb) {
      await p.locator('[data-nb="1"]').scrollIntoViewIfNeeded().catch(() => {}); await p.locator('[data-nb="1"]').tap({ timeout: TAP_MS }); await sleep(300);
      // the neighbour may have redrawn the row, so find the control again
      const g2 = await locateSoon(p, { key: c.key, n: c.n }); if (!g2) throw new Error('control gone after using "' + nb + '"');
      const a2 = await snap(p); const s2 = await state(p);
      await g2.loc.scrollIntoViewIfNeeded().catch(() => {}); await sleep(100); await g2.loc.tap({ timeout: TAP_MS }); await sleep(400);
      what = effect(a2, await snap(p), s2, await state(p), p.__dialog);
      if (what.length) primed = ` (after "${nb}", since it was already at its setting)`;
    }
  }
  if (primed) what = [what.join(', ') + primed];
  return { what, newErrs: p.__errs.slice(e0), sb, sa };
}
async function crawl(ws, prefix, MIN_SCREENS) {
const seen = new Set();
const queue = [{ path: [], name: null }];
const used = new Set();
const MAX_SCREENS = 60;
  let screens = 0;
while (queue.length && screens < MAX_SCREENS) {
  const scr = queue.shift();
  let sname, list;
  const page = ws[0];
  try { await reach(page, scr.path); sname = await state(page); await fillBoxes(page); list = await controls(page); }
  catch (e) { row(false, prefix + 'Screen ' + (scr.name || 'start'), 'not reached: ' + String(e.message || e).split('\n')[0]); continue; }
  if (seen.has(sname)) continue;
  seen.add(sname); screens++;
  if (process.env.CT_PROGRESS) console.error(`[${Math.round((Date.now() - t0) / 1000)} s] screen ${screens}: ${sname}, ${list.length} controls, ${queue.length} screens waiting`);
  const byKey = {};
  for (const c of list) (byKey[c.key] = byKey[c.key] || []).push(c);
  const picks = [];
  for (const cs of Object.values(byKey)) picks.push(...(!SAMPLE || cs.length <= 12 ? cs : [cs[0], cs[Math.floor(cs.length / 2)], cs[cs.length - 1]]));
  const where = sname.replace(/^t-/, '');
  const jobs = [];
  for (const c of picks) {
    // a control on every screen (the bottom bar, the account button) is used once, on the first
    // the bar's button for the tab already open is used from another tab
    const navTo = (c.key.match(/\|nav-(\w+)\|/) || [])[1];
    if (navTo && sname === 't-' + navTo) continue;
    const gid = c.key + '|' + c.n + '|' + (/nav-|acctBtn/.test(c.key) ? '' : sname);
    if (used.has(gid)) continue; used.add(gid);
    const name = `${prefix}${where}: ${c.label || c.tag}${c.of > 1 ? ` (${c.n + 1} of ${c.of})` : ''}`;
    if (c.tag === 'a' && c.href && !c.href.startsWith(origin)) {
      jobs.push({ name, done: [/^(https:|mailto:)/.test(c.href), `goes to ${c.href.slice(0, 70)}${c.target === '_blank' ? ' in a new tab' : ''} (outside link, checked, not opened)`] });
    } else jobs.push({ name, c });
  }
  let next = 0;
  await Promise.all(ws.map(async p => {
    while (next < jobs.length) {
      const j = jobs[next++];
      if (j.done) continue;
      try {
        const r = await tryControl(p, scr, sname, j.c);
        j.done = r.newErrs.length ? [false, r.newErrs.join(' | ')] : r.what.length ? [true, r.what.join(', ')] : [false, 'nothing happened'];
        if (r.sb !== r.sa) j.opens = r.sb;
      } catch (e) { j.done = [false, String(e.message || e).split('\n')[0]]; }
    }
  }));
  for (const j of jobs) {
    row(j.done[0], j.name, j.done[1]);
    if (j.opens && !seen.has(j.opens) && !queue.some(q => q.name === j.opens)) queue.push({ path: [...scr.path, { key: j.c.key, n: j.c.n }], name: j.opens });
  }
}
// fewer screens than the walk reached when this was written means a screen became unreachable (or something covers the app)
row(screens >= MIN_SCREENS, prefix + 'Screens reached', `${screens} (at least ${MIN_SCREENS} expected: ${[...seen].join(', ')})`);
if (queue.length) row(false, 'Screens', `stopped at ${MAX_SCREENS} screens with ${queue.length} more waiting; raise MAX_SCREENS`);
return screens;
}
// signed in as the pretend buyer: every tab, tool and sheet (counted on 30 Nov 2026 with the gate)
screens = await crawl(pages, '', Number(process.env.CT_MIN_SCREENS || 19));

// ---------- 2b. signed out: the gate ----------
// The gate's own screens (email, code, not a buyer) are walked like the rest, and then: it shows on
// every start, nothing closes it, and nothing behind it answers a tap or a key.
const out = await makeWorker({ signedIn: false });
try {
  await crawl([out], 'signed out: ', 2);
  await fresh(out);
  const G = () => out.evaluate(() => { const g = document.getElementById('loginGate'); return { open: !!g && g.style.display === 'flex', screen: g && g.dataset.screen, tab: (document.querySelector('.tab.active') || {}).id || '', sounds: window.__ct.sounds, hidden: getComputedStyle(document.getElementById('nav')).visibility === 'hidden', inert: [...document.body.children].filter(e => e !== g && e.id !== 'toast' && e.tagName !== 'SCRIPT' && !e.hasAttribute('inert')).map(e => e.id || e.tagName) }; });
  let g = await G();
  row(g.open && g.screen === 'signin', 'signed out: the sign-in gate shows on start', `open ${g.open}, screen ${g.screen}`);
  row(g.open && !g.inert.length, 'signed out: everything behind the gate is inert', g.inert.length ? 'not inert: ' + g.inert.join(', ') : 'every part of the page behind it');
  row(g.open && g.hidden, 'signed out: the app behind the gate is hidden', g.hidden ? 'the bottom bar is hidden' : 'the bottom bar shows behind the gate');
  const t0g = g.tab;
  await out.keyboard.press('Escape'); await sleep(200);
  await out.touchscreen.tap(8, 8); await sleep(200);
  for (const id of ['songs', 'practice', 'tools']) { const bb = await out.evaluate(id => { const b = [...document.querySelectorAll('#nav button')].find(x => (x.getAttribute('onclick') || '').includes(id)) || document.querySelectorAll('#nav button')[1]; const r = b && b.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }, id); if (bb) { await out.touchscreen.tap(bb.x, bb.y); await sleep(200); } }
  for (let i = 0; i < 12; i++) await out.keyboard.press('Tab');
  const focusIn = await out.evaluate(() => { const a = document.activeElement; return !a || a === document.body || !!a.closest('#loginGate'); });
  g = await G();
  row(g.open && g.screen === 'signin' && g.tab === t0g && g.sounds === 0 && focusIn, 'signed out: Escape, a tap outside, the bottom bar and Tab do not get past the gate', `still open ${g.open}, tab ${t0g} -> ${g.tab}, sounds ${g.sounds}, focus stays in the gate ${focusIn}`);
  await out.goto(base + '#tuner', { waitUntil: 'load' }); await sleep(1500);
  const tun = await out.evaluate(() => { const t = document.querySelector('#tunerView.show'); return { tuner: !!t, gate: document.getElementById('loginGate').style.display === 'flex' }; });
  row(tun.gate && !tun.tuner, 'signed out: the #tuner address does not open the tuner behind the gate', `gate ${tun.gate}, tuner open ${tun.tuner}`);
  // a first load (the query makes it a real page load, not a hash change on the open page), then a hash change
  await out.goto(base + '?from=portal#lessons', { waitUntil: 'load' }); await sleep(1500);
  const les1 = await out.evaluate(() => ({ tab: (document.querySelector('.tab.active') || {}).id || '', gate: document.getElementById('loginGate').style.display === 'flex', on: (document.querySelector('#nav button.on') || {}).id || '' }));
  row(les1.gate && les1.tab === 't-lessons' && les1.on === 'nav-lessons', 'signed out: opening the #lessons address fresh (the portal button) picks the Lessons tab behind the gate', `gate ${les1.gate}, tab ${les1.tab}, bottom bar ${les1.on}`);
  await out.goto(base + '?from=app', { waitUntil: 'load' }); await sleep(800);   // a fresh load on Home first
  await out.evaluate(() => { location.hash = 'lessons'; }); await sleep(800);
  const les = await out.evaluate(() => ({ tab: (document.querySelector('.tab.active') || {}).id || '', gate: document.getElementById('loginGate').style.display === 'flex', nav: (document.querySelector('#nav button.on') || {}).id || '' }));
  row(les.gate && les.tab === 't-lessons' && les.nav === 'nav-lessons', 'signed out: changing the address to #lessons on an open page picks the Lessons tab behind the gate', `gate ${les.gate}, tab ${les.tab}, bottom bar ${les.nav}`);
} catch (e) { row(false, 'signed out: gate checks', String(e.message || e).split('\n')[0]); }
allSigned.push(out);

// ---------- 3. the metronome does what its buttons say ----------
if (process.env.CT_PROGRESS) console.error('[section 3: metronome]', Math.round((Date.now() - t0) / 1000), 's');
// (from the F5 fix live test, 25 Nov 2026: tempo maths, two-finger hold, tap tempo, beats, strum)
try {
  await fresh(page);
  await page.evaluate(() => openMetronome()); await sleep(300);
  const S = () => page.evaluate(() => ({ bpm: LGMetronome.state.bpm, running: !!(LGMetronome.clock && LGMetronome.clock.running), shown: document.getElementById('metroModal').classList.contains('show'), sub: LGMetronome.clock ? LGMetronome.clock.subdivision : null, beats: LGMetronome.state.beats }));
  let s0 = await S(), s;
  await page.tap('#mPlus'); s = await S(); row(s.bpm === s0.bpm + 1, 'Metronome: + adds 1 bpm', s0.bpm + ' -> ' + s.bpm);
  s0 = s; await page.tap('#mMinus'); s = await S(); row(s.bpm === s0.bpm - 1, 'Metronome: - takes 1 bpm', s0.bpm + ' -> ' + s.bpm);
  const cdp = await ctx.newCDPSession(page);
  const bb = await page.locator('#mPlus').boundingBox(); const A = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2, id: 1 }, B = { x: A.x + 5, y: A.y + 3, id: 2 };
  s0 = await S(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [A] }); await sleep(60); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [A, B] }); await sleep(900);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [A] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [B] });
  const h1 = (await S()).bpm; await sleep(800); const h2 = (await S()).bpm;
  row(h1 > s0.bpm && h1 === h2, 'Metronome: + held with two fingers, both lifted', `${s0.bpm} -> ${h1}, still ${h2} 0.8 s later`);
  await page.evaluate(() => { const e = document.getElementById('mSlider'); e.value = 150; e.dispatchEvent(new Event('input')); }); s = await S(); row(s.bpm === 150, 'Metronome: slider', 'set to 150, shows ' + s.bpm);
  await page.tap('#mPlay'); await sleep(700); s = await S(); const lit = await page.evaluate(() => document.querySelectorAll('#mBeats i.on, #mBeats i.first').length);
  row(s.running && lit >= 1, 'Metronome: Play', `running ${s.running}, beat lights ${lit}`);
  await page.tap('#mPlay'); await sleep(200); s = await S(); row(!s.running, 'Metronome: Stop', 'running ' + s.running);
  const taps = []; for (let i = 0; i < 4; i++) { taps.push(Date.now()); await page.tap('#mTap'); await sleep(500); } s = await S();
  const gap = (taps[3] - taps[0]) / 3, want = Math.round(60000 / gap);
  row(Math.abs(s.bpm - want) <= 4, 'Metronome: tap tempo, 4 taps about 0.5 s apart', `${s.bpm} bpm for taps ${Math.round(gap)} ms apart (${want} bpm)`);
  for (const n of [2, 3, 4, 6]) { await page.tap(`#mBar button[data-n="${n}"]`); s = await S(); const dots = await page.$$eval('#mBeats i', x => x.length); row(s.beats === n && dots === n, `Metronome: ${n} beats in a bar`, `state ${s.beats}, dots ${dots}`); }
  const strums = await page.$$eval('#mStrum button', b => b.map(x => x.dataset.p));
  await page.tap(`#mStrum button[data-p="${strums[1]}"]`); await page.tap('#mPlay'); await sleep(800); s = await S();
  row(s.running && s.sub === 2, 'Metronome: Play with a strum', `running ${s.running}, subdivision ${s.sub}`);
  await page.tap('button[aria-label="Close the metronome"]'); await sleep(200); s = await S(); row(!s.shown && !s.running, 'Metronome: close while playing', `shown ${s.shown}, running ${s.running}`);
} catch (e) { row(false, 'Metronome checks', String(e.message || e).split('\n')[0]); }

// ---------- 4. the strum picture (js/strumvis.js): Strum tab, play-along, metronome ----------
// (30 Nov 2026, the swinging pick with Slow and Step). Its buttons appear only after Play, so the walk
// above does not reach them; each is used here and must do what it says.
try {
  await fresh(page);
  await page.evaluate(() => switchTab('strum')); await sleep(300);
  // on every step of every pattern the pick crosses the strings in the strum's own direction,
  // and touches them only on a strum or a muted chk (some patterns strum down on an "and")
  // The app's patterns all go down on the beat and up on the "and"; the picture can also draw two strums
  // the same way in a row, so that is still checked with a pattern kept in this test only
  await page.evaluate(() => { window.__sameWay = ['D','D','U','D','D','D','U','D']; window.__ALL = PATTERNS.concat({ id: 'same-way pairs (test only)', steps: window.__sameWay }); });
  const dirs = await page.evaluate(() => { const bad = []; let n = 0;
    window.__ALL.forEach(p => p.steps.forEach((d, i) => { const m = LGStrumVis.motion(p.steps, i); n++;
      const want = d === 'D' ? true : d === 'U' ? false : null;
      if ((want !== null && m.down !== want) || m.touch !== (d === 'D' || d === 'U' || d === 'x') || Math.abs(m.y) > 1e-9) bad.push(p.id + ' step ' + (i + 1)); }));
    return { n, bad }; });
  row(dirs.bad.length === 0, 'Strum picture: pick direction on every step of every pattern', dirs.bad.length ? 'wrong on ' + dirs.bad.join(', ') : `${dirs.n} steps: each strum crossed in its own direction, on the middle string, touching only on strums`);
  // the two views (Cliff, 30 Nov 2026, option C): on a strum the pick is against the strings (depth 0),
  // on a miss and half way between two strokes the same way it is out in the air (depth 1)
  const air = await page.evaluate(() => { const bad = []; let n = 0, lifts = 0;
    window.__ALL.forEach(p => p.steps.forEach((d, i) => { const hit = d === 'D' || d === 'U' || d === 'x', dp = LGStrumVis.depth(p.steps, i); n++;
      if (Math.abs(dp - (hit ? 0 : 1)) > 1e-9) bad.push(p.id + ' step ' + (i + 1) + ' depth ' + dp.toFixed(2));
      const m = LGStrumVis.motion(p.steps, i), m2 = LGStrumVis.motion(p.steps, i + 1);
      if (m.down === m2.down) { lifts++; const h = LGStrumVis.depth(p.steps, i + 0.5); if (Math.abs(h - 1) > 1e-9) bad.push(p.id + ' half way after step ' + (i + 1) + ' depth ' + h.toFixed(2)); } }));
    // the side view sits beside the view from above, on the side away from the neck: on the right in my view, on the left in the mirror
    const c = document.createElement('canvas'); c.style.width = '340px'; document.body.appendChild(c);
    const v = LGStrumVis.create(c, { steps: PATTERNS[0].steps }); const px = () => { const r = window.devicePixelRatio || 1; return Array.from(c.getContext('2d').getImageData(3 * r, 10 * r, 1, 1).data.slice(0, 3)).join(','); };
    const was = LGStrumVis.settings(); LGStrumVis.set('view', 'me'); LGStrumVis.set('hand', 'R'); const me = px(); LGStrumVis.set('view', 'mirror'); const mir = px();
    LGStrumVis.set('view', was.view); LGStrumVis.set('hand', was.hand); v.destroy(); c.remove();
    return { n, lifts, bad, me, mir }; });
  row(air.bad.length === 0 && air.lifts > 0 && air.me === '233,211,173' && air.mir === '246,239,228', 'Strum picture: touching or in the air, from above and from the side',
    air.bad.length ? air.bad.join('; ') : `${air.n} steps: against the strings on every strum and chk, out in the air on every miss and on all ${air.lifts} half-way returns between strokes the same way; left edge ${air.me} (guitar from above) in my view, ${air.mir} (side view) in the mirror`);
  // every frame of every pattern, drawn (round 1 of the outside check on SV2): the pick is steered through
  // q = 0 .. 8.5 in hundredths of a step and each drawn frame is checked: both picks at the same height;
  // while the pick is across the strings it is against them (depth 0) on a strum or chk and out in the air
  // (depth 1) on a miss or a half-way return, from the first string to the last; the caption is grey-blue
  // exactly when the pick is in the air; a string is lit only on a strum (never a chk, never in the air) and
  // only once the drawn pick has reached it; and a new Step clears the side view's trail
  const every = await page.evaluate(() => { const bad = [], c = document.createElement('canvas'); c.style.width = '343px'; document.body.appendChild(c);
    const cy = 88, sp = 20; let frames = 0, across = 0;
    window.__ALL.forEach(p => { const v = LGStrumVis.create(c, { steps: p.steps }); v.trace = []; const st = p.steps, kd = n => st[((n % 8) + 8) % 8];
      const dirOf = n => /[DU]/.test(kd(n)) ? kd(n) : (((n % 2) + 2) % 2 === 0 ? 'D' : 'U');
      for (let i = 0; i <= 850; i++) { const q = i / 100; v.pos = () => q; v.redraw(); const f = v.trace.pop(); frames++;
        const [, , y, dp, topY, sideY, air, lit, txt, cur] = f, where = p.id + ' at ' + q.toFixed(2);
        if (Math.abs(topY - cy) > 2.5 * sp + 18 && !air) bad.push(where + ': pick ' + (Math.abs(topY - cy) - 2.5 * sp).toFixed(0) + ' px past the strings but drawn touching');
        if (!air && /air/i.test(txt)) bad.push(where + ': caption "' + txt + '" while the pick touches');
        if (air && !/air/i.test(txt)) bad.push(where + ': caption "' + txt + '" while the pick is in the air');
        if (/^[1-4&] /.test(txt) && !txt.startsWith(LGStrumVis.COUNT[cur] + ' ')) bad.push(where + ': caption "' + txt + '" but the count row lights ' + LGStrumVis.COUNT[cur] + ' (' + (cur + 1) + ')');
        if (cur !== ((Math.floor(q) % 8) + 8) % 8) bad.push(where + ': count row lights ' + (cur + 1) + ', the heard step is ' + (Math.floor(q) % 8 + 1));
        if (Math.abs(topY - sideY) > 0.01) bad.push(where + ': picks at ' + topY.toFixed(1) + ' and ' + sideY.toFixed(1));
        if (air !== (dp > 0)) bad.push(where + ': caption says ' + (air ? 'air' : 'strum') + ' at depth ' + dp.toFixed(2));
        if (Math.abs(topY - cy) <= 2.5 * sp + 1) { across++;   // across the strings: which crossing is it?
          const n = Math.round(q), half = Math.floor(q) + 0.5, sameWay = dirOf(Math.floor(q)) === dirOf(Math.floor(q) + 1);
          const touch = sameWay && Math.abs(q - half) < Math.abs(q - n) ? false : /[DUx]/.test(kd(n));
          if (dp !== (touch ? 0 : 1)) bad.push(where + ': across the strings at depth ' + dp.toFixed(2) + ', should be ' + (touch ? 0 : 1));
          if (touch) { const down = dirOf(n) === 'D'; lit.forEach((on, j) => { const sy = cy + (j - 2.5) * sp, reached = down ? topY >= sy - 0.5 : topY <= sy + 0.5, far = down ? topY >= sy + 0.5 : topY <= sy - 0.5;
            if (kd(n) === 'x' ? on : (on && !reached) || (!on && far)) bad.push(where + ': string ' + (j + 1) + (on ? ' lit' : ' not lit') + ', pick at ' + topY.toFixed(1)); }); } }
        if (dp > 0.5 && lit.some(Boolean)) bad.push(where + ': a string lit while the pick is in the air'); }
      v.destroy(); });
    const v = LGStrumVis.create(c, { steps: PATTERNS[0].steps }); v.trail = [[0, 1], [0, 0.9]]; v.oneShot = true; v.once(99, 3, 0.4, 0.15); const cleared = v.trail.length === 0; v.destroy(); c.remove();
    return { frames, across, bad, cleared }; });
  row(every.bad.length === 0 && every.cleared && every.across > 500, 'Strum picture: every drawn frame of every pattern (both picks, touching or in the air, caption, lit strings)',
    every.bad.length ? every.bad.length + ' wrong, first: ' + every.bad.slice(0, 4).join('; ') : `${every.frames} frames over the 6 patterns and the test's own same-way one, ${every.across} with the pick across the strings: picks level, against the strings on every strum and chk and in the air on every miss and half-way return from the first string to the last, caption agrees, strings light as the pick reaches them; a new Step clears the trail ${every.cleared}`);
  // a 6-step bar (3 beats, for the song map) and a booked step that plays something else (a song's last bar)
  const six = await page.evaluate(() => { const c = document.createElement('canvas'); c.style.width = '300px'; document.body.appendChild(c);
    const v = LGStrumVis.create(c, { steps: ['D','-','D','U','D','U'] }); v.mark(1, 6, 0.3); v.mark(1.3, 7, 0.3, '-');
    const r = { first: v.kindAt(6), over: v.kindAt(7), plain: v.kindAt(9), m6: LGStrumVis.motion(['D','-','D','U','D','U'], 6).down };
    v.destroy(); c.remove(); return r; });
  row(six.first === 'D' && six.over === '-' && six.plain === 'U' && six.m6 === true, 'Strum picture: 3 beats a bar, and a step marked as silent', `step 7 of a 6-step bar plays ${six.first}, a step marked silent plays "${six.over}", step 10 plays ${six.plain}`);
  const pic = sel => page.evaluate(s => { const c = document.querySelector(s); return c && c.width ? c.toDataURL() : ''; }, sel);
  const logged = kind => page.evaluate(k => typeof plLoad === 'function' ? plLoad().filter(e => e.k === k).length : -1, kind);
  const run = () => page.evaluate(() => svRun ? { idx: svRun.idx, bpm: svRun.clock.bpm, running: svRun.clock.running } : null);
  const log0 = await logged('playalong');
  await page.locator('#patbtn-4').scrollIntoViewIfNeeded(); await page.tap('#patbtn-4'); await sleep(700);
  let r = await run(); const shown = await page.evaluate(() => { const p = document.getElementById('svp-4'); return !!p && !p.hidden && p.querySelector('canvas').clientWidth > 0; });
  const f1 = await pic('#svp-4 canvas'); await sleep(170); const f2 = await pic('#svp-4 canvas');
  const lit = await page.evaluate(() => document.querySelectorAll('.beat.hit[data-p="4"]').length);
  row(!!(r && r.running) && shown && f1 && f1 !== f2 && lit === 1, 'Strum: Play shows the swinging pick, moving in time', `running ${!!(r && r.running)}, picture shown ${shown}, picture moved ${!!f1 && f1 !== f2}, lit step ${lit}`);
  // while it plays, each drawn frame near a strum shows the pick against the strings, near a miss out in the air
  const fr = await page.evaluate(async () => { svView.trace = []; await new Promise(r => setTimeout(r, 2500)); const tr = svView.trace; svView.trace = null;
    const st = PATTERNS[4].steps, hit = n => /[DUx]/.test(st[((n % st.length) + st.length) % st.length]);
    let near = 0, nearMiss = 0, bad = 0; tr.forEach(f => { if (f[1] === null) return; const n = Math.round(f[1]); if (Math.abs(f[1] - n) > 0.08) return;
      if (hit(n)) { near++; if (f[3] > 0.2) bad++; } else { nearMiss++; if (f[3] < 0.8) bad++; } });
    return { frames: tr.length, near, nearMiss, bad }; });
  row(fr.near > 3 && fr.nearMiss > 0 && fr.bad === 0, 'Strum: while playing, the pick is against the strings on strums and out in the air on misses',
    `${fr.frames} frames in 2.5 s: ${fr.near} near a strum, ${fr.nearMiss} near a miss, ${fr.bad} wrong`);
  await page.evaluate(() => { const e = document.querySelector('#pat-Island input[type=range]'); e.value = 70; e.dispatchEvent(new Event('input')); }); await sleep(100);
  r = await run(); row(r && r.bpm === 70, 'Strum: speed slider while playing', 'set to 70, clock at ' + (r && r.bpm));
  await page.tap('#svp-4 .sv-slow'); await sleep(100); r = await run();
  const slowTxt = await page.locator('#svp-4 .sv-slow').innerText(), slowBpm = await page.locator('#bpm-4').innerText();
  row(r && r.bpm === 35 && /on/.test(slowTxt) && /35/.test(slowBpm), 'Strum: Slow on', `clock at ${r && r.bpm} (half of 70), button "${slowTxt}", speed shown "${slowBpm}"`);
  await page.evaluate(() => { const e = document.querySelector('#pat-Island input[type=range]'); e.value = 51; e.dispatchEvent(new Event('input')); }); await sleep(100);
  const odd = await page.evaluate(() => ({ bpm: svRun.clock.bpm, spt: svRun.clock.secondsPerTick() }));
  row(odd.bpm === 25.5 && Math.abs(odd.spt - 60 / 25.5 / 2) < 1e-9, 'Strum: Slow at an odd speed (51)', `clock at ${odd.bpm}, ${(odd.spt * 1000).toFixed(1)} ms a step (twice the ${(60 / 51 / 2 * 1000).toFixed(1)} ms at 51)`);
  await page.evaluate(() => { const e = document.querySelector('#pat-Island input[type=range]'); e.value = 70; e.dispatchEvent(new Event('input')); }); await sleep(100);
  await page.tap('#svp-4 .sv-slow'); await sleep(100); r = await run();
  row(r && r.bpm === 70, 'Strum: Slow off', 'clock at ' + (r && r.bpm));
  const g0 = await pic('#svp-4 canvas'); await page.tap('#svp-4 .sv-views .chip[data-v="mirror"]'); await sleep(250);
  let set = await page.evaluate(() => LGStrumVis.settings()); const g1 = await pic('#svp-4 canvas');
  row(set.view === 'mirror' && g0 !== g1, 'Strum: Mirror', `setting ${set.view}, picture redrawn ${g0 !== g1}`);
  await page.tap('#svp-4 .sv-hands .chip[data-v="L"]'); await sleep(150); set = await page.evaluate(() => LGStrumVis.settings());
  row(set.hand === 'L', 'Strum: Left-handed', 'setting ' + set.hand);
  await page.tap('#svp-4 .sv-hands .chip[data-v="R"]'); await page.tap('#svp-4 .sv-views .chip[data-v="me"]'); await sleep(150); set = await page.evaluate(() => LGStrumVis.settings());
  row(set.hand === 'R' && set.view === 'me', 'Strum: Right-handed and My view', `${set.hand}, ${set.view}`);
  await sleep(600); await page.tap('#patbtn-4'); await sleep(250); r = await run(); const log1 = await logged('playalong');
  row(!r && log1 === log0 + 1, 'Strum: Stop logs the time as practice', `running ${!!r}, practice entries ${log0} -> ${log1}`);
  // Step through the whole Percussive Strum (D - x U D - x U): each tap lights its step and sounds
  // only when the step strums (a muted x too); the pick swings in, through the strings, and rests past them
  await page.tap('#patbtn-5'); await sleep(300); await page.tap('#patbtn-5'); await sleep(200);
  const per = await page.evaluate(() => { window.__chk = 0; const c = window.chuck; window.chuck = function (...a) { window.__chk++; return c.apply(this, a); }; return PATTERNS[5].steps; }); const taps = [];
  for (let n = 0; n < 8; n++) {
    const s0 = await page.evaluate(() => window.__ct.sounds + window.__chk);   // a muted chk is a noise buffer, counted through chuck()
    await page.tap('#svp-5 .sv-step'); await sleep(40); const a = await pic('#svp-5 canvas'); await sleep(80); const b = await pic('#svp-5 canvas');
    await sleep(160); const lit = await page.evaluate(() => [...document.querySelectorAll('.beat.hit[data-p="5"]')].map(x => x.dataset.i).join());
    await sleep(900); const rest = await page.evaluate(() => ({ playing: svView.playing, rest: svView.rest })); const s1 = await page.evaluate(() => window.__ct.sounds + window.__chk);
    const want = per[n] !== '-';
    taps.push({ ok: lit === String(n) && (s1 > s0) === want && a !== b && !rest.playing && rest.rest === n + 0.5, txt: `${n + 1}:${per[n]} ${s1 > s0 ? 'sound' : 'silent'}${a !== b ? ', swings' : ', still'}, rests at ${rest.rest}` });
  }
  row(taps.every(x => x.ok), 'Strum: Step, one step per tap through a whole pattern', taps.map(x => x.txt).join('; '));
  // the test's own pattern (D D U D D D U D, in The Rock Drive's place) strums the same way twice in a row: each Step still swings in from the
  // incoming side and rests past the strings, and two quick taps both swing through, in order
  const swap = on => page.evaluate(on => { if (on) { window.__rock = window.__rock || PATTERNS[2].steps; PATTERNS[2].steps = window.__sameWay; } else PATTERNS[2].steps = window.__rock; }, on);
  await swap(true);
  await page.tap('#patbtn-2'); await sleep(300); await page.tap('#patbtn-2'); await sleep(200);
  const ys = [];
  for (let n = 0; n < 3; n++) { await page.tap('#svp-2 .sv-step'); await sleep(1300); ys.push(await page.evaluate(() => { svView.trace = []; svView.redraw(); const f = svView.trace.pop(); svView.trace = null; return { y: f[2], air: f[6], solo: svView.solo }; })); }
  await page.evaluate(() => { svView.trace = []; });
  await page.tap('#svp-2 .sv-step'); await sleep(30); await page.tap('#svp-2 .sv-step'); await sleep(1800);
  const dbl = await page.evaluate(() => { const tr = svView.trace; svView.trace = null;
    const steps = new Set(tr.filter(f => f[1] !== null).map(f => Math.round(f[1]))); return { frames: tr.length, swung: [...steps].sort((a, b) => a - b), rest: svView.rest }; });
  row(ys[0].y > 0.9 && ys[1].y > 0.9 && ys[2].y < -0.9 && ys.every(f => f.air) && dbl.swung.includes(3) && dbl.swung.includes(4) && dbl.rest === 4.5, 'Strum: Step on a same-way pair (the test\'s own pattern), and two quick taps',
    `after D, D, U the pick rests at ${ys.map(f => f.y.toFixed(2)).join(', ')} (1 = past the high e, -1 = past the low E), drawn in the air ${ys.map(f => f.air).join(', ')}; two quick taps swung through steps ${dbl.swung.join(', ')} and rested at ${dbl.rest}`);
  // Step strokes still queued are silenced by Play (they have their own output), and their lights cancelled
  for (let k = 0; k < 3; k++) await page.tap('#svp-2 .sv-step');   // the Rock Drive panel, open from the check above
  await page.tap('#patbtn-2'); await sleep(50);
  const cut = await page.evaluate(() => ({ out: svStepOut === null, timers: svStepTimers.length, queued: svView ? svView.shots.length : -1, running: !!svRun }));
  row(cut.out && cut.timers === 0 && cut.queued === 0 && cut.running, 'Strum: Play silences Step strokes still queued', `Step output closed ${cut.out}, light timers ${cut.timers}, strokes queued ${cut.queued}, pattern playing ${cut.running}`);
  await page.tap('#patbtn-2'); await sleep(150); await swap(false);
  await page.tap('#patbtn-0'); await sleep(400); r = await run(); const other = await page.evaluate(() => [!document.getElementById('svp-0').hidden, document.getElementById('svp-4').hidden]);
  row(r && r.idx === 0 && other[0] && other[1], 'Strum: Play on another pattern moves the picture there', `playing pattern ${r && r.idx}, its panel shown ${other[0]}, the old one closed ${other[1]}`);
  await page.evaluate(() => seqStop()); await sleep(100);

  // whatever stopped the old pattern player still stops it, and each run logs once
  const stops = [];
  for (const [what, act] of [['a song\'s Play', "document.querySelector('#songList .play') ? 0 : 0; switchTab('songs'); document.querySelector('#songList .play').click()"],
                             ['the metronome\'s Play', "openMetronome(); document.getElementById('mPlay').click()"],
                             ['play-along\'s Play', "openPlayAlong(encodeURIComponent(songKey(SONGS[0]))); paPlay()"]]) {
    await page.evaluate(() => { switchTab('strum'); }); await sleep(150);
    const before = await logged('playalong');
    await page.evaluate(() => togglePattern(2)); await sleep(1300);
    await page.evaluate(a => eval(a), act); await sleep(300);
    const after = await page.evaluate(() => ({ run: !!svRun, lit: document.querySelectorAll('.beat.hit[data-p="2"]').length }));
    stops.push({ ok: !after.run && after.lit === 0 && (await logged('playalong')) >= before + 1, txt: `${what}: pattern ${after.run ? 'still playing' : 'stopped'}` });
    await page.evaluate(() => { seqStop(); if (typeof closeMetronome === 'function') closeMetronome(); if (typeof closePlayAlong === 'function') closePlayAlong(); document.querySelectorAll('.play.playing').forEach(b => b.click()); }); await sleep(150);
  }
  row(stops.every(x => x.ok), 'Strum: a song, the metronome and play-along each stop a playing pattern', stops.map(x => x.txt).join('; '));

  // the view and hand are saved on the device (this test starts each load with empty storage, so it
  // reads what was saved and that the picture's own reader takes it back)
  const kept = await page.evaluate(() => { LGStrumVis.set('view', 'mirror'); LGStrumVis.set('hand', 'L'); const saved = localStorage.getItem('lg_strumvis');
    LGStrumVis.set('view', 'me'); LGStrumVis.set('hand', 'R'); return saved; });
  let keptObj = {}; try { keptObj = JSON.parse(kept); } catch (e) {}
  row(keptObj.view === 'mirror' && keptObj.hand === 'L', 'Strum picture: Mirror and Left-handed saved on the device', 'saved ' + kept);

  // play-along: the small picture under the chord boxes, in time with the song's own pattern
  // live, on the real audio clock (round 2 of the outside check on SV2): every pattern on the Strum tab at
  // 60 bpm for 5 s, then the small pictures in play-along and the metronome. Each drawn frame within 0.05 of
  // a step of a crossing is checked: on a strum or chk the pick is against the strings and the caption does
  // not say "air"; on a miss or a half-way return it is in the air and the caption says so; both picks level.
  // On the Strum tab every crossing of the bar (each step, each half-way return) must have been seen.
  await page.evaluate(() => { window.__svLive = (v, tr) => {
    const hit = d => /[DUx]/.test(d), dirOf = n => /[DU]/.test(v.kindAt(n)) ? v.kindAt(n) : (((n % 2) + 2) % 2 === 0 ? 'D' : 'U');
    const seen = new Set(), types = {}, bad = [];
    const L = v.steps.length;
    tr.forEach(f => { if (f[1] === null) return; const q = f[1], n = Math.round(q), hf = Math.floor(q) + 0.5; let at = null, touch = false;
      if (f[9] !== ((Math.floor(q) % L) + L) % L) bad.push('count row lights ' + (f[9] + 1) + ' at step ' + q.toFixed(2));   // the count follows the heard step
      if (Math.abs(q - n) < 0.05) { at = n; touch = hit(v.kindAt(n)); }
      else if (Math.abs(q - hf) < 0.05 && dirOf(Math.floor(q)) === dirOf(Math.floor(q) + 1)) at = hf;
      if (at === null) return; seen.add(((at % 8) + 8) % 8);
      const kd = at % 1 ? 'return' : v.kindAt(at) === 'x' ? 'chk' : touch ? 'strum' : 'miss'; types[kd] = (types[kd] || 0) + 1;
      if (f[6] === touch || (f[3] === 0) !== touch || /air/i.test(f[8]) === touch || Math.abs(f[4] - f[5]) > 0.01) bad.push(kd + ' at ' + q.toFixed(2) + ': depth ' + f[3].toFixed(2) + ', caption "' + f[8] + '"'); });
    const want = []; for (let s = 0; s < 8; s++) { want.push(s); if (dirOf(s) === dirOf(s + 1)) want.push(s + 0.5); }
    return { missing: want.filter(x => !seen.has(x)), types, bad, frames: tr.length }; }; });
  const live = [];
  // the 6 patterns, then the test's own same-way pattern in The Rock Drive's place: the half-way returns, live
  for (const i of [0, 1, 2, 3, 4, 5, 'same']) { if (i === 'same') { await swap(true); await liveRun(2, 'same-way pairs (test only)'); await swap(false); } else await liveRun(i); }
  async function liveRun(i, label) {
    await page.locator('#patbtn-' + i).scrollIntoViewIfNeeded(); await page.tap('#patbtn-' + i); await sleep(300);
    const r = await page.evaluate(async i => { const e = document.querySelector('#pat-' + PATTERNS[i].id + ' input[type=range]'); e.value = 60; e.dispatchEvent(new Event('input'));
      await new Promise(r => setTimeout(r, 300)); svView.trace = []; await new Promise(r => setTimeout(r, 5000)); const tr = svView.trace; svView.trace = null; return window.__svLive(svView, tr); }, i);
    await page.tap('#patbtn-' + i); await sleep(200);
    live.push(Object.assign({ id: label || await page.evaluate(i => PATTERNS[i].id, i) }, r));
  }
  const ok = live.length === 7 && live[6].types.return > 0 && live.every(r => !r.missing.length && !r.bad.length && r.frames > 200);
  row(ok, 'Strum: all 6 patterns and the same-way test one playing at 60 bpm, touching or in the air at every crossing',
    live.map(r => `${r.id}: ${Object.entries(r.types).map(([t, n]) => t + ' ' + n).join(', ')}` + (r.missing.length ? `, not seen ${r.missing.join(' ')}` : '') + (r.bad.length ? `, wrong ${r.bad.length}: ${r.bad.slice(0, 2).join('; ')}` : '')).join(' | '));
  { const sk = await page.evaluate(() => encodeURIComponent(songKey(SONGS[0])));
    await swap(true);   // the test's own same-way pattern, so half-way returns are seen here too
    await page.evaluate(k => openPlayAlong(k), sk); await sleep(300); await page.tap('#paGo'); await sleep(2600);
    const pr = await page.evaluate(async () => { pa.sv.trace = []; await new Promise(r => setTimeout(r, 6000)); const tr = pa.sv.trace; pa.sv.trace = null; return window.__svLive(pa.sv, tr); });
    await page.tap('#paGo'); await sleep(150); await page.evaluate(() => closePlayAlong()); await sleep(100); await swap(false);
    await page.evaluate(() => openMetronome()); await sleep(200); await page.tap('#mStrum button[data-p="Folk"]'); await page.tap('#mPlay'); await sleep(800);
    const mr = await page.evaluate(async () => { const v = LGMetronome.strumPicture; v.trace = []; await new Promise(r => setTimeout(r, 6000)); const tr = v.trace; v.trace = null; return window.__svLive(v, tr); });
    await page.tap('#mPlay'); await sleep(150); await page.tap('#mStrum button[data-p=""]'); await page.evaluate(() => closeMetronome()); await sleep(100);
    const sm = r => Object.entries(r.types).map(([t, n]) => t + ' ' + n).join(', ') + (r.bad.length ? `, wrong ${r.bad.length}: ${r.bad.slice(0, 2).join('; ')}` : '');
    row(!pr.bad.length && pr.types.strum > 3 && pr.types.return > 0 && !mr.bad.length && mr.types.strum > 3 && mr.types.miss > 0,
      'Play-along and metronome small pictures: touching or in the air at every crossing seen', `play-along (the test's own pattern): ${sm(pr)} | metronome (Folk Roll): ${sm(mr)}`); }

  const k = await page.evaluate(() => encodeURIComponent(songKey(SONGS[0])));
  const pl0 = await logged('playalong');
  await page.evaluate(k => openPlayAlong(k), k); await sleep(300);
  await page.tap('#paGo'); await sleep(3600);
  const pa1 = await page.evaluate(() => ({ on: !!(pa.sv && pa.sv.playing), pos: pa.sv ? pa.sv.pos() : null, w: document.getElementById('paSv').clientWidth }));
  const pf1 = await pic('#paSv'); await sleep(170); const pf2 = await pic('#paSv');
  row(pa1.on && pa1.pos !== null && pa1.w > 0 && pf1 !== pf2, 'Play-along: strum picture moves with the song', `drawing ${pa1.on}, step ${pa1.pos === null ? 'none' : pa1.pos.toFixed(2)}, picture moved ${pf1 !== pf2}`);
  await page.tap('#paGo'); await sleep(200); const pl1 = await logged('playalong');
  await page.evaluate(() => closePlayAlong()); await sleep(100); const pl2 = await logged('playalong');
  row(pl1 === pl0 + 1 && pl2 === pl1, 'Play-along: Stop logs the time as practice, closing adds nothing', `practice entries ${pl0} -> ${pl1}, after closing ${pl2}`);
  // closing while it plays counts the time played, once (the player practised; many close without Stop)
  await page.evaluate(k => openPlayAlong(k), k); await sleep(200); await page.tap('#paGo'); await sleep(1500);
  await page.evaluate(() => closePlayAlong()); await sleep(150); const pl3 = await logged('playalong');
  row(pl3 === pl2 + 1, 'Play-along: closing while it plays logs the time once', `practice entries ${pl2} -> ${pl3}`);

  // metronome: the picture shows only with a strum chosen
  const m0 = await logged('metronome');
  await page.evaluate(() => openMetronome()); await sleep(200);
  await page.tap('#mStrum button[data-p=""]'); await sleep(100);
  const hid = await page.evaluate(() => document.getElementById('mSv').hidden);
  await page.tap('#mStrum button[data-p="Folk"]'); await sleep(100);
  const vis = await page.evaluate(() => { const c = document.getElementById('mSv'); if (c.hidden || !c.clientWidth) return false; c.scrollIntoView({ block: 'end' }); const r = c.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; });
  row(hid && vis, 'Metronome: strum picture only with a strum on', `hidden with clicks only ${hid}, shown with Folk Roll and scrolled fully into view ${vis}`);
  await page.tap('#mPlay'); await sleep(1200); const mf1 = await pic('#mSv'); await sleep(170); const mf2 = await pic('#mSv');
  row(mf1 && mf1 !== mf2, 'Metronome: strum picture moves while it plays', 'picture moved ' + (mf1 !== mf2));
  await page.tap('#mPlay'); await sleep(200); const m1 = await logged('metronome');
  await page.evaluate(() => closeMetronome()); await sleep(100); const m2 = await logged('metronome');
  row(m1 === m0 + 1 && m2 === m1, 'Metronome: Stop logs the time as practice, closing adds nothing', `practice entries ${m0} -> ${m1}, after closing ${m2}`);
} catch (e) { row(false, 'Strum picture checks', String(e.message || e).split('\n')[0]); }
// ---------- 4. the Lean Guitarist Club lock (FC) ----------
if (process.env.CT_PROGRESS) console.error('[section 4: club lock]', Math.round((Date.now() - t0) / 1000), 's');
// The club states sit behind sign-in, so the walk above sees only the signed-out card. Here the test
// plays a signed-in player in the page (sbUser and accessOk set in the browser, no real session) and
// answers the app's read of its own access row itself, so no account is needed and nothing is written.
try {
  const p = page;
  await fresh(p);
  let clubDelay = 0; // ms the test holds the access read back, to play a slow connection
  let clubRow = null; // what the access row read answers: an object, 'nocolumn' (42703), or null (no club)
  await p.route(/\/rest\/v1\/access\?.*club_until/, async route => {
    if (clubDelay) await sleep(clubDelay);
    if (clubRow === 'nocolumn') return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: '42703', message: 'column access.club_until does not exist' }) });
    const r = { club_until: null, club_status: null, ...(clubRow || {}) };
    const one = /vnd\.pgrst\.object/.test(route.request().headers()['accept'] || '');
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? r : [r]) });
  });
  // no real navigation to the club page from these checks: the link's own handler still runs
  await p.evaluate(() => document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#fcJoin')) e.preventDefault(); }, true));
  const home = () => p.evaluate(() => { const c = document.querySelector('#t-home .fc-card'); return c ? c.innerText.replace(/\s+/g, ' ').trim() : ''; });
  const PRICE = '$1 for 7 days, then $19 a month. Cancel any time. Included while your membership is active. Charged in US dollars.';
  const iso = ms => new Date(Date.now() + ms).toISOString();
  const back = () => p.evaluate(() => { lastPull = Date.now(); plLastPull = Date.now(); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  const signIn = () => p.evaluate(async () => { sbUser = { id: 'click-test-user', email: 'click-test@example.com' }; accessOk = true; await LGClub.refresh(); renderHome(); });

  // The join link is one setting, LGClub.JOIN_URL. While it is null (no live club page yet) the card
  // shows the price and "Opening soon" with nothing that leads to the club page
  const noJoin = () => p.evaluate(() => [...document.querySelectorAll('#t-home .fc-card button, #t-home .fc-card a, #fcAcct button, #fcJoin')].filter(e => /Join/.test(e.innerText) || e.id === 'fcJoin').length);
  const url0 = await p.evaluate(() => LGClub.JOIN_URL);
  let h0 = await home();
  if (url0 === null) {
    row(h0.includes('Opening soon') && h0.includes(PRICE) && (await noJoin()) === 0, 'Club: join link not set yet, card says "Opening soon" with nothing to tap', h0.slice(0, 120));
    clubRow = null; await signIn(); await p.evaluate(() => showSignin('account')); await sleep(200);
    h0 = await home(); const n0 = await noJoin(); await p.evaluate(() => { closeSignin(); sbUser = null; accessOk = false; renderHome(); });
    row(h0.includes('Opening soon') && n0 === 0, 'Club: join link not set yet, signed in: Home and account screen offer no Join', h0.slice(0, 80));
  } else {
    row(true, 'Club: join link set', url0);
    // the walk above may have tapped Join (a checkout trip is noted) or left a sheet open: start these checks clean
    await p.evaluate(() => { try { closeSignin(); } catch (_) {} sbUser = null; accessOk = false; try { localStorage.removeItem('lg_club_checkout'); } catch (_) {} renderHome(); });
    await sleep(200);
  }
  await p.evaluate(() => { LGClub.JOIN_URL = 'https://offers.leanguitarist.com/club/'; renderHome(); });
  let h = await home();
  row(h.includes('Join the Lean Guitarist Club') && h.includes(PRICE) && h.includes('Already a member? Sign in') && !/US\$/.test(h), 'Club: signed out, Home shows the club card', h.slice(0, 120));
  await p.tap('#t-home .fc-card .fc-btn'); await sleep(300);
  const sheet = await p.evaluate(() => { const a = document.getElementById('fcJoin'); return { shown: getComputedStyle(document.getElementById('loginGate')).display !== 'none', href: a && a.href, target: a && a.target, text: document.getElementById('siBody').innerText }; });
  row(sheet.shown && sheet.href === 'https://offers.leanguitarist.com/club/' && sheet.target === '_blank' && sheet.text.includes(PRICE), 'Club: card opens the club sheet', `sheet ${sheet.shown ? 'open' : 'closed'}, Join goes to ${sheet.href} (${sheet.target})`);
  await p.tap('#fcJoin'); await sleep(300);
  const went = await p.evaluate(() => ({ at: ((() => { try { return JSON.parse(localStorage.getItem('lg_club_checkout')); } catch (_) { return null; } })() || {}).at || 0, shown: getComputedStyle(document.getElementById('loginGate')).display !== 'none' }));
  row(went.at > 0 && !went.shown, 'Club: Join for $1 notes the trip to the club page and closes the sheet', `noted ${went.at ? 'yes' : 'no'}, sheet ${went.shown ? 'still open' : 'closed'}`);
  await p.evaluate(() => localStorage.removeItem('lg_club_checkout'));

  clubRow = null; await signIn(); h = await home();
  row(h.includes('Join the Lean Guitarist Club') && !h.includes('Already a member'), 'Club: signed in, not in the club (Core Chord Formula or founding buyer)', h.slice(0, 80));
  await p.evaluate(() => showSignin('account')); await sleep(200);
  let acct = await p.evaluate(() => (document.getElementById('fcAcct') || {}).innerText || '');
  row(/not in the Lean Guitarist Club/.test(acct) && /Join the Lean Guitarist Club/.test(acct), 'Club: account screen, not in the club', acct.replace(/\s+/g, ' ').slice(0, 90));
  await p.evaluate(() => closeSignin());

  clubRow = 'nocolumn'; await signIn(); h = await home();
  row(h.includes('Join the Lean Guitarist Club'), 'Club: club columns missing on access (42703) means not in the club', h.slice(0, 60));

  clubRow = { club_until: iso(5 * 864e5), club_status: 'trial' }; await signIn(); h = await home();
  const inClub = await p.evaluate(() => LGClub.isMember());
  row(inClub && h.includes("You're in the Lean Guitarist Club") && /7-day trial, open until \d+ \w+ 20\d\d/.test(h), 'Club: club member (trial) sees the club open', h.slice(0, 110));
  await p.evaluate(() => showSignin('account')); await sleep(200);
  acct = await p.evaluate(() => (document.getElementById('fcAcct') || {}).innerText || '');
  row(/open until \d+ \w+ 20\d\d/.test(acct) && !/Join/.test(acct), 'Club: account screen shows the club and its end date', acct.replace(/\s+/g, ' ').slice(0, 90));
  await p.evaluate(() => closeSignin());
  for (const [st, want] of [['active', /active, open until/], ['cancelled', /cancelled\. Your membership stays open until/], ['past_due', /didn't go through/]]) {
    clubRow = { club_until: iso(3 * 864e5), club_status: st }; await signIn(); h = await home();
    row(want.test(h), `Club: ${st} member wording`, h.replace(/^.*?Club /, '').slice(0, 100));
  }

  clubRow = { club_until: iso(5 * 864e5), club_status: 'active' }; await signIn();
  clubRow = { club_until: iso(-60000), club_status: 'cancelled' }; await back(); await sleep(800); h = await home();
  row(h.includes('Join the Lean Guitarist Club') && !(await p.evaluate(() => LGClub.isMember())), 'Club: club_until passed, locked again on return to the app', h.slice(0, 60));
  // LGC rejoin (17 Dec 2026): a former member (cancelled, time paid for passed). While the rejoin checkout is not
  // set, Join is exactly as for everyone; once set, it goes to the rejoin checkout with no $1 week shown.
  // A member, even one who has cancelled inside the time paid for, never gets it.
  const P29 = t => /(\$|US\$|A\$|USD|AUD)\s*29(\.\d\d)?(?!\d)|(?<![\d.])29(\.\d\d)?\s*(USD|AUD|dollars?|a\s+month|per\s+month|\/\s*mo(nth)?)\b/i.test(String(t).replace(/Save \$29\b/g, ''));
  globalThis.__P29 = P29;
  const sheetNow = () => p.evaluate(() => { openClub(); const a = document.getElementById('fcJoin'); const r = { href: a ? a.getAttribute('href') : '', label: a ? a.innerText.trim() : '', text: document.getElementById('siBody').innerText.replace(/\s+/g, ' ') }; closeSignin(); return r; });
  const rjShipped = await p.evaluate(() => LGClub.REJOIN_URL);
  row(rjShipped === 'https://leanguitarist.com/club-rejoin-3741', 'Club rejoin: the app ships with the live rejoin checkout (CLUB_REJOIN_URL club-rejoin-3741)', String(rjShipped));
  await p.evaluate(() => { LGClub.REJOIN_URL = null; });
  let rj = await sheetNow();
  row(rj.href === (await p.evaluate(() => LGClub.JOIN_URL)) && rj.label === 'Join for $1' && rj.text.includes(PRICE) && (await p.evaluate(() => LGClub.isFormer())), 'Club rejoin: not set, a former member joins on the club checkout as before', `${rj.label} -> ${rj.href}`);
  await p.evaluate(() => { LGClub.REJOIN_URL = 'https://leanguitarist.com/club-rejoin-3741'; renderHome(); });
  rj = await sheetNow(); h = await home();
  row(rj.href === 'https://leanguitarist.com/club-rejoin-3741' && rj.label === 'Join the club' && !rj.text.includes('$1 for 7 days') && !h.includes('$1 for 7 days') && !P29(rj.text + h), 'Club rejoin: set, a former member goes to the rejoin checkout, no $1 week, no price number', `${rj.label} -> ${rj.href}`);
  clubRow = { club_until: iso(-60000), club_status: null }; await signIn(); rj = await sheetNow();
  row(rj.href === (await p.evaluate(() => LGClub.JOIN_URL)) && rj.label === 'Join for $1', 'Club rejoin: set, a player with no cancelled status still joins on the club checkout', `${rj.label} -> ${rj.href}`);
  clubRow = { club_until: iso(3 * 864e5), club_status: 'cancelled' }; await signIn(); rj = await sheetNow();
  row(!rj.href && /You're in the club/.test(rj.text), 'Club rejoin: set, a member who cancelled inside the time paid for is still in the club, no rejoin', rj.text.slice(0, 60));
  clubRow = { club_until: iso(20 * 864e5), club_status: 'active' }; await signIn(); rj = await sheetNow(); h = await home();
  row(!rj.href && /You're in the club/.test(rj.text) && !(await p.evaluate(() => LGClub.isFormer())) && !/Join/.test(h), 'Club rejoin: set, an active member is in the club, never sent to the rejoin checkout', rj.text.slice(0, 60));
  // (outside check rounds 1 and 2) every Join entry point, tapped for real, in both settings: the Home club card, the
  // account screen, the founders' card. Each card's own text, the sheet it opens, and the link the final tap asks for
  // (caught before the browser leaves, so no checkout is loaded or paid). No $29 in any form on any of them.
  const tapToSheet = async (sel, acct) => {
    await p.evaluate(a => { try { closeSignin(); } catch (_) {} if (a) showSignin('account'); }, !!acct); await sleep(200);
    const before = await p.evaluate(a => (a ? (document.getElementById('fcAcct') || {}).innerText : document.getElementById('t-home').innerText) || '', !!acct);
    await p.tap(sel); await sleep(200);
    const r = await p.evaluate(() => { const a = document.getElementById('fcJoin'); return { href: a ? a.getAttribute('href') : '', label: a ? a.innerText.trim() : '', text: document.getElementById('siBody').innerText.replace(/\s+/g, ' ') }; });
    await p.evaluate(() => { window.__went = null; window.__grab = e => { const a = e.target.closest && e.target.closest('a'); if (a) { window.__went = a.href; e.preventDefault(); } }; window.addEventListener('click', window.__grab, true); });
    if (r.href) { await p.tap('#fcJoin'); await sleep(200); }
    r.went = await p.evaluate(() => { window.removeEventListener('click', window.__grab, true); window.__grab = null; try { closeSignin(); } catch (_) {} localStorage.removeItem('lg_club_checkout'); return window.__went; });
    r.card = before.replace(/\s+/g, ' ');
    return r;
  };
  const RJU = 'https://leanguitarist.com/club-rejoin-3741';
  const JU = await p.evaluate(() => LGClub.JOIN_URL);
  for (const on of [false, true]) {
    await p.evaluate(u => { LGClub.REJOIN_URL = u; }, on ? RJU : null);
    clubRow = { club_until: iso(-60000), club_status: 'cancelled' }; await signIn();
    const viaCard = await tapToSheet('#t-home .fc-card .fc-btn');
    const viaAcct = await tapToSheet('#fcAcct button:has-text("Join the Lean Guitarist Club")', true);
    clubRow = { club_until: iso(-60000), club_status: 'cancelled', founder: true }; await signIn();
    const viaFd = await tapToSheet('#t-home .fd-card .fc-btn');
    const all = [viaCard, viaAcct, viaFd];
    const ok = on
      ? all.every(v => v.href === RJU && v.went === RJU && v.label === 'Join the club' && !v.text.includes('$1 for 7 days')) && !viaCard.card.includes('$1 for 7 days') && !viaFd.card.includes('$1 for 7 days')
      : all.every(v => v.href === JU && v.went === JU && v.label === 'Join for $1' && v.text.includes(PRICE)) && viaCard.card.includes(PRICE) && viaFd.card.includes(PRICE);
    const noP = !all.some(v => P29(v.text + ' ' + v.card));
    row(ok && noP, `Club rejoin: ${on ? 'set' : 'not set'}, a former member's Home card, account screen and founders' card ${on ? 'all lead to the rejoin checkout, no $1 week' : 'show the club price and lead to the club checkout as before'}, no $29 anywhere`, all.map((v, k) => `${['card', 'account', 'founders'][k]} ${v.label} -> ${v.went}`).join('; '));
  }
  // (#25 outside check) with the rejoin checkout set, nobody but a former member is offered it, on any entry point:
  // a player with no status, a member who cancelled inside the time paid for, an active member (the feed writes a
  // contact with an active subscription and a cancelled duplicate checkout as one of these two member rows).
  // Exact expectations, with the shipped club checkout address (the test's own is put back after): a player not in
  // the club (no status) has every entry point, and each opens "Join for $1" on the club checkout; a member (cancelled
  // inside the time paid for, or active) has no Join or upgrade button at all. A failed tap fails the row.
  const testJoin2 = await p.evaluate(() => LGClub.JOIN_URL);
  await p.evaluate(u => { LGClub.REJOIN_URL = u; LGClub.JOIN_URL = CLUB_JOIN_URL; }, RJU);
  const SJU = await p.evaluate(() => CLUB_JOIN_URL);
  const notFormer = [['no status', { club_until: iso(-60000), club_status: null }, false], ['cancelled inside the paid time', { club_until: iso(3 * 864e5), club_status: 'cancelled' }, true], ['active', { club_until: iso(20 * 864e5), club_status: 'active' }, true]];
  const seen = []; let bad = 0;
  for (const [nm, r, member] of notFormer) for (const fd of [false, true]) {
    clubRow = Object.assign({}, r, { founder: fd }); await signIn();
    const who = `${nm}${fd ? ', founder' : ''}`;
    const acctText = fd ? 'See the upgrade' : 'Join the Lean Guitarist Club';
    const surfaces = [['Home card', '#t-home .fc-card .fc-btn', false], ['account', `#fcAcct button:has-text("${acctText}")`, true]].concat(fd ? [["founders' card", '#t-home .fd-card .fc-btn', false]] : []);
    if (member) {
      const btns = await p.evaluate(() => { try { closeSignin(); } catch (_) {} const home = [...document.querySelectorAll('#t-home .fc-card button, #t-home .fc-card a, #t-home .fd-card button, #t-home .fd-card a')].map(e => e.innerText.trim()).filter(t => /join|upgrade/i.test(t)); showSignin('account'); const acct = [...document.querySelectorAll('#fcAcct button, #fcAcct a')].map(e => e.innerText.trim()).filter(t => /join|upgrade/i.test(t)); closeSignin(); return { home, acct }; });
      const ok = !btns.home.length && !btns.acct.length && !(await p.evaluate(() => LGClub.isFormer()));
      if (!ok) bad++;
      seen.push(`${who}: in the club, no Join on Home or account (${ok ? 'none' : JSON.stringify(btns)})`);
    } else for (const [where, sel, acct] of surfaces) {
      let v;
      try { v = await tapToSheet(sel, acct); } catch (e) { v = { href: '', went: null, label: 'tap failed: ' + String(e.message || e).slice(0, 60) }; }
      const ok = v.href === SJU && v.went === SJU && v.label === 'Join for $1';
      if (!ok) bad++;
      seen.push(`${who}, ${where}: ${v.label} -> ${v.went}${ok ? '' : ' (WRONG)'}`);
    }
  }
  await p.evaluate(u => { LGClub.JOIN_URL = u; }, testJoin2);
  row(!bad, "Club rejoin: set, a player with no status (each entry point opens Join for $1 on the club checkout) and a member who cancelled inside the paid time or is active (no Join at all), each plain and as a founder, never get the rejoin checkout", seen.join('; '));
  // (#25 outside check) the shipped addresses, untouched by the test: a former member's final Join tap really opens a
  // new tab on the rejoin checkout (the tab is closed at once; nothing is paid).
  if (rjShipped) {
    const testJoin = await p.evaluate(() => LGClub.JOIN_URL);
    await p.evaluate(u => { LGClub.REJOIN_URL = u; LGClub.JOIN_URL = CLUB_JOIN_URL; }, rjShipped);
    const opened = [];
    for (const [sel, acct, fd] of [['#t-home .fc-card .fc-btn', false, false], ['#fcAcct button:has-text("Join the Lean Guitarist Club")', true, false], ['#t-home .fd-card .fc-btn', false, true]]) {
      clubRow = { club_until: iso(-60000), club_status: 'cancelled', founder: fd }; await signIn();
      await p.evaluate(a => { try { closeSignin(); } catch (_) {} if (a) showSignin('account'); }, acct); await sleep(200);
      await p.tap(sel); await sleep(200);
      const lab = await p.evaluate(() => { const a = document.getElementById('fcJoin'); return a ? a.innerText.trim() : ''; });
      await p.evaluate(() => { if (window.__grab) window.removeEventListener('click', window.__grab, true); window.__grab = null; });
      const tab = p.waitForEvent('popup', { timeout: 10000 }).catch(() => null);
      // the test's own guard (section 4 start) cancels any tap on #fcJoin so the suite never opens a checkout; this
      // row lifts it for the app's real link alone by taking the id off it (its address, target and onclick stay)
      await p.evaluate(() => { const a = document.getElementById('fcJoin'); a.removeAttribute('id'); a.setAttribute('data-ct', 'join'); });
      await p.tap('[data-ct="join"]'); const t = await tab; let u = '';
      if (t) { await t.waitForLoadState('commit', { timeout: 15000 }).catch(() => {}); u = t.url(); await t.close().catch(() => {}); }
      await p.evaluate(() => { try { closeSignin(); } catch (_) {} localStorage.removeItem('lg_club_checkout'); });
      opened.push({ lab, u });
    }
    await p.evaluate(u => { LGClub.JOIN_URL = u; }, testJoin);
    row(opened.every(o => o.lab === 'Join the club' && o.u.startsWith(rjShipped)), "Club rejoin: as shipped, a former member's Join on the Home card, account screen and founders' card opens a new tab on the rejoin checkout", opened.map(o => `${o.lab} -> ${o.u}`).join('; '));
  }
  await p.evaluate(u => { LGClub.REJOIN_URL = u; renderHome(); }, rjShipped);
  clubRow = { club_until: iso(-60000), club_status: 'cancelled' }; await signIn();

  clubRow = { club_until: iso(2500), club_status: 'active' }; await signIn(); const was = await p.evaluate(() => LGClub.isMember());
  await sleep(3500); h = await home();
  row(was && h.includes('Join the Lean Guitarist Club'), 'Club: club_until passes while the app stays open, locks on the dot', `member ${was} -> card: ${h.slice(0, 40)}`);

  clubRow = null; await signIn();
  await p.evaluate(() => { LGClub.cfg.pollMs = 400; LGClub.cfg.pollForMs = 2500; localStorage.setItem('lg_club_checkout', JSON.stringify({ at: Date.now(), user: 'click-test-user' })); });
  await back(); await sleep(300); h = await home();
  const waitTxt = h;
  clubRow = { club_until: iso(7 * 864e5), club_status: 'trial' }; await sleep(1200); h = await home();
  row(/on its way/.test(waitTxt) && /checking every 20 seconds/i.test(waitTxt) && h.includes("You're in the Lean Guitarist Club"), 'Club: back from the club page, "on its way", then open when access arrives', `${waitTxt.slice(0, 60)} -> ${h.slice(0, 50)}`);
  clubRow = null; await signIn(); await p.evaluate(() => localStorage.setItem('lg_club_checkout', JSON.stringify({ at: Date.now(), user: 'click-test-user' }))); await back(); await sleep(3500); h = await home();
  row(/up to 30 minutes/.test(h), 'Club: still not there after the checks, "it can take up to 30 minutes"', h.slice(0, 110));
  await p.tap('#t-home .fc-wait .fc-btn'); await sleep(400);
  const t = await p.evaluate(() => document.getElementById('toast').textContent);
  row(/30 minutes|in the club/.test(t), 'Club: Check again', `says "${t}"`);

  // (outside check round 1) the waiting card never sticks: another player signing in on the phone, or a trip
  // older than 30 minutes, brings the Join card back
  await p.evaluate(async () => { sbUser = { id: 'click-test-user-2', email: 'click-test-2@example.com' }; accessOk = true; await LGClub.onReturn(); await new Promise(r => setTimeout(r, 300)); renderHome(); });
  h = await home();
  row(h.includes('Join the Lean Guitarist Club') && !/on its way/.test(h), 'Club: another player signs in on the phone: no waiting card, Join shows', h.slice(0, 70));
  clubRow = null; await signIn();
  await p.evaluate(() => localStorage.setItem('lg_club_checkout', JSON.stringify({ at: Date.now() - 31 * 60000, user: 'click-test-user' })));
  await back(); await sleep(600); h = await home();
  const tripGone = await p.evaluate(() => localStorage.getItem('lg_club_checkout'));
  row(h.includes('Join the Lean Guitarist Club') && !/on its way/.test(h) && !tripGone, 'Club: a trip to the club page over 30 minutes ago: Join shows, trip cleared', h.slice(0, 70));
  // (outside check round 3) the club sheet open while access arrives turns into "You're in the club"
  clubRow = null; await signIn(); await p.evaluate(() => openClub()); await sleep(200);
  const sh0 = await p.evaluate(() => !!document.getElementById('fcJoin'));
  clubRow = { club_until: iso(7 * 864e5), club_status: 'trial' }; await p.evaluate(() => LGClub.refresh()); await sleep(300);
  const sh1 = await p.evaluate(() => ({ join: !!document.getElementById('fcJoin'), text: document.getElementById('siBody').innerText.replace(/\s+/g, ' ') }));
  await p.evaluate(() => closeSignin());
  row(sh0 && !sh1.join && /You're in the club/.test(sh1.text), 'Club: the club sheet open when access arrives redraws to "You\'re in the club"', sh1.text.slice(0, 80));
  // (outside check round 2) the waiting card ends 30 minutes after the trip even while the app stays open
  clubRow = null; await signIn();
  await p.evaluate(() => localStorage.setItem('lg_club_checkout', JSON.stringify({ at: Date.now() - 30 * 60000 + 2000, user: 'click-test-user' })));
  await back(); await sleep(500); const hw = await home(); await sleep(2500); h = await home();
  row(/on its way/.test(hw) && h.includes('Join the Lean Guitarist Club') && !/on its way/.test(h), 'Club: the waiting card ends when its 30 minutes are up, app still open', `${hw.slice(20, 50)} -> ${h.slice(20, 50)}`);
  // (round 2) a slow read for player A that lands after player B signed in does not give B A's waiting card
  clubRow = null; await signIn();
  await p.evaluate(() => localStorage.setItem('lg_club_checkout', JSON.stringify({ at: Date.now(), user: 'click-test-user' })));
  clubDelay = 1500;
  await p.evaluate(() => { lastPull = Date.now(); plLastPull = Date.now(); LGClub.onReturn(); sbUser = { id: 'click-test-user-2', email: 'click-test-2@example.com' }; accessOk = true; });
  await sleep(2500); clubDelay = 0; await p.evaluate(() => renderHome()); h = await home();
  row(h.includes('Join the Lean Guitarist Club') && !/on its way/.test(h) && !(await p.evaluate(() => LGClub.waiting())), "Club: A's slow read lands after B signed in: B sees Join, not A's waiting card", h.slice(20, 60));
  clubRow = { club_until: iso(40 * 864e5), club_status: 'active' }; await signIn(); h = await home();
  row(h.includes("You're in the Lean Guitarist Club"), 'Club: membership 40 days ahead (past the browser timer limit) shows open', h.slice(0, 80));
  await p.evaluate(() => { sbUser = null; accessOk = false; renderHome(); }); h = await home();
  row(h.includes('Already a member? Sign in') && !(await p.evaluate(() => LGClub.isMember())), 'Club: signed out again, the card asks to sign in or join', h.slice(0, 60));
  await p.unroute(/\/rest\/v1\/access\?.*club_until/);
} catch (e) { row(false, 'Club checks', String(e.message || e).split('\n')[0]); }

// ---------- 5. the lesson library (FL) ----------
if (process.env.CT_PROGRESS) console.error('[section 5: library]', Math.round((Date.now() - t0) / 1000), 's');
// The walk above reaches the Lessons tab as the pretend buyer (not in the club) with 3 walk lessons. Here
// the test plays a signed-in player in the page, answers the reads of the lessons, the player's progress and their access
// row itself (3 test lessons), and the player address request, so no account is needed and nothing is
// written. Bunny's player and player.js are stood in for, so the watched record is fed by hand.
try {
  const p = page;
  await fresh(p);
  const L = [
    { id: 9001, shelf: 'course', position: 1, level: 1, skill: 'picking', title: 'Click test lesson one', exercises: '1', seconds: 100, summary: 'A test lesson.', chords: 'Em', app_tools: ['metronome'], free: true },
    { id: 9002, shelf: 'course', position: 2, level: 1, skill: 'chord shapes', title: 'Click test lesson two', exercises: '2 to 3', seconds: 60, summary: 'A test lesson.', chords: null, app_tools: [], free: false },
    { id: 9003, shelf: 'course', position: 11, level: 2, skill: 'rhythm', title: 'Click test lesson three', exercises: '4', seconds: 60, summary: null, chords: null, app_tools: [], free: false },
  ];
  let member = false, srvProg = [], writes = [];
  const iso = ms => new Date(Date.now() + ms).toISOString();
  await p.route(/\/rest\/v1\/lessons\?/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(L) }));
  // the practice log the played player sends to and reads back (minutes watched go there)
  let plRows = [];
  await p.route(/\/rest\/v1\/practice_log/, r => { if (r.request().method() !== 'GET') { held++; try { plRows.push(...[].concat(JSON.parse(r.request().postData() || '[]'))); } catch (_) {} return r.fulfill({ status: 201, contentType: 'application/json', body: '[]' }); } return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(plRows.map(x => ({ id: x.id, day: x.day, kind: x.kind, seconds: x.seconds, routine_day: x.routine_day }))) }); });
  await p.route(/\/rest\/v1\/lesson_progress/, async r => {
    const m = r.request().method(), one = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || '');
    if (m === 'GET') { const id = Number((r.request().url().match(/lesson_id=eq\.(\d+)/) || [])[1]); const rows = id ? srvProg.filter(x => x.lesson_id === id) : srvProg; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? (rows[0] || null) : rows) }); }
    let body = {}; try { body = JSON.parse(r.request().postData() || '{}'); } catch (_) {}
    writes.push({ m, body }); held++;
    return r.fulfill({ status: m === 'POST' ? 201 : 200, contentType: 'application/json', body: JSON.stringify([{ lesson_id: body.lesson_id || 0 }]) });
  });
  // saves go through public.lesson_progress_save(): answered here the way the database merges them
  await p.route(/\/rest\/v1\/rpc\/lesson_progress_save/, r => {
    held++; let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (_) {}
    writes.push({ m: 'RPC', body: { lesson_id: b.p_lesson, mark: b.p_mark, seen: b.p_seen, rev: b.p_rev } });
    let row = srvProg.find(x => x.lesson_id === b.p_lesson); if (!row) { row = { lesson_id: b.p_lesson, position_s: 0, seen: '', watched_s: 0, done_at: null, rev: 0 }; srvProg.push(row); }
    const or = (a, c) => { let o = ''; for (let i = 0; i < Math.max(a.length, c.length); i++) o += (parseInt(a[i] || '0', 16) | parseInt(c[i] || '0', 16)).toString(16); return o; };
    // a save built before an undo made elsewhere (an older revision) adds no seconds and no automatic tick
    const stale = (b.p_rev || 0) < (row.rev || 0), mark = stale && b.p_mark === 'auto' ? null : b.p_mark;
    row.position_s = b.p_position || 0; row.seen = mark === 'undo' ? '' : or(row.seen || '', stale ? '' : (b.p_seen || ''));
    if (mark === 'undo') { row.done_at = null; row.rev = (row.rev || 0) + 1; } else if (mark === 'done' || mark === 'auto') row.done_at = row.done_at || new Date().toISOString();
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(Object.assign({}, row, { rev: row.rev || 0, stale })) });
  });
  let fd = {}; // FD: { founder, library_granted } on the access row
  await p.route(/\/rest\/v1\/access\?.*club_until/, r => { if (fd === 'nocolumn' && /founder|library_granted/.test(r.request().url())) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: '42703', message: 'column access.founder does not exist' }) }); const row = Object.assign(member ? { club_until: iso(7 * 864e5), club_status: 'trial' } : { club_until: null, club_status: null }, fd === 'nocolumn' ? {} : fd); const one = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || ''); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? row : [row]) }); });
  await p.route(/\/rest\/v1\/rpc\/lesson_play/, r => { held++; let id = 0; try { id = JSON.parse(r.request().postData() || '{}').p_lesson; } catch (_) {} const l = L.find(x => x.id === id); const ok = !!l && (member || fd.library_granted === true || l.free); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ok ? { ok: true, signed: true, expires: Math.floor(Date.now() / 1000) + 21600, url: 'https://iframe.mediadelivery.net/embed/825533/click-test-video?token=x&expires=1' } : { ok: false, reason: 'club' }) }); });
  await p.route(/iframe\.mediadelivery\.net\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>test player</title>' }));
  await p.route(/assets\.mediadelivery\.net\/playerjs\//, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.playerjs={Player:function(){var h={};return {on:function(e,f){h[e]=f;if(e==="ready")setTimeout(f,0);},off:function(){},setCurrentTime:function(t){window.__flSeek=t;}};}};' }));
  const signIn = () => p.evaluate(async () => { sbUser = { id: 'click-test-user', email: 'click-test@example.com' }; accessOk = true; await LGClub.refresh(); await LGLessons.load(true); await LGLessons.loadProg(true); renderHome(); });
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
  const tab = () => p.evaluate(() => (document.querySelector('.tab.active') || {}).id);

  // signed out: the gate, not the library; then signed in as a buyer outside the club, the library
  const so = await p.evaluate(async () => { sbUser = null; accessOk = false; optedOut = true; requireSignin(); switchTab('lessons'); await new Promise(r => setTimeout(r, 300));
    const g = document.getElementById('loginGate'); return { gate: !!g && g.style.display === 'flex', shown: getComputedStyle(document.getElementById('t-lessons')).visibility !== 'hidden' && !document.getElementById('t-lessons').closest('[inert]') }; });
  row(so.gate && !so.shown, 'Lessons: signed out, the sign-in gate shows and the library stays behind it', `gate ${so.gate}, library reachable ${so.shown}`);
  member = false; await signIn(); await p.evaluate(() => { optedOut = false; closeSignin(); switchTab('lessons'); }); await sleep(300);
  const si = await p.evaluate(() => ({ gate: document.getElementById('loginGate').style.display === 'flex', tab: (document.querySelector('.tab.active') || {}).id }));
  row(!si.gate && si.tab === 't-lessons', 'Lessons: after signing in as a buyer outside the club, the gate closes on the library', `gate ${si.gate}, ${si.tab}`);
  let t = await txt('#t-lessons');
  row(/3 lessons/.test(t) && /Level 1/.test(t) && /Level 2/.test(t) && /Join the Lean Guitarist Club/.test(t) && /Lesson 1 is free to try/.test(t), 'Lessons: buyer outside the club, titles by level with the club card and "Lesson 1 is free to try"', t.slice(0, 120));
  await p.evaluate(() => flOpen(9002)); await sleep(500);
  t = await txt('#t-lesson');
  row((await tab()) === 't-lesson' && !(await p.$('#flFrame')) && /Join the Lean Guitarist Club to watch this lesson/.test(t), 'Lessons: buyer outside the club, a club lesson shows its title and the club card, no player', t.slice(0, 100));
  const nb = await p.evaluate(() => document.querySelector('#nav-lessons').classList.contains('on'));
  row(nb, 'Lessons: the bottom bar lights Lessons on the lesson screen', String(nb));
  const lb = await linkLook(p, '#t-lesson .fl-back');
  row(lb === 'link', 'Lessons: All lessons shows as a link, not a grey button', lb);
  await p.tap('#t-lesson .fl-back'); await sleep(200);
  row((await tab()) === 't-lessons', 'Lessons: All lessons goes back to the library', await tab());

  // filters
  await p.evaluate(() => flLevel(2)); t = await txt('#flList');
  row(/lesson three/.test(t) && !/lesson one/.test(t), 'Lessons: level filter', t.slice(0, 60));
  await p.evaluate(() => { flLevel(0); flSkill('chord shapes'); }); t = await txt('#flList');
  row(/lesson two/.test(t) && !/lesson one/.test(t), 'Lessons: skill filter', t.slice(0, 60));
  await p.evaluate(() => flShelf('replay')); t = await txt('#flList');
  row(/class replays land here/.test(t), 'Lessons: Class replays shelf (empty for now)', t.slice(0, 70));
  await p.evaluate(() => flShelf('training')); t = await txt('#flList');
  row(/New training made from the library/.test(t), 'Lessons: New training shelf (empty for now)', t.slice(0, 70));
  await p.evaluate(() => flShelf('course'));

  // signed in, not in the club: lesson 1 free, the rest locked
  member = false; await signIn();
  await p.evaluate(() => flOpen(9002)); await sleep(500);
  t = await txt('#t-lesson');
  row(!(await p.$('#flFrame')) && /Join the Lean Guitarist Club to watch this lesson/.test(t), 'Lessons: buyer not in the club, a club lesson is locked with the club card', t.slice(0, 110));
  await p.evaluate(() => flOpen(9001)); await sleep(800);
  row(!!(await p.$('#flFrame')), 'Lessons: buyer not in the club, lesson 1 (free taster) plays', String(!!(await p.$('#flFrame'))));
  t = await txt('#t-home .fl-today'); await p.evaluate(() => switchTab('home')); await sleep(200); t = await txt('#t-home .fl-today');
  row(/Today's lesson/i.test(t) && /lesson one/.test(t), "Home: Today's lesson card", t.slice(0, 90));

  // a member: plays to 90% and it ticks, the minutes go into the practice log
  member = true; await signIn(); writes = [];
  await p.evaluate(() => flOpen(9001)); await sleep(800);
  // paused: the player's reports are not counted as watching
  await p.evaluate(async () => { const c = LGLessons._cur(); c.playing = false; for (let s = 0; s <= 30; s++) LGLessons._onTime(s, 100); });
  const paused = await p.evaluate(() => LGLessons.share(9001, 100));
  row(paused === 0, 'Lessons: reports while paused are not counted as watched', Math.round(paused * 100) + '% after 30 paused reports');
  // playing, with a 2-second seek forward in the middle: the skipped seconds are not credited
  await p.evaluate(async () => { const c = LGLessons._cur(); c.playing = true; c.last = null; for (let s = 0; s <= 20; s++) LGLessons._onTime(s, 100); c.last = null; for (let s = 22; s <= 30; s++) LGLessons._onTime(s, 100); });
  const sk = await p.evaluate(() => LGLessons.share(9001, 100));
  row(sk >= 0.28 && sk <= 0.30, 'Lessons: a seek forward is not credited (0-20 s and 22-30 s watched)', Math.round(sk * 100) + '% watched');
  await p.evaluate(async () => { const c = LGLessons._cur(); c.playing = true; c.last = null; for (let s = 0; s <= 91; s++) LGLessons._onTime(s, 100); }); await sleep(300);
  await p.evaluate(() => flOpen(9002)); await sleep(800);
  const fr = await p.$('#flFrame');
  await p.evaluate(async () => { const c = LGLessons._cur(); c.playing = true; for (let s = 0; s <= 54; s++) LGLessons._onTime(s, 60); });
  await sleep(600);
  const st = await p.evaluate(() => ({ done: LGLessons.isDone(9002), share: LGLessons.share(9002, 60), btn: (document.getElementById('flDone') || {}).innerText || '', meter: (document.getElementById('flMeter') || {}).innerText || '' }));
  row(!!fr && st.done && st.share >= 0.9 && /Done/.test(st.btn), 'Lessons: a member watches 90% and the lesson ticks', `share ${Math.round(st.share * 100)}%, button "${st.btn.trim()}"`);
  const wrote = writes.find(w => w.body && w.body.lesson_id === 9002 && w.body.mark === 'auto');
  const kept = srvProg.find(x => x.lesson_id === 9002);
  row(!!wrote && kept && kept.done_at, 'Lessons: the tick is saved to the account', wrote ? `lesson_progress_save mark "auto", account done ${String(kept && kept.done_at).slice(0, 16)}` : 'no save');
  await p.evaluate(() => switchTab('home')); await sleep(300);
  await sleep(1500);
  const pl = plRows.filter(e => e.kind === 'lesson').reduce((a, e) => a + (e.seconds || 0), 0);
  row(pl >= 140, 'Lessons: minutes watched go into the practice log (kind lesson)', pl + ' seconds sent as kind lesson');
  t = await txt('#t-home .fl-today');
  row(/lesson three/.test(t), "Home: Today's lesson moves on to the next lesson not done (lessons one and two done)", t.slice(0, 80));
  // un-tick by hand, tick by hand
  await p.evaluate(() => flOpen(9002)); await sleep(500); await p.tap('#flDone'); await sleep(200);
  const un = await p.evaluate(() => LGLessons.isDone(9002)); await p.tap('#flDone'); await sleep(200);
  const re = await p.evaluate(() => LGLessons.isDone(9002));
  row(!un && re, 'Lessons: Mark as done and undo by hand', `after undo ${un}, after mark ${re}`);
  // a second device: the account says lesson 3 is done, and its resume point
  srvProg = srvProg.filter(x => x.lesson_id !== 9003).concat([{ lesson_id: 9003, position_s: 30, seen: '', watched_s: 0, done_at: iso(-60000), updated_at: iso(-60000) }]);
  await p.evaluate(async () => { await LGLessons.loadProg(true); switchTab('lessons'); }); await sleep(300);
  const d3 = await p.evaluate(() => LGLessons.isDone(9003)); t = await txt('#t-lessons .fl-sum');
  row(d3 && /done/.test(t), 'Lessons: a tick made on another device shows here', t.slice(0, 60));
  srvProg = srvProg.filter(x => x.lesson_id !== 9003).concat([{ lesson_id: 9003, position_s: 30, seen: '', watched_s: 0, done_at: null, updated_at: iso(0) }]);
  await p.evaluate(async () => { await LGLessons.loadProg(true); window.__flSeek = null; flOpen(9003); }); await sleep(900);
  const seek = await p.evaluate(() => window.__flSeek);
  row(seek === 30, 'Lessons: a lesson resumes where the player got to', 'player moved to ' + seek + ' s');
  // undone on another device while this one still holds the whole lesson: it does not tick again
  await p.evaluate(() => switchTab('lessons'));
  const r2 = srvProg.find(x => x.lesson_id === 9002); r2.done_at = null; r2.seen = ''; r2.rev = (r2.rev || 0) + 1;
  await p.evaluate(async () => { flOpen(9002); await new Promise(r => setTimeout(r, 600)); const c = LGLessons._cur(); c.playing = true; c.last = null; for (let s = 50; s <= 56; s++) LGLessons._onTime(s, 60); await LGLessons.loadProg(true); });
  await sleep(500);
  const ud = await p.evaluate(() => ({ done: LGLessons.isDone(9002), share: LGLessons.share(9002, 60) })); const r2b = srvProg.find(x => x.lesson_id === 9002);
  row(!ud.done && !r2b.done_at && ud.share < 0.9, 'Lessons: an undo made on another device sticks (this device\'s older seconds do not tick it again)', `here done ${ud.done}, ${Math.round(ud.share * 100)}% watched; account done ${!!r2b.done_at}`);
  // an unfinished lesson paused near its end resumes there; a finished one starts again
  srvProg = srvProg.filter(x => x.lesson_id !== 9003).concat([{ lesson_id: 9003, position_s: 55, seen: '', watched_s: 0, done_at: null, rev: 0, updated_at: iso(0) }]);
  await p.evaluate(async () => { await LGLessons.loadProg(true); window.__flSeek = null; flOpen(9003); }); await sleep(900);
  const s55 = await p.evaluate(() => window.__flSeek);
  srvProg = srvProg.filter(x => x.lesson_id !== 9003).concat([{ lesson_id: 9003, position_s: 55, seen: '', watched_s: 0, done_at: iso(-1000), rev: 0, updated_at: iso(0) }]);
  await p.evaluate(async () => { switchTab('lessons'); await LGLessons.loadProg(true); window.__flSeek = null; flOpen(9003); }); await sleep(900);
  const s55d = await p.evaluate(() => window.__flSeek);
  row(s55 === 55 && s55d == null, 'Lessons: an unfinished lesson paused near its end resumes there; a finished one starts from the beginning', `unfinished moved to ${s55} s, finished ${s55d == null ? 'from the start' : 'moved to ' + s55d + ' s'}`);
  // the membership ends while the lesson screen is open: the player goes, the card comes
  member = false; await p.evaluate(() => LGClub.refresh()); await sleep(400);
  row(!(await p.$('#flFrame')) && /Join the Lean Guitarist Club/.test(await txt('#t-lesson')), 'Lessons: membership ends while watching, the lesson locks', (await txt('#t-lesson')).slice(0, 70));
  // FD (9 Dec 2026): founding members. A founder outside the club sees the founders' card (not the club
  // card) on Home, the Lessons tab and the account screen, and only the free lessons; a founder with
  // "library granted" plays every lesson and is still not a club member; a buyer who is neither keeps
  // today's club card.
  await p.evaluate(() => { LGClub.JOIN_URL = LGClub.JOIN_URL || 'https://offers.leanguitarist.com/club/'; });
  member = false; fd = { founder: true, library_granted: false }; await signIn();
  await p.evaluate(() => switchTab('home')); await sleep(200);
  let fh = await txt('#t-home .fc-card');
  row(/Founding member/i.test(fh) && /Your app stays free/.test(fh) && /100\+ songs/.test(fh) && /paid upgrade/.test(fh) && /\$1 for 7 days, then \$19 a month/.test(fh) && /info@leanguitarist\.com/.test(fh) && !/Join the Lean Guitarist Club/.test(fh), "Founders: Home shows the founders' card, not the club card", fh.slice(0, 120));
  await p.evaluate(() => { switchTab('lessons'); flShelf('course'); flLevel(0); flSkill(''); }); await sleep(300);
  t = await txt('#t-lessons');
  row(/lesson one/.test(t) && !/lesson two/.test(t) && !/lesson three/.test(t) && /Founding member/i.test(t) && !/Join the Lean Guitarist Club/.test(t), "Founders: Lessons tab lists only the free lesson, with the founders' card", t.slice(0, 120));
  await p.evaluate(() => flOpen(9001)); await sleep(800);
  row(!!(await p.$('#flFrame')), 'Founders: the free lesson plays', String(!!(await p.$('#flFrame'))));
  await p.evaluate(() => flOpen(9002)); await sleep(500);
  t = await txt('#t-lesson');
  row(!(await p.$('#flFrame')) && /Founding member/i.test(t) && !/Join the Lean Guitarist Club/.test(t), "Founders: a club lesson opened by its address shows the founders' card, no player", t.slice(0, 100));
  await p.evaluate(() => switchTab('home')); await sleep(200);
  t = await txt('#t-home .fl-today');
  row(!/lesson two|lesson three/.test(t), "Founders: Today's lesson never points at a hidden lesson", t.slice(0, 80) || '(no card)');
  await p.evaluate(() => showSignin('account')); await sleep(200);
  let fa = await p.evaluate(() => (document.getElementById('fcAcct') || {}).innerText || '');
  row(/founding member/.test(fa) && /See the upgrade/.test(fa) && !/Manage my membership/.test(fa), 'Founders: account screen says founding member, offers the upgrade', fa.replace(/\s+/g, ' ').slice(0, 110));
  await p.evaluate(() => closeSignin());
  await p.tap('#t-home .fd-card .fc-btn'); await sleep(300);
  const fs = await p.evaluate(() => ({ shown: getComputedStyle(document.getElementById('loginGate')).display !== 'none', join: !!document.getElementById('fcJoin') }));
  row(fs.shown && fs.join, "Founders: See the upgrade opens the club sheet with the $1 checkout", `sheet ${fs.shown ? 'open' : 'closed'}, join ${fs.join}`);
  await p.evaluate(() => closeSignin());
  const fm = await p.evaluate(() => LGClub.isMember());
  row(!fm, 'Founders: a founder is never a club member', String(fm));
  // (outside check, PR 5 round 2) back from the club checkout without paying: the founders' card stays, with a status line
  await p.evaluate(() => { LGClub.cfg.pollMs = 400; LGClub.cfg.pollForMs = 2500; localStorage.setItem('lg_club_checkout', JSON.stringify({ at: Date.now(), user: 'click-test-user' })); lastPull = Date.now(); plLastPull = Date.now(); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await sleep(500); const fw = await txt('#t-home .fd-card');
  row(/Your app stays free/.test(fw) && /See the upgrade/.test(fw) && /up to 30 minutes/.test(fw) && /Check again/.test(fw) && !/on its way/.test(fw), "Founders: back from the club checkout without paying, the founders' card stays, with a status line", fw.slice(0, 120));
  await p.evaluate(() => { LGClub.stopWaiting(); renderHome(); }); await sleep(200);
  // library granted by hand
  fd = { founder: true, library_granted: true }; await signIn();
  await p.evaluate(() => switchTab('home')); await sleep(200);
  fh = await txt('#t-home .fc-card');
  await p.evaluate(() => switchTab('lessons')); await sleep(300); t = await txt('#t-lessons');
  row(/library is open for you/.test(fh) && /Your app stays free/.test(fh) && /Founding member/i.test(fh) && !/paid upgrade/.test(fh) && /lesson two/.test(t) && /lesson three/.test(t) && !/Founding member/i.test(t) && !/Join the Lean Guitarist Club/.test(t), "Founders: library granted, Home keeps the founders' card with the library open; every lesson listed, no lock card", `${fh.slice(0, 60)} | ${t.slice(0, 60)}`);
  await p.evaluate(() => flOpen(9003)); await sleep(800);
  const gm = await p.evaluate(() => LGClub.isMember());
  row(!!(await p.$('#flFrame')) && !gm, 'Founders: library granted plays a club lesson and is still not a club member', `player ${!!(await p.$('#flFrame'))}, member ${gm}`);
  await p.evaluate(() => showSignin('account')); await sleep(300); const ga = await p.evaluate(() => (document.getElementById('fcAcct') || {}).innerText || '');
  row(/founding member/.test(ga) && /library is open for you/.test(ga) && /See the upgrade/.test(ga) && !/Join the Lean Guitarist Club|Manage my membership/.test(ga), 'Founders: library granted, account screen says founding member with the library open, offers the upgrade', ga.replace(/\s+/g, ' ').slice(0, 120));
  await p.evaluate(() => closeSignin());
  // the granted tag removed while the lesson is open: it locks again
  fd = { founder: true, library_granted: false }; await p.evaluate(() => LGClub.refresh()); await sleep(400);
  row(!(await p.$('#flFrame')) && /Founding member/i.test(await txt('#t-lesson')), 'Founders: library taken away while watching, the lesson locks with the founders\' card', (await txt('#t-lesson')).slice(0, 70));
  // neither a founder nor granted: today's club card
  fd = { founder: false, library_granted: false }; await signIn();
  await p.evaluate(() => { switchTab('lessons'); }); await sleep(300); t = await txt('#t-lessons');
  row(/lesson two/.test(t) && /Join the Lean Guitarist Club/.test(t) && !/Founding member/i.test(t), 'Founders: a buyer who is not a founder keeps the club card and sees every lesson title', t.slice(0, 100));
  // the columns not added yet (before docs/sql/006-fd-founders.sql runs): the app still reads the club
  fd = {}; member = true; await signIn(); const pre = await p.evaluate(() => LGClub.isMember());
  row(pre, 'Founders: club members unaffected', String(pre));
  // FD: before docs/sql/006 runs the two columns are missing (42703); the app reads the club columns alone
  fd = 'nocolumn'; member = true; await signIn();
  let nc = await p.evaluate(() => ({ m: LGClub.isMember(), f: LGClub.isFounder(), g: LGClub.isGranted() }));
  row(nc.m && !nc.f && !nc.g, 'Founders: columns missing (42703), a club member is still a member, not a founder', JSON.stringify(nc));
  member = false; await signIn(); await p.evaluate(() => switchTab('home')); await sleep(200);
  nc = await p.evaluate(() => ({ m: LGClub.isMember(), f: LGClub.isFounder(), h: ((document.querySelector('#t-home .fc-card') || {}).innerText || '') }));
  row(!nc.m && !nc.f && /Join the Lean Guitarist Club/.test(nc.h) && !/Founding member/i.test(nc.h), 'Founders: columns missing (42703), a buyer gets today\'s club card', nc.h.replace(/\s+/g, ' ').slice(0, 60));
  fd = {};
  member = false; fd = {};
  await p.evaluate(() => { sbUser = null; accessOk = false; LGClub.refresh(); renderHome(); switchTab('home'); });
  for (const re of [/\/rest\/v1\/rpc\/lesson_progress_save/, /\/rest\/v1\/practice_log/, /\/rest\/v1\/lessons\?/, /\/rest\/v1\/lesson_progress/, /\/rest\/v1\/access\?.*club_until/, /\/rest\/v1\/rpc\/lesson_play/, /iframe\.mediadelivery\.net\//, /assets\.mediadelivery\.net\/playerjs\//]) await p.unroute(re);
} catch (e) { row(false, 'Lesson library checks', String(e.message || e).split('\n')[0]); }

// ---------- 6. the teacher check and the cancel steps (AS) ----------
if (process.env.CT_PROGRESS) console.error('[section 6: teacher check]', Math.round((Date.now() - t0) / 1000), 's');
// Members only, so the walk never reaches them. The test plays a club member in the page and answers the
// lesson, progress and access reads itself, as in section 5. Buy links are switched on by hand in the page
// (one setting each) and checked, not opened.
try {
  const p = page;
  // CT_SHOTS=<folder> saves a picture of each teacher check screen, for review
  const shot = async n => { if (process.env.CT_SHOTS) { try { await p.screenshot({ path: process.env.CT_SHOTS + '/' + n + '.png', fullPage: true }); } catch (_) {} } };
  await fresh(p);
  const L = [
    { id: 9101, shelf: 'course', position: 1, level: 1, skill: 'picking', title: 'AS lesson one', exercises: null, seconds: 60, free: true },
    { id: 9102, shelf: 'course', position: 2, level: 1, skill: 'picking', title: 'AS lesson two', exercises: '6 to 10', seconds: 60, free: false },
    { id: 9103, shelf: 'course', position: 3, level: 1, skill: 'picking', title: 'AS lesson three', exercises: '10a to 12', seconds: 60, free: false },
  ];
  let member = true, status = 'active', srvProg = [];
  const iso = ms => new Date(Date.now() + ms).toISOString();
  await p.route(/\/rest\/v1\/lessons\?/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(L) }));
  await p.route(/\/rest\/v1\/practice_log/, r => { if (r.request().method() !== 'GET') { held++; return r.fulfill({ status: 201, contentType: 'application/json', body: '[]' }); } return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }); });
  await p.route(/\/rest\/v1\/lesson_progress/, r => { const one = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || ''); if (r.request().method() === 'GET') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? null : srvProg) }); held++; return r.fulfill({ status: 200, contentType: 'application/json', body: '[{"lesson_id":0}]' }); });
  await p.route(/\/rest\/v1\/access\?.*club_until/, r => { const row = member ? { club_until: iso(10 * 864e5), club_status: status } : { club_until: null, club_status: null }; const one = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || ''); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? row : [row]) }); });
  // saves go through public.lesson_progress_save(), answered here the way the database merges a mark
  await p.route(/\/rest\/v1\/rpc\/lesson_progress_save/, r => {
    held++; let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (_) {}
    let x = srvProg.find(y => y.lesson_id === b.p_lesson); if (!x) { x = { lesson_id: b.p_lesson, position_s: 0, seen: '', watched_s: 0, done_at: null }; srvProg.push(x); }
    x.position_s = b.p_position || 0; x.seen = b.p_seen || x.seen;
    if (b.p_mark === 'undo') x.done_at = null; else if (b.p_mark === 'done' || b.p_mark === 'auto') x.done_at = x.done_at || new Date().toISOString();
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(x) });
  });
  await p.route(/\/rest\/v1\/rpc\/lesson_play/, r => { held++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, signed: true, expires: Math.floor(Date.now() / 1000) + 21600, url: 'https://iframe.mediadelivery.net/embed/825533/as-test?token=x&expires=1' }) }); });
  await p.route(/iframe\.mediadelivery\.net\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>test player</title>' }));
  await p.route(/assets\.mediadelivery\.net\/playerjs\//, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.playerjs={Player:function(){var h={};return {on:function(e,f){h[e]=f;if(e==="ready")setTimeout(f,0);},off:function(){},setCurrentTime:function(){}};}};' }));
  const signIn = () => p.evaluate(async () => { sbUser = { id: 'as-test-user', email: 'as-test@example.com' }; accessOk = true; localStorage.removeItem('lg_as_skip:as-test-user'); LGAssess._clearSkips(); await LGClub.refresh(); if (typeof LGMore !== 'undefined') await LGMore.load(true); await LGLessons.load(true); await LGLessons.loadProg(true); renderHome(); });
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
  const gate = () => p.evaluate(() => getComputedStyle(document.getElementById('loginGate')).display !== 'none');

  await signIn();
  // as shipped: switched on (3 Dec 2026). The $12 practice pack is either still without a checkout or on its own
  // checkout (PACK_URL); the checks read which and expect that. The preview job runs this file from main against a
  // pull request's preview, so it must pass for both states. The checks below turn the switch off and on themselves,
  // and put it back as shipped at the end.
  const shipped = await p.evaluate(() => ({ live: LGAssess.cfg.live, step: !!LGAssess.cfg.practicePack, pack: LGAssess.cfg.practicePack ? LGAssess.cfg.practicePack.url : null }));
  packStep = shipped.step; packOnSale = shipped.pack === PACK_URL;
  row(shipped.live === true && (!shipped.pack || packOnSale), 'Teacher check: shipped switched on, with the practice pack ' + (!packStep ? 'taken out' : packOnSale ? 'on its $12 checkout' : 'still off'), JSON.stringify(shipped));
  // as shipped, the teacher check is held at "Coming soon" (Cliff, 25 Dec 2026): the lesson card has no price, no button
  // and no link, a done checkpoint lesson shows the same card, and neither offers sheet opens. The checks after these
  // take the hold off in the page (TC_SELL), so the screens it sells from are still tested for the day it opens.
  const heldBad = /\$|zoom|minute|joakim|\bbook\b/i;
  srvProg = [{ lesson_id: 9102, position_s: 0, seen: '', watched_s: 0, done_at: iso(-60000), updated_at: iso(-60000) }];
  await p.evaluate(() => LGLessons.loadProg(true));
  for (const [id, what] of [[9103, 'a lesson page'], [9102, 'a done checkpoint lesson']]) {
    await p.evaluate(n => flOpen(n), id); await sleep(500);
    const h = await p.evaluate(() => { const s = document.querySelector('#asSlot'); return { text: s.innerText.replace(/\s+/g, ' ').trim(), controls: s.querySelectorAll('a,button').length }; });
    row(/^coming soon personalized teacher check/i.test(h.text) && !heldBad.test(h.text) && !/checkpoint/i.test(h.text) && h.controls === 0, `Teacher check: held, ${what} says Coming soon with no price, button or link`, JSON.stringify(h));
    if (id === 9103) await shot('0-coming-soon-lesson');
  }
  for (const f of ['asOpen', 'openSingle']) {
    await p.evaluate(n => { n === 'asOpen' ? asOpen() : LGAssess.openSingle(); }, f); await sleep(150);
    row(!(await gate()), `Teacher check: held, the offers sheet does not open (${f})`, String(await gate()));
  }
  srvProg = []; await p.evaluate(() => LGLessons.loadProg(true));
  await p.evaluate(TC_SELL);
  await p.evaluate(() => { LGAssess.cfg.live = false; });
  const cp = await p.evaluate(() => [9101, 9102, 9103].map(id => LGAssess.checkpointOf(LGLessons.byId(id))));
  row(cp[0] === 0 && cp[1] === 10 && cp[2] === 0, 'Teacher check: the lesson reaching exercise 10 is checkpoint 1, the others are not', cp.join(', '));
  // the real course order and exercise numbers (Baserow lesson cards, table 876, 71 lessons, 2 Dec 2026): each of the
  // 8 checkpoints must fall on exactly one lesson, in order, so none is skipped or shown twice
  const realEx = ["tuning", "1c", "1a", "1b", "1", "2", "3", "4", "5", "6 to 10", "10a", "11 to 15", "16 to 19", "20 to 23", "24 to 26", "27 to 33", "34 to 37", "38 to 39", "40 to 42", "43 to 44", "45 to 48", "49 to 52", "53 to 60", "61 to 66", "67 to 71", "72 to 75", "76 to 78", "79 to 82", "83 to 85", "86 to 112", "113 to 116", "117 to 120", "121 to 123", "124 to 127", "127A", "128 to 131", "132 to 136", "137 to 138", "146 to 149", "150 to 153", "154 to 157", "158 to 161", "162 to 168", "169 to 172", "173 to 175", "176 to 177", "178 to 181", "185 to 188", "189 to 191", "192 to 193", "194 to 197", "198 to 200", "201 to 203", "204 to 205", "206 to 209", "206 to 209", "210 to 213", "214 to 216", "217 to 218", "219", "219.1", "220 to 226", "227 to 233", "234", "235 to 237", "238 to 241", "242 to 244", "245 to 248", "249 to 252", "253 to 256", "257 to 259"];
  const realCp = await p.evaluate(ex => { const list = ex.map((e, k) => ({ shelf: 'course', position: k + 1, exercises: e })); return list.map(l => LGAssess.checkpointOf(l, list)).filter(Boolean); }, realEx);
  row(realCp.join(',') === '10,44,112,153,193,209,234,259', 'Teacher check: on the real course, each of the 8 checkpoints falls on one lesson, in order', realCp.join(', '));

  // a member, lesson not done: the small card, which opens the sheet with the three offers and the guide
  await p.evaluate(() => flOpen(9103)); await sleep(500);
  let t = await txt('#asSlot');
  row(/Teacher check/.test(t) && /45 minutes on Zoom/.test(t), 'Teacher check: a member sees the card on a lesson page', t.slice(0, 90));
  await shot('1-lesson-card');
  await p.tap('#asLesson .as-btn'); await sleep(200);
  let sh = await txt('#siBody');
  row((await gate()) && /One teacher check \$47/.test(sh) && /4 teacher checks \$159/.test(sh) && /Coaching Room \$637/.test(sh) && /Original sound for musicians/.test(sh) && /Charged in US dollars/.test(sh) && !/US\$|A\$/.test(sh), 'Teacher check: See the options opens the three offers and the Zoom guide', sh.slice(0, 120));
  await shot('2-offers-sheet');
  const soon = await p.evaluate(() => [...document.querySelectorAll('#siBody .as-btn')].filter(b => b.disabled && /Opening soon/.test(b.innerText)).length);
  row(soon === 3, 'Teacher check: while the switch is off, the three buttons read Opening soon', soon + ' of 3');
  await p.evaluate(() => closeSignin());
  await p.evaluate(() => { LGAssess.cfg.live = true; asOpen(); }); await sleep(200);
  const links = await p.evaluate(() => [...document.querySelectorAll('#siBody a.as-btn')].map(a => a.href + ' ' + a.target));
  row(links.length === 2 && links.every(x => / _blank$/.test(x)) && /bookings\/teacher-check _/.test(links[0]) && /payment-link/.test(links[1]) && !links.some(x => /6b0e5e3821a48a3872d2addf/.test(x)) && (await p.evaluate(() => [...document.querySelectorAll('#siBody button.as-btn')].some(b => b.disabled && /Opening soon/.test(b.innerText)))), 'Teacher check: switched on, each button goes to its booking page or checkout in a new tab', links.join(' | '));
  const gcrHeld = await p.evaluate(() => [...document.querySelectorAll('#siBody .as-opt')].filter(o => /Coaching Room/.test(o.innerText)).map(o => { const b = o.querySelector('.as-btn'); return b.tagName + ' ' + b.disabled + ' ' + b.innerText.trim(); }).join(' | '));
  row(gcrHeld === 'BUTTON true Opening soon', 'Teacher check: switched on, the Coaching Room reads Opening soon with no checkout (Cliff, 23 Dec 2026)', gcrHeld);
  await p.tap('#siBody button.ghost:has-text("Not now")'); await sleep(200);
  row(!(await gate()), 'Teacher check: Not now closes the sheet', 'closed');
  await p.evaluate(() => { LGAssess.cfg.live = false; });

  // the checkpoint lesson done: the checkpoint card with the three offers, and skip
  srvProg = [{ lesson_id: 9102, position_s: 0, seen: '', watched_s: 0, done_at: iso(-60000), updated_at: iso(-60000) }];
  await p.evaluate(async () => { await LGLessons.loadProg(true); flOpen(9102); }); await sleep(600);
  // the page must still answer: a card the browser writes back differently once redrew itself forever and froze it
  const alive = await Promise.race([p.evaluate(() => 1), sleep(3000).then(() => 0)]);
  row(alive === 1, 'Teacher check: the lesson page stays responsive with the checkpoint card showing', alive ? 'answers' : 'frozen');
  if (!alive) throw new Error('page frozen by the checkpoint card');
  t = await txt('#asSlot');
  row(/Checkpoint 1 of 8/.test(t) && /exercise 10/.test(t) && /\$47/.test(t) && /\$159/.test(t) && /\$637/.test(t) && /Not now, carry on/.test(t), 'Teacher check: a done checkpoint lesson shows the checkpoint card', t.slice(0, 110));
  await shot('3-checkpoint-card');
  const next = await p.$('#t-lesson .fl-nextbtn');
  const inlineSoon = await p.evaluate(() => [...document.querySelectorAll('#asCheck .as-opt .as-btn')].filter(b => b.disabled && /Opening soon/.test(b.innerText)).length + ' of ' + document.querySelectorAll('#asCheck .as-opt').length + ', links ' + document.querySelectorAll('#asCheck a').length);
  row(inlineSoon === '3 of 3, links 0', 'Teacher check: while the switch is off, the checkpoint card\'s three buttons read Opening soon', inlineSoon);
  if (next) { await next.tap(); await sleep(500); }
  const went = await txt('#t-lesson h2');
  row(!!next && /AS lesson three/.test(went), 'Teacher check: Next lesson opens the next lesson with the checkpoint showing (nothing locked)', went || 'no button');
  await p.evaluate(() => flOpen(9102)); await sleep(600);
  await p.tap('#asCheck .as-btn.ghost:has-text("How to get ready")'); await sleep(200);
  sh = await txt('#siBody'); await p.evaluate(() => closeSignin());
  row(/Before your teacher check/.test(sh), 'Teacher check: How to get ready opens the guide', sh.slice(0, 60));
  await p.evaluate(() => { window.__asSet = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('lg_as_skip')) throw new Error('quota'); return window.__asSet.call(this, k, v); }; });
  const sk = await linkLook(p, '#asCheck .as-skip');
  row(sk === 'link', 'Level check: Not now, carry on shows as a link, not a grey button', sk);
  await p.tap('#asCheck .as-skip'); await sleep(200);
  await p.evaluate(() => { Storage.prototype.setItem = window.__asSet; });
  t = await txt('#asSlot');
  row(!/Checkpoint/.test(t) && /Teacher check/.test(t), 'Teacher check: Not now, carry on hides the checkpoint card, even when the phone refuses to store it', t.slice(0, 60));

  // a checkpoint lesson that ticks itself done while open: the card appears without a redraw
  srvProg = [];
  await p.evaluate(async () => { localStorage.removeItem('lg_as_skip:as-test-user'); LGAssess._clearSkips(); await LGLessons.loadProg(true); flOpen(9102); }); await sleep(800);
  const before = /Checkpoint/.test(await txt('#asSlot'));
  await p.evaluate(() => { const c = LGLessons._cur(); c.playing = true; c.last = null; for (let s = 0; s <= 56; s++) LGLessons._onTime(s, 60); }); await sleep(500);
  t = await txt('#asSlot');
  row(!before && /Checkpoint 1 of 8/.test(t), 'Teacher check: the checkpoint card appears when the lesson ticks itself done at 90%', `before ${before}, after "${t.slice(0, 30)}"`);

  // not in the club: nothing shows
  await p.evaluate(() => asOpen()); await sleep(200); const openBefore = await gate();
  member = false; await p.evaluate(() => LGClub.refresh()); await sleep(400);
  const openAfter = await gate();
  row(openBefore && !openAfter, 'Teacher check: the offers sheet closes if club access ends while it is open', `open ${openBefore}, after ${openAfter}`);
  await p.evaluate(() => asOpen()); await sleep(200);
  row(!(await gate()), 'Teacher check: the offers sheet does not open outside the club', String(await gate()));
  row(!/Teacher check|Checkpoint/.test(await txt('#asSlot')), 'Teacher check: not shown to a player outside the club', (await txt('#asSlot')) || 'empty');

  // the cancel steps: pause, then the practice pack (while packStep), cancel on every step
  member = true; status = 'active'; await signIn(); await p.evaluate(() => showSignin('account')); await sleep(200);
  await p.tap('#siBody button:has-text("Manage my membership")'); await sleep(200);
  sh = await txt('#siBody');
  row(/Pause for one month/.test(sh) && /restarts one month after that, at \$19 a month/.test(sh) && /\$19 a month[^]*Charged in US dollars/.test(sh) && /Cancel my club/.test(sh) && /info@leanguitarist\.com/.test(sh), 'Cancel steps: Manage my membership opens the pause first (email while off), with cancel on the screen', sh.slice(0, 130));
  await shot('4-pause-step');
  if (packStep) {
    await p.tap('#siBody button:has-text("No thanks")'); await sleep(200);
    sh = await txt('#siBody');
    row(/Level 1 practice pack \$12/.test(sh) && /cancel my club/i.test(sh) && /Charged in US dollars/.test(sh) && (!packOnSale || (/Buying the pack does not cancel your club/.test(sh) && /after your club ends/.test(sh))), 'Cancel steps: No thanks shows the practice pack' + (packOnSale ? ', saying buying it does not cancel the club' : ''), sh.slice(0, 110));
    await shot('5-practice-pack');
    const packBtn = await p.evaluate(() => { const b = [...document.querySelectorAll('#siBody .as-btn')]; return b.filter(x => x.disabled && /Opening soon/.test(x.innerText)).length + ' disabled, links ' + document.querySelectorAll('#siBody a.as-btn').length; });
    row(packBtn === '1 disabled, links 0', 'Cancel steps: while the switch is off, the practice pack reads Opening soon with no checkout link', packBtn);
    await p.evaluate(() => { LGAssess.cfg.live = true; asManage('pack'); }); await sleep(150);
    const packOn = await p.evaluate((u) => [...document.querySelectorAll('#siBody .as-btn')].filter(x => x.disabled && /Opening soon/.test(x.innerText)).length + ' disabled, links ' + [...document.querySelectorAll('#siBody a.as-btn')].filter(a => a.href === u && a.target === '_blank').length, PACK_URL);
    await p.evaluate(() => { LGAssess.cfg.live = false; asManage('pack'); }); await sleep(150);
    if (packOnSale) row(packOn === '0 disabled, links 1', 'Cancel steps: switched on, Get the practice pack opens its $12 checkout in a new tab', packOn);
    else row(packOn === '1 disabled, links 0', 'Cancel steps: switched on, the practice pack still reads Opening soon with no checkout link', packOn);
    await p.tap('#siBody button:has-text("cancel my club")'); await sleep(200);
  } else {
    sh = await txt('#siBody');
    row(!/practice pack/i.test(sh) && !/No thanks/.test(sh), 'Cancel steps: the pause step offers no practice pack and no No thanks step', sh.slice(0, 130));
    await p.tap('#siBody button:has-text("Cancel my club")'); await sleep(200);
  }
  sh = await txt('#siBody');
  row(/stay open until \d+ \w+ 20\d\d/.test(sh) && /info@leanguitarist\.com/.test(sh), 'Cancel steps: Cancel my membership shows the end date and how to cancel', sh.slice(0, 130));
  // LGC rejoin: the line shows only once the rejoin checkout is set (LGClub.REJOIN_URL), never a price number
  const RJ = 'If you leave, rejoining later costs more than your founding price.';
  const P29C = t => globalThis.__P29(t);
  const rjOn = await p.evaluate(() => !!LGClub.REJOIN_URL);
  row(sh.includes(RJ) === rjOn && !P29C(sh), `Cancel steps: rejoin checkout ${rjOn ? 'set, the cancel step says rejoining costs more' : 'not set, no rejoin line'}, no price number`, sh.includes(RJ) ? RJ : 'no rejoin line');
  await p.evaluate(() => { LGClub.REJOIN_URL = 'https://leanguitarist.com/club-rejoin-3741'; asManage('cancel'); }); await sleep(150);
  const shOn = await txt('#siBody');
  await p.evaluate(u => { LGClub.REJOIN_URL = u; asManage('cancel'); }, rjOn ? 'https://leanguitarist.com/club-rejoin-3741' : null); await sleep(150);
  const onAt = shOn.indexOf(RJ);
  row(onAt >= 0 && !P29C(shOn), 'Cancel steps: with the rejoin checkout set, the line shows on the cancel step, no price number', onAt >= 0 ? RJ : shOn.slice(0, 130));
  // (outside check round 1) the line is above the real confirm button, and on no earlier step
  const order = await p.evaluate(async () => {
    const was = LGAssess.cfg.live; LGClub.REJOIN_URL = 'https://leanguitarist.com/club-rejoin-3741'; LGAssess.cfg.live = true;
    const has = () => (document.getElementById('siBody').innerText || '').includes('rejoining later costs more');
    asManage('pause'); const onPause = has(); let onPack = false; if (LGAssess.cfg.practicePack) { asManage('pack'); onPack = has(); }
    asManage('cancel'); const line = document.querySelector('#siBody .as-rejoin'), btn = document.getElementById('asLeave');
    const before = !!(line && btn && (line.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING));
    LGAssess.cfg.live = was; return { onPause, onPack, before, btn: btn ? btn.innerText.trim() : '' };
  });
  await p.evaluate(u => { LGClub.REJOIN_URL = u; asManage('cancel'); }, rjOn ? 'https://leanguitarist.com/club-rejoin-3741' : null); await sleep(150);
  row(order.before && order.btn === 'Cancel my membership' && !order.onPause && !order.onPack, 'Cancel steps: with the rejoin checkout set, the line sits above the Cancel my membership button and on neither the pause nor the pack step', JSON.stringify(order));
  await shot('6-cancel-step');
  await p.tap('#siBody button:has-text("Keep my membership")'); await sleep(200);
  row(!(await gate()), 'Cancel steps: Keep my membership closes the sheet', 'closed');
  await p.evaluate(() => asManage('pause')); await sleep(150); await p.tap('#siBody button:has-text("Cancel my club")'); await sleep(150);
  row(/Cancel my membership/.test(await txt('#siTitle')), 'Cancel steps: cancel straight from the pause step', await txt('#siTitle'));
  await p.evaluate(() => closeSignin());
  status = 'trial'; await signIn(); await p.evaluate(() => asManage()); await sleep(200);
  sh = await txt('#siBody'); await p.evaluate(() => closeSignin());
  if (packStep) row(!/Pause for one month/.test(sh) && /practice pack/.test(sh), 'Cancel steps: on the 7-day trial there is no pause, the pack comes first', sh.slice(0, 80));
  else row(!/Pause for one month/.test(sh) && !/practice pack/i.test(sh) && /Cancel my membership/.test(sh), 'Cancel steps: on the 7-day trial there is no pause and no pack, the cancel step comes first', sh.slice(0, 80));
  status = 'cancelled'; await signIn(); await p.evaluate(() => showSignin('account')); await sleep(200);
  const hasManage = /Manage my membership/.test(await txt('#siBody'));
  await p.evaluate(() => asManage()); await sleep(200); sh = await txt('#siBody'); await p.evaluate(() => closeSignin());
  row(hasManage && /You've cancelled/.test(sh), 'Cancel steps: already cancelled says so', sh.slice(0, 80));
  // switched on: pause and cancel go to n8n with the sign-in token, never the bare email alone
  let leaveCalls = [];
  await p.route(/webhook\/lea112-club-leave/, r => { held++; leaveCalls.push({ auth: r.request().headers()['authorization'] || '', body: r.request().postData() || '' }); return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' }); });
  status = 'active'; await signIn();
  await p.evaluate(() => { LGAssess.cfg.live = true; sb.auth.getSession = async () => ({ data: { session: { access_token: 'as-test-token' } } }); asManage('pause'); }); await sleep(200);
  await p.tap('#asLeave'); await sleep(500);
  let lm = await txt('#asLeaveMsg');
  row(leaveCalls.length === 1 && /Bearer as-test-token/.test(leaveCalls[0].auth) && /"choice":"pause"/.test(leaveCalls[0].body) && /pauses within 1 working day/.test(lm), 'Cancel steps: switched on, Pause my membership sends the request with the sign-in token', lm.slice(0, 80));
  await p.evaluate(() => asManage('cancel')); await sleep(200); await p.tap('#asLeave'); await sleep(500);
  lm = await txt('#asLeaveMsg');
  row(leaveCalls.length === 2 && /"choice":"cancel"/.test(leaveCalls[1].body) && /cancel your membership within 1 working day/.test(lm), 'Cancel steps: switched on, Cancel my membership sends the cancel', lm.slice(0, 80));
  await p.unroute(/webhook\/lea112-club-leave/);
  // a slow request: moving to another step while it is on its way shows it there, and its answer lands on that screen
  await p.route(/webhook\/lea112-club-leave/, async r => { held++; await sleep(1500); return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"ok":true}' }); });
  await p.evaluate(() => asManage('pause')); await sleep(150); await p.tap('#asLeave'); await sleep(150);
  await p.evaluate(() => asManage('cancel')); await sleep(150);
  const pend = await p.evaluate(() => { const b = document.getElementById('asLeave'); return (b && b.disabled ? 'disabled' : 'ready') + ' | ' + ((document.getElementById('asLeaveMsg') || {}).textContent || ''); });
  await sleep(1800); lm = await txt('#asLeaveMsg');
  const after = await p.evaluate(() => { const b = document.getElementById('asLeave'); return b ? (b.hidden ? 'hidden' : b.disabled ? 'disabled' : 'ready') + ' ' + b.dataset.choice + ' ' + /Cancel my membership/.test(document.getElementById('siTitle').innerText) : 'none'; });
  row(/^disabled \| Sending your pause request/.test(pend) && /pauses within 1 working day/.test(lm) && after === 'ready cancel true', 'Cancel steps: a request on its way shows on every step; its answer lands on the screen in front, whose own button still works', pend + ' then ' + lm.slice(0, 40) + '; cancel button ' + after);
  await p.unroute(/webhook\/lea112-club-leave/);
  await p.route(/webhook\/lea112-club-leave/, r => { held++; return r.fulfill({ status: 401, headers: { 'access-control-allow-origin': '*' }, body: MARK }); });
  await p.evaluate(() => asManage('cancel')); await sleep(200); await p.tap('#asLeave'); await sleep(500);
  lm = await txt('#asLeaveMsg');
  row(/didn't go through/.test(lm) && /info@leanguitarist\.com/.test(lm), 'Cancel steps: a refused request says so and gives the email', lm.slice(0, 80));
  await p.unroute(/webhook\/lea112-club-leave/);
  await p.evaluate(() => { closeSignin(); LGAssess.cfg.live = false; });
  member = false; await signIn(); await p.evaluate(() => showSignin('account')); await sleep(200);
  row(!/Manage my membership/.test(await txt('#siBody')), 'Cancel steps: not offered outside the club', 'no button');
  await p.evaluate(TC_HOLD);
  await p.evaluate(live => { closeSignin(); LGAssess.cfg.live = live; sbUser = null; accessOk = false; LGClub.refresh(); renderHome(); switchTab('home'); }, shipped.live);
  for (const re of [/\/rest\/v1\/rpc\/lesson_progress_save/, /\/rest\/v1\/practice_log/, /\/rest\/v1\/lessons\?/, /\/rest\/v1\/lesson_progress/, /\/rest\/v1\/access\?.*club_until/, /\/rest\/v1\/rpc\/lesson_play/, /iframe\.mediadelivery\.net\//, /assets\.mediadelivery\.net\/playerjs\//]) await p.unroute(re);
} catch (e) { row(false, 'Teacher check checks', String(e.message || e).split('\n')[0]); }

// ---------- 7. Practise this and the printables (FP) ----------
// A signed-in player in the page, with 8 test lessons covering each practice tool. The reads of the lessons and the
// access row are answered here, and so is storage's signed-link request: a member gets a link, anyone else the refusal
// storage gives when its policy says no. The new tab a printable opens in is stood in for, so nothing leaves the page.
try {
  const p = page;
  await fresh(p);
  const base = { shelf: 'course', level: 1, skill: 'picking', seconds: 60, summary: null, chords: null, app_tools: [], free: false, book_pages: null, printable_path: null, practice_setting: null, practice_bpm: null };
  const L = [
    { ...base, id: 9201, position: 1, title: 'FP metronome lesson', exercises: '1', practice_tool: 'metronome', practice_bpm: 55, book_pages: 'S1 p7', printable_path: 'g4-s1/p7.pdf', free: true },
    { ...base, id: 9202, position: 2, title: 'FP chord lesson', exercises: '6 to 10', practice_tool: 'chords', practice_setting: 'C, Am' },
    { ...base, id: 9203, position: 3, title: 'FP drill lesson', exercises: '24 to 26', practice_tool: 'drill', practice_setting: 'G, C, D' },
    { ...base, id: 9204, position: 4, title: 'FP strum lesson', exercises: '53 to 60', practice_tool: 'strums', practice_setting: 'Basic' },
    { ...base, id: 9205, position: 5, title: 'FP tuner lesson', exercises: 'tuning', practice_tool: 'tuner' },
    { ...base, id: 9206, position: 6, title: 'FP lesson with no tool', exercises: '1b' },
    { ...base, id: 9207, position: 7, title: 'FP reading lesson', exercises: '45 to 48', practice_tool: 'printable', book_pages: 'S1 p17', printable_path: 'g4-s1/p17.pdf' },
    { ...base, id: 9208, position: 8, title: 'FP power chord lesson', exercises: '206 to 209', practice_tool: 'chords', practice_setting: 'E5, A5' },
  ];
  let member = false, signs = [];
  const iso = ms => new Date(Date.now() + ms).toISOString();
  await p.route(/\/rest\/v1\/lessons\?/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(L) }));
  await p.route(/\/rest\/v1\/lesson_progress/, r => r.fulfill({ status: 200, contentType: 'application/json', body: /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || '') ? 'null' : '[]' }));
  await p.route(/\/rest\/v1\/rpc\/lesson_play/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: false, reason: 'missing' }) }));
  await p.route(/\/rest\/v1\/access\?.*club_until/, r => { const row = member ? { club_until: iso(7 * 864e5), club_status: 'trial' } : { club_until: null, club_status: null }; const one = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || ''); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(one ? row : [row]) }); });
  await p.route(/\/storage\/v1\/object\/sign\/printables\//, r => {
    const path = decodeURIComponent(r.request().url().split('/object/sign/printables/')[1] || '').split('?')[0];
    signs.push({ path, member });
    const free = L.some(l => l.free && l.printable_path === path);
    return (member || free) ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ signedURL: '/object/sign/printables/' + path + '?token=click-test' }) })
      : r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }) });
  });
  const signIn = () => p.evaluate(async () => { sbUser = { id: 'click-test-user', email: 'click-test@example.com' }; accessOk = true; await LGClub.refresh(); await LGLessons.load(true); await LGLessons.loadProg(true); });
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
  const tab = () => p.evaluate(() => (document.querySelector('.tab.active') || {}).id);
  // the new tab a printable opens in: a stand-in that keeps the address it is sent to
  await p.evaluate(() => { window.__fpTabs = []; window.open = () => { const w = { closed: false, document: { write() {}, close() {} }, location: {}, close() { w.closed = true; } }; window.__fpTabs.push(w); return w; }; });
  const lastTab = () => p.evaluate(() => { const w = window.__fpTabs[window.__fpTabs.length - 1]; return w ? (w.location.href || '') : ''; });
  const go = async id => { await p.evaluate(i => flOpen(i), id); await sleep(500); };

  member = true; await signIn();
  await go(9201);
  let t = await txt('#t-lesson .fp-box');
  row(/Practise this/.test(t) && /Metronome at 55 bpm/.test(t) && /Book pages \(S1 p7\)/.test(t), 'Practise this: a lesson shows its button, what it opens and its book pages', t.slice(0, 90));
  await p.evaluate(() => { openMetronome(120); closeMetronome(); }); // start from another tempo, so an unchanged one cannot pass
  await p.tap('#fpGo'); await sleep(250);
  let m = await p.evaluate(() => ({ shown: document.getElementById('metroModal').classList.contains('show'), bpm: LGMetronome.state.bpm }));
  row(m.shown && m.bpm === 55, 'Practise this: the metronome opens at the lesson\'s tempo', `shown ${m.shown}, ${m.bpm} bpm`);
  await p.evaluate(() => closeMetronome());
  await go(9202); await p.tap('#fpGo'); await sleep(250);
  const ch = await p.evaluate(() => { const e = document.getElementById('chordDetail'); return e && e.classList.contains('show') ? e.dataset.chord : ''; });
  row(ch === 'C', 'Practise this: a chord lesson opens the chord library at its chord', 'showing ' + (ch || 'nothing'));
  await p.evaluate(() => closeChordDetail());
  await go(9203); await p.tap('#fpGo'); await sleep(300);
  const dp = await p.evaluate(() => ({ tab: (document.querySelector('.tab.active') || {}).id, pair: typeof dr !== 'undefined' ? dr.pair : '' }));
  row(dp.tab === 't-drill' && dp.pair === 'G-C', 'Practise this: a chord-change lesson opens the chord drill on its pair', `${dp.tab}, pair ${dp.pair}`);
  // F9: a coach note under a drill result; the AI question shows, "Not now" takes it away and nothing is sent to the n8n job
  await p.evaluate(() => { dr.phase = 'done'; dr.result = { n: 12, verdict: 'first', byEar: false }; renderDrill(); LGCoach.onMeasurement({ id: '00000000-0000-4000-8000-0000000000f9', d: '2026-01-01', k: 'drill', l: 'G-C', n: { changes: 12 }, t: null, at: '2026-01-01T08:00:00.000Z' }); }); await sleep(200);
  const f9 = () => p.evaluate(() => ({ note: (document.querySelector('#drResult .f9-text') || {}).textContent || '', ask: !!document.querySelector('#drResult .f9-ask'), answer: Object.values(JSON.parse(localStorage.getItem('lg_f9_ai') || '{}')).join() }));
  const f9a = await f9();
  const f9on = await p.evaluate(() => !!LGCoach.cfg.url); // no address: AI notes are off for everyone, and the question must not show
  row(/^12 changes between G and C/.test(f9a.note) && f9a.ask === f9on && !f9a.answer, 'Coach note: shows under the drill result, with the AI notes question' + (f9on ? '' : ' off (no address)'), JSON.stringify(f9a));
  if (f9on) await p.locator('#drResult .f9-ask button', { hasText: 'Not now' }).tap(); await sleep(150);
  const f9b = await f9();
  row(!!f9b.note && !f9b.ask && f9b.answer === (f9on ? 'no' : ''), 'Coach note: Not now takes the question away and keeps the note', JSON.stringify(f9b));
  await p.evaluate(() => { dr.phase = 'ready'; dr.result = null; renderDrill(); });
  await go(9204); await p.tap('#fpGo'); await sleep(400);
  const sp = await p.evaluate(() => { const e = document.getElementById('pat-Basic'); if (!e) return { tab: (document.querySelector('.tab.active') || {}).id, lit: false, seen: false }; const r = e.getBoundingClientRect(); return { tab: (document.querySelector('.tab.active') || {}).id, lit: /2px/.test(e.style.boxShadow || ''), seen: r.bottom > 0 && r.top < innerHeight }; });
  row(sp.tab === 't-strum' && sp.lit && sp.seen, 'Practise this: a rhythm lesson opens its strum pattern (The Basic, lit and in view)', JSON.stringify(sp));
  await go(9205); await p.tap('#fpGo'); await sleep(300);
  const tn = await p.evaluate(() => document.documentElement.classList.contains('tnlock'));
  row(tn, 'Practise this: the tuning lesson opens the tuner', String(tn));
  await p.evaluate(() => LGTuner.close()); await sleep(150);
  await go(9206);
  row(!(await p.$('#fpGo')), 'Practise this: a lesson with no practice tool shows no button', (await txt('#t-lesson')).slice(0, 60));
  await go(9208); t = await txt('#t-lesson .fp-box');
  await p.evaluate(() => { openMetronome(150); closeMetronome(); });
  await p.tap('#fpGo'); await sleep(250);
  m = await p.evaluate(() => ({ shown: document.getElementById('metroModal').classList.contains('show'), bpm: LGMetronome.state.bpm }));
  await p.evaluate(() => closeMetronome());
  row(/Metronome at 60 bpm/.test(t) && m.shown && m.bpm === 60, 'Practise this: power chords the library cannot draw open the metronome at 60 (from 150)', `${t.slice(0, 40)}; opened at ${m.bpm} bpm`);
  await go(9207); t = await txt('#t-lesson .fp-box');
  row(/Your practice sheet/.test(t) && !(await p.$('#fpPages')), 'Printables: a reading lesson\'s button opens its sheet', t.slice(0, 70));
  await p.tap('#fpGo'); await sleep(500);
  let href = await lastTab();
  row(/\/storage\/v1\/object\/sign\/printables\/g4-s1\/p17\.pdf\?token=/.test(href) && (await tab()) === 't-lesson', 'Printables: a member opens the lesson\'s pages through a signed link in the new tab (the lesson stays open)', href.replace(/^https?:\/\/[^/]+/, '').slice(0, 80));
  await p.evaluate(() => switchTab('lessons')); await sleep(300);
  t = await txt('#t-lessons .fp-stages');
  row(/Stage practice sheets/.test(t) && (await p.$$('#t-lessons .fp-stage')).length === 8, 'Printables: a member sees the 8 stage practice sheets', (await p.$$('#t-lessons .fp-stage')).length + ' stages');
  await p.evaluate(() => { document.querySelector('#t-lessons .fp-stages').open = true; }); await p.tap('#t-lessons .fp-stage'); await sleep(500);
  href = await lastTab();
  row(/\/object\/sign\/printables\/stages\/stage-1\.pdf\?token=/.test(href), 'Printables: a member opens a stage sheet through a signed link', href.replace(/^https?:\/\/[^/]+/, '').slice(0, 80));

  member = false; await signIn(); signs = [];
  await p.evaluate(() => switchTab('lessons')); await sleep(300);
  row(!(await p.$('#t-lessons .fp-stages')), 'Printables: a buyer outside the club sees no stage sheets', 'none shown');
  await go(9207); t = await txt('#t-lesson .fp-box');
  row(/opens in the Lean Guitarist Club/.test(t) && !(await p.$('#fpGo')), 'Printables: a buyer outside the club is told the sheet is a club printable, with no button to tap', t.slice(0, 90));
  // and if the sheet were asked for anyway (an old screen, a crafted call), storage refuses it
  await p.evaluate(() => fpOpenSheet(9207)); await sleep(600);
  const after = await p.evaluate(() => ({ n: window.__fpTabs.length, last: window.__fpTabs[window.__fpTabs.length - 1] }));
  row(signs.length === 1 && !signs[0].member && after.last && after.last.closed && !after.last.location.href, 'Printables: a buyer outside the club cannot open a club sheet (storage refuses the link)', `${signs.length} link asked for, refused; tab closed ${after.last && after.last.closed}`);
  await go(9201); await p.tap('#fpPages'); await sleep(500);
  href = await lastTab();
  row(/\/object\/sign\/printables\/g4-s1\/p7\.pdf\?token=/.test(href), 'Printables: a buyer outside the club opens the free taster lesson\'s pages', href.replace(/^https?:\/\/[^/]+/, '').slice(0, 80));
  await p.evaluate(() => { sbUser = null; accessOk = false; LGClub.refresh(); renderHome(); switchTab('home'); });
  for (const re of [/\/rest\/v1\/lessons\?/, /\/rest\/v1\/lesson_progress/, /\/rest\/v1\/rpc\/lesson_play/, /\/rest\/v1\/access\?.*club_until/, /\/storage\/v1\/object\/sign\/printables\//]) await p.unroute(re);
} catch (e) { row(false, 'Practise this and printables checks', String(e.message || e).split('\n')[0]); }

// ---------- 8. exercise ticks (FE) ----------
// A signed-in player in the page, with the lessons, the club row, the lesson player and the player's
// exercise ticks (public.exercise_progress) answered here, the way the database answers them: a member
// or the free taster may write a tick in the lesson's range, anyone else is refused (42501). Nothing is written.
const feRange = s => { const m = String(s || '').match(/^\s*(\d+)\s+to\s+(\d+)\s*$/); if (m) { const o = []; for (let i = +m[1]; i <= +m[2]; i++) o.push(String(i)); return o; } return String(s || '').trim() ? [String(s).trim()] : []; };
try {
  const p = page;
  await fresh(p);
  const L = [
    { id: 9201, shelf: 'course', position: 1, level: 1, skill: 'picking', title: 'Tick test lesson one', exercises: '1', seconds: 100, summary: null, chords: null, app_tools: [], free: true },
    { id: 9202, shelf: 'course', position: 2, level: 1, skill: 'rhythm', title: 'Tick test lesson two', exercises: '11 to 13', seconds: 60, summary: null, chords: null, app_tools: [], free: false },
    { id: 9203, shelf: 'course', position: 3, level: 1, skill: 'rhythm', title: 'Tick test lesson three', exercises: null, seconds: 60, summary: null, chords: null, app_tools: [], free: false },
  ];
  let member = true, ex = [], exWrites = [];
  const iso = ms => new Date(Date.now() + ms).toISOString();
  const J = (r, s, b) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
  await p.route(/\/rest\/v1\/lessons\?/, r => J(r, 200, L));
  await p.route(/\/rest\/v1\/lesson_progress/, r => { const one = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || ''); return J(r, 200, one ? null : []); });
  await p.route(/\/rest\/v1\/rpc\/lesson_progress_save/, r => { held++; let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (_) {} return J(r, 200, { lesson_id: b.p_lesson, position_s: 0, seen: '', watched_s: 0, done_at: null, rev: 0, stale: false }); });
  await p.route(/\/rest\/v1\/practice_log/, r => { if (r.request().method() !== 'GET') held++; return J(r, r.request().method() === 'GET' ? 200 : 201, []); });
  await p.route(/\/rest\/v1\/access\?.*club_until/, r => { const row = member ? { club_until: iso(7 * 864e5), club_status: 'trial' } : { club_until: null, club_status: null }; const one = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || ''); return J(r, 200, one ? row : [row]); });
  await p.route(/\/rest\/v1\/rpc\/lesson_play/, r => { held++; let id = 0; try { id = JSON.parse(r.request().postData() || '{}').p_lesson; } catch (_) {} const l = L.find(x => x.id === id); return J(r, 200, l && (member || l.free) ? { ok: true, signed: true, expires: Math.floor(Date.now() / 1000) + 21600, url: 'https://iframe.mediadelivery.net/embed/825533/click-test-video?token=x&expires=1' } : { ok: false, reason: 'club' }); });
  await p.route(/iframe\.mediadelivery\.net\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>test player</title>' }));
  await p.route(/assets\.mediadelivery\.net\/playerjs\//, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.playerjs={Player:function(){var h={};return {on:function(e,f){h[e]=f;if(e==="ready")setTimeout(f,0);},off:function(){},setCurrentTime:function(){}};}};' }));
  let getGate = null, postGate = null, postAnswer = null; // set by the timing checks below
  await p.route(/\/rest\/v1\/exercise_progress/, async r => {
    const m = r.request().method();
    if (m === 'GET') { const snap = ex.map(x => ({ lesson_id: x.lesson_id, exercise: x.exercise, done_at: x.done_at })); if (getGate) await getGate; return J(r, 200, snap); }
    held++; let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (_) {}
    if (postGate) { const g = postGate, a = postAnswer; postGate = null; postAnswer = null; await g; if (a === 'refuse') return J(r, 403, { code: '42501', message: 'new row violates row-level security policy for table "exercise_progress"' }); if (a === 'offline') return r.abort('internetdisconnected'); }
    const recs = [].concat(b);
    for (const rec of recs) {
      const l = L.find(x => x.id === rec.lesson_id), xs = l ? (feRange(l.exercises)) : [];
      if (!l || !(member || l.free) || !xs.includes(rec.exercise)) return J(r, 403, { code: '42501', message: 'new row violates row-level security policy for table "exercise_progress"' });
      exWrites.push(rec);
      const cur = ex.find(x => x.lesson_id === rec.lesson_id && x.exercise === rec.exercise);
      if (cur) cur.done_at = rec.done_at; else ex.push({ lesson_id: rec.lesson_id, exercise: rec.exercise, done_at: rec.done_at });
    }
    return J(r, 201, []);
  });
  const signIn = (id) => p.evaluate(async (id) => { sbUser = { id, email: 'click-test@example.com' }; accessOk = true; await LGClub.refresh(); await LGLessons.load(true); await LGExercises.load(true); }, id);
  const boxes = () => p.evaluate(() => [...document.querySelectorAll('#feBox .fe-ex')].map(b => ({ x: b.dataset.x, on: b.getAttribute('aria-checked') === 'true' })));
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
  const on2 = bx => bx.filter(b => b.on).map(b => b.x).join(', ') || 'none';

  // a member: one box per exercise in the range
  member = true; await signIn('click-test-fe-user');
  await p.evaluate(() => flOpen(9202)); await sleep(700);
  let bx = await boxes();
  row(bx.map(b => b.x).join(',') === '11,12,13' && bx.every(b => !b.on), 'Exercise ticks: a member sees one box per exercise in the range ("11 to 13")', bx.map(b => b.x).join(', ') || 'no boxes');
  await p.tap('#feBox .fe-ex[data-x="11"]'); await sleep(400);
  await p.tap('#feBox .fe-ex[data-x="12"]'); await sleep(400);
  bx = await boxes(); let w = exWrites.filter(x => x.lesson_id === 9202 && x.done_at);
  row(bx.filter(b => b.on).map(b => b.x).join(',') === '11,12' && /2 of 3 done/.test(await txt('#feCount')) && w.length === 2, 'Exercise ticks: tapping a box ticks it and saves it to the account', `${await txt('#feCount')}, ${w.length} saved`);
  await p.tap('#feBox .fe-ex[data-x="13"]'); await sleep(400);
  const lessonDone = await p.evaluate(() => LGLessons.isDone(9202));
  row(!lessonDone && /3 of 3 done/.test(await txt('#feCount')), 'Exercise ticks: ticking every exercise does not tick the lesson', `${await txt('#feCount')}, lesson done ${lessonDone}`);
  await p.tap('#feBox .fe-ex[data-x="13"]'); await sleep(400);
  const un = ex.find(x => x.lesson_id === 9202 && x.exercise === '13');
  row(un && un.done_at === null && /2 of 3 done/.test(await txt('#feCount')), 'Exercise ticks: tapping again un-ticks it, and the un-tick is saved', `${await txt('#feCount')}, account ${un ? (un.done_at ? 'ticked' : 'not ticked') : 'no row'}`);
  await p.evaluate(() => switchTab('lessons')); await sleep(400);
  let t = await txt('#flList');
  row(/2 of 3 exercises/.test(t), 'Exercise ticks: the lesson row shows "2 of 3 exercises"', (t.match(/Tick test lesson two[^]*?exercises/) || [t.slice(0, 80)])[0]);
  // a second device: the account changed elsewhere (12 un-ticked, 13 ticked)
  ex.find(x => x.exercise === '12').done_at = null; const r13 = ex.find(x => x.exercise === '13'); r13.done_at = iso(-1000);
  await p.evaluate(async () => { await LGExercises.load(true); flOpen(9202); }); await sleep(600);
  bx = await boxes();
  row(bx.filter(b => b.on).map(b => b.x).join(',') === '11,13', 'Exercise ticks: a tick and an un-tick made on another device show here', 'ticked: ' + bx.filter(b => b.on).map(b => b.x).join(', '));
  // a read that started before a tap and lands after its save does not undo the tap
  { let open; getGate = new Promise(res => { open = res; });
    const pending = p.evaluate(() => LGExercises.load(true));
    await sleep(150); await p.tap('#feBox .fe-ex[data-x="12"]'); await sleep(500);
    getGate = null; open(); await pending; await sleep(300);
    const b2 = await boxes();
    row(b2.find(b => b.x === '12').on && !!(ex.find(x => x.exercise === '12') || {}).done_at, 'Exercise ticks: a tap made while the ticks are still loading stays ticked', 'ticked: ' + on2(b2));
    await p.tap('#feBox .fe-ex[data-x="12"]'); await sleep(400); }
  // the keyboard focus stays on the box after a tap
  await p.focus('#feBox .fe-ex[data-x="11"]'); await p.keyboard.press('Space'); await sleep(300);
  const fx = await p.evaluate(() => (document.activeElement || {}).dataset ? document.activeElement.dataset.x : null);
  await p.keyboard.press('Space'); await sleep(300);
  row(fx === '11', 'Exercise ticks: the keyboard focus stays on the box after ticking it with the keyboard', 'focus on ' + fx);
  // a save that cannot reach the account says so, and goes when the connection is back
  { let open; postGate = new Promise(res => { open = res; }); postAnswer = 'offline';
    await p.tap('#feBox .fe-ex[data-x="12"]'); open(); await sleep(600);
    const note = await p.evaluate(() => { const n = document.getElementById('feFail'); return n && n.style.display !== 'none' ? n.innerText : ''; });
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(600);
    const note2 = await p.evaluate(() => { const n = document.getElementById('feFail'); return n && n.style.display !== 'none' ? n.innerText : ''; });
    const r13b = ex.find(x => x.exercise === '12');
    row(/Not saved to your account yet/.test(note) && !note2 && r13b && !!r13b.done_at, 'Exercise ticks: a save with no connection says "Not saved to your account yet", then saves once back online', `"${note}", then ${note2 ? 'still showing' : 'gone'}, account ${r13b && r13b.done_at ? 'ticked' : 'not ticked'}`);
    await p.tap('#feBox .fe-ex[data-x="12"]'); await sleep(400); }
  // a save confirmed while a read that started earlier is still on its way: the read does not undo it
  { let openP, openG; postGate = new Promise(res => { openP = res; }); postAnswer = 'ok';
    await p.tap('#feBox .fe-ex[data-x="12"]'); await sleep(200);             // save sent, held
    getGate = new Promise(res => { openG = res; });
    const pending = p.evaluate(() => LGExercises.load(true)); await sleep(200); // read sent before the save lands
    openP(); await sleep(400);                                                  // the save lands
    getGate = null; openG(); await pending; await sleep(400);                   // then the older read
    const b4 = await boxes();
    row(b4.find(b => b.x === '12').on, 'Exercise ticks: a save that lands while an older read is on its way is not undone by that read', 'ticked: ' + on2(b4));
    await p.tap('#feBox .fe-ex[data-x="12"]'); await sleep(400); }
  // two boxes, one save fails: the note stays until that box is saved, not when another box saves
  { let open; postGate = new Promise(res => { open = res; }); postAnswer = 'offline';
    await p.tap('#feBox .fe-ex[data-x="12"]'); open(); await sleep(500);   // fails
    await p.tap('#feBox .fe-ex[data-x="13"]'); await sleep(500);           // another box saves fine
    const still = await p.evaluate(() => { const n = document.getElementById('feFail'); return !!n && n.style.display !== 'none'; });
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(600);
    const gone = await p.evaluate(() => { const n = document.getElementById('feFail'); return !n || n.style.display === 'none'; });
    row(still && gone, 'Exercise ticks: the "not saved" note stays while one box is unsaved, even when another box saves, and goes once it is saved', `after the other box saved: ${still ? 'showing' : 'gone'}; back online: ${gone ? 'gone' : 'showing'}`);
    await p.tap('#feBox .fe-ex[data-x="12"]'); await sleep(300); await p.tap('#feBox .fe-ex[data-x="13"]'); await sleep(400); }
  // a shared phone: the next player gets a read of their own, even while the first player's read is still on its way
  { let open; getGate = new Promise(res => { open = res; }); let gets = 0;
    const count = req => { if (req.method() === 'GET' && /exercise_progress/.test(req.url())) gets++; }; p.on('request', count);
    const p1 = p.evaluate(() => LGExercises.load(true)); await sleep(200);
    await p.evaluate(async () => { sbUser = { id: 'click-test-fe-user-3', email: 'click-test3@example.com' }; LGExercises.load(true); }); await sleep(300);
    const g = gets; getGate = null; open(); await p1; await sleep(400); p.off('request', count);
    row(g >= 2, "Exercise ticks: on a shared phone the next player's ticks are read for them, not taken from the first player's read", `${g} reads sent`);
    await p.evaluate(async () => { sbUser = { id: 'click-test-fe-user', email: 'click-test@example.com' }; await LGClub.refresh(); await LGExercises.load(true); flOpen(9202); }); await sleep(500); }
  // a shared phone, A to B and back to A: A's first, older read does not replace A's newer one
  { let open; getGate = new Promise(res => { open = res; });
    const p1 = p.evaluate(() => LGExercises.load(true)); await sleep(200);      // A's first read, held (11 and 13 ticked)
    ex.find(x => x.exercise === '13').done_at = null;                            // 13 un-ticked on another device
    await p.evaluate(async () => { sbUser = { id: 'click-test-fe-user-4', email: 'click-test4@example.com' }; LGExercises.load(true); }); await sleep(200);
    getGate = null;
    await p.evaluate(async () => { sbUser = { id: 'click-test-fe-user', email: 'click-test@example.com' }; await LGExercises.load(true); flOpen(9202); }); await sleep(500);
    open(); await p1; await sleep(500);                                           // the old read lands last
    const b5 = await boxes();
    row(!b5.find(b => b.x === '13').on, "Exercise ticks: on a shared phone (player A, then B, then A) A's older read does not bring back an un-ticked box", 'ticked: ' + on2(b5));
    ex.find(x => x.exercise === '13').done_at = new Date().toISOString(); await p.evaluate(() => LGExercises.load(true)); await sleep(300); }
  // a save confirmed after its player has switched: it is marked saved in that player's copy on this phone
  { let open; postGate = new Promise(res => { open = res; }); postAnswer = 'ok';
    await p.tap('#feBox .fe-ex[data-x="12"]'); await sleep(200);
    await p.evaluate(() => { sbUser = { id: 'click-test-fe-user-4', email: 'click-test4@example.com' }; LGExercises.load(true); }); await sleep(200);
    open(); await sleep(600);
    const st = await p.evaluate(() => { try { return (JSON.parse(localStorage.getItem('lg_ex_prog:click-test-fe-user')) || {})['9202:12'] || null; } catch (_) { return null; } });
    row(st && st.done_at && !st.dirty, "Exercise ticks: a save confirmed after its player switched is marked saved in that player's copy, so it is not sent again later", JSON.stringify(st));
    await p.evaluate(async () => { sbUser = { id: 'click-test-fe-user', email: 'click-test@example.com' }; await LGExercises.load(true); flOpen(9202); }); await sleep(500);
    await p.tap('#feBox .fe-ex[data-x="12"]'); await sleep(400); }
  // coming back to the Lessons list reads the ticks again, even within 15 seconds of the last read
  { await p.evaluate(() => LGExercises.load(true)); await sleep(200);
    ex.find(x => x.exercise === '13').done_at = null;                            // changed on another device
    await p.evaluate(() => switchTab('lessons')); await sleep(800);
    const t6 = await txt('#flList');
    row(/1 of 3 exercises/.test(t6), 'Exercise ticks: opening the Lessons list again shows a change made on another device straight away', (t6.match(/Tick test lesson two[^]*?exercises/) || [''])[0]);
    ex.find(x => x.exercise === '13').done_at = new Date().toISOString(); await p.evaluate(async () => { await LGExercises.load(true); flOpen(9202); }); await sleep(500); }
  // a shared phone: a late refusal for the first player does not wipe the next player's tick
  { let open; postGate = new Promise(res => { open = res; }); postAnswer = 'refuse';
    await p.tap('#feBox .fe-ex[data-x="11"]'); await sleep(200);
    const keep1 = ex; ex = [];
    await p.evaluate(async () => { sbUser = { id: 'click-test-fe-user-2', email: 'click-test2@example.com' }; accessOk = true; await LGClub.refresh(); await LGExercises.load(true); flOpen(9202); }); await sleep(600);
    await p.tap('#feBox .fe-ex[data-x="11"]'); await sleep(200);
    open(); await sleep(900);
    const b3 = await boxes();
    row(b3.find(b => b.x === '11').on && ex.some(x => x.exercise === '11' && x.done_at), "Exercise ticks: on a shared phone, a late refusal for the first player does not undo the next player's tick", 'second player ticked: ' + on2(b3));
    ex = keep1;
    await p.evaluate(async () => { sbUser = { id: 'click-test-fe-user', email: 'click-test@example.com' }; await LGClub.refresh(); await LGExercises.load(true); flOpen(9202); }); await sleep(500); }
  // a lesson with no range shows no boxes
  await p.evaluate(() => flOpen(9203)); await sleep(600);
  row(!(await p.$('#feBox')), 'Exercise ticks: a lesson with no exercise range shows no boxes', String(!!(await p.$('#feBox'))));
  // not in the club: club lessons show no boxes, the free taster does; a forced tick is refused and not kept
  member = false; await p.evaluate(() => LGClub.refresh()); await sleep(300);
  await p.evaluate(() => flOpen(9202)); await sleep(600);
  const nb = !(await p.$('#feBox'));
  const before = exWrites.length;
  await p.evaluate(() => feToggle(9202, '12')); await sleep(300);
  row(nb && exWrites.length === before, 'Exercise ticks: a buyer outside the club sees no boxes on a club lesson and cannot tick one', `boxes ${!nb}, ${exWrites.length - before} saved`);
  await p.evaluate(() => flOpen(9201)); await sleep(700);
  bx = await boxes();
  row(bx.length === 1 && bx[0].x === '1', 'Exercise ticks: the free taster lesson has its box for a buyer outside the club', bx.map(b => b.x).join(', ') || 'no boxes');
  // signed out: no boxes, no ticks
  await p.evaluate(() => { sbUser = null; accessOk = false; LGClub.refresh(); }); await sleep(300);
  const so = await p.evaluate(() => ({ box: !!document.getElementById('feBox'), note: LGExercises.rowNote(LGLessons.byId(9202) || { id: 9202, exercises: '11 to 13' }) }));
  row(!so.box && !so.note, 'Exercise ticks: signed out, no boxes and no exercise count', `boxes ${so.box}, row note "${so.note}"`);
  await p.evaluate(() => { renderHome(); switchTab('home'); });
  for (const re of [/\/rest\/v1\/exercise_progress/, /\/rest\/v1\/rpc\/lesson_progress_save/, /\/rest\/v1\/practice_log/, /\/rest\/v1\/lessons\?/, /\/rest\/v1\/lesson_progress/, /\/rest\/v1\/access\?.*club_until/, /\/rest\/v1\/rpc\/lesson_play/, /iframe\.mediadelivery\.net\//, /assets\.mediadelivery\.net\/playerjs\//]) await p.unroute(re);
} catch (e) { row(false, 'Exercise tick checks', String(e.message || e).split('\n')[0]); }

// ---------- 9. the tempo ladder (FM) ----------
// A signed-in club member in the page, with test lessons (one with a target tempo of 60, one without) and the
// player's exercise rows (public.exercise_progress) answered here as the database answers them. The ladder runs
// 40 to 60 with Clean, Not yet and Clean, with the metronome playing, and every click's booked time is recorded
// to check the click stays on time at every step. Nothing is written.
if (process.env.CT_PROGRESS) console.error('[section 9: tempo ladder]', Math.round((Date.now() - t0) / 1000), 's');
try {
  const p = page;
  await fresh(p);
  const base9 = { shelf: 'course', level: 1, skill: 'picking', seconds: 60, summary: null, chords: null, app_tools: [], free: false, book_pages: null, printable_path: null, practice_tool: null, practice_setting: null };
  const L = [
    { ...base9, id: 9301, position: 1, title: 'Ladder test lesson', exercises: '11 to 12', practice_bpm: 60 },
    { ...base9, id: 9302, position: 2, title: 'No tempo lesson', exercises: '20', practice_bpm: null },
  ];
  let member = true, ex = [], writes = [];
  const iso = ms => new Date(Date.now() + ms).toISOString();
  const J = (r, s, b) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
  await p.route(/\/rest\/v1\/lessons\?/, r => J(r, 200, L));
  await p.route(/\/rest\/v1\/lesson_progress/, r => { const one = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || ''); return J(r, 200, one ? null : []); });
  await p.route(/\/rest\/v1\/rpc\/lesson_progress_save/, r => { held++; let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (_) {} return J(r, 200, { lesson_id: b.p_lesson, position_s: 0, seen: '', watched_s: 0, done_at: null, rev: 0, stale: false }); });
  await p.route(/\/rest\/v1\/practice_log/, r => { if (r.request().method() !== 'GET') held++; return J(r, r.request().method() === 'GET' ? 200 : 201, []); });
  await p.route(/\/rest\/v1\/access\?.*club_until/, r => { const row = member ? { club_until: iso(7 * 864e5), club_status: 'trial' } : { club_until: null, club_status: null }; const one = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || ''); return J(r, 200, one ? row : [row]); });
  await p.route(/\/rest\/v1\/rpc\/lesson_play/, r => { held++; return J(r, 200, member ? { ok: true, signed: true, expires: Math.floor(Date.now() / 1000) + 21600, url: 'https://iframe.mediadelivery.net/embed/825533/click-test-video?token=x&expires=1' } : { ok: false, reason: 'club' }); });
  await p.route(/iframe\.mediadelivery\.net\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>test player</title>' }));
  await p.route(/assets\.mediadelivery\.net\/playerjs\//, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.playerjs={Player:function(){var h={};return {on:function(e,f){h[e]=f;if(e==="ready")setTimeout(f,0);},off:function(){},setCurrentTime:function(){}};}};' }));
  let holdPatch = null;   // a promise that holds the next best-tempo update (two devices saving at once)
  await p.route(/\/rest\/v1\/exercise_progress/, async r => {
    const req = r.request(), m = req.method(), u = new URL(req.url());
    const lf = u.searchParams.get('lesson_id'), xf = u.searchParams.get('exercise'), orf = u.searchParams.get('or');
    const match = x => (!lf || 'eq.' + x.lesson_id === lf) && (!xf || 'eq.' + x.exercise === xf);
    if (m === 'GET') {
      const one = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
      const list = ex.filter(match).map(x => ({ ...x }));
      return J(r, 200, one ? (list[0] || null) : list);
    }
    held++; let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (_) {}
    if (!member) return J(r, 403, { code: '42501', message: 'new row violates row-level security policy for table "exercise_progress"' });
    if (m === 'PATCH') {   // an update: only the rows the filters match, and the "or" condition checked when the row is updated
      if (b.best_bpm != null && holdPatch) { const g = holdPatch; holdPatch = null; await g; }
      for (const x of ex.filter(match)) {
        if (orf) {   // the two conditions the app sends: best_bpm below a value, or best_at before a time
          const lt = orf.match(/best_bpm\.lt\.(\d+)/), at = orf.match(/best_at\.lt\."?([^")]+)"?/);
          if (lt && !(x.best_bpm == null || x.best_bpm < Number(lt[1]))) continue;
          if (at && !(x.best_at == null || Date.parse(x.best_at) < Date.parse(at[1]))) continue;
        }
        writes.push({ lesson_id: x.lesson_id, exercise: x.exercise, ...b });
        for (const c of ['done_at', 'best_bpm', 'best_at']) if (c in b) x[c] = b[c];
      }
      return J(r, 204, null);
    }
    const ignore = /ignore-duplicates/.test(req.headers()['prefer'] || '');
    for (const rec of [].concat(b)) {
      const l = L.find(x => x.id === rec.lesson_id);
      if (!l) return J(r, 403, { code: '42501', message: 'new row violates row-level security policy for table "exercise_progress"' });
      let cur = ex.find(x => x.lesson_id === rec.lesson_id && x.exercise === rec.exercise);
      if (cur && ignore) continue;
      writes.push(rec);
      if (!cur) { cur = { lesson_id: rec.lesson_id, exercise: rec.exercise, done_at: null, best_bpm: null }; ex.push(cur); }
      for (const c of ['done_at', 'best_bpm', 'best_at']) if (c in rec) cur[c] = rec[c];   // an upsert sets only the columns it sends
    }
    return J(r, 201, []);
  });
  const signIn = (id) => p.evaluate(async (id) => { sbUser = { id, email: 'click-test@example.com' }; accessOk = true; await LGClub.refresh(); await LGLessons.load(true); await LGExercises.load(true); await LGLadder.load(true); }, id);
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
  const now = () => p.evaluate(() => ({ bpm: LGMetronome.state.bpm, ladder: LGLadder.current() && LGLadder.current().bpm, strip: !!document.getElementById('fmStrip'), shown: document.getElementById('metroModal').classList.contains('show') }));

  member = true; await signIn('click-test-fm-user');
  await p.evaluate(() => flOpen(9301)); await sleep(700);
  let card = await txt('#fmBox');
  row(/Tempo ladder/.test(card) && /Target 60/.test(card) && (await p.$$('#fmBox .fm-go')).length === 2, 'Tempo ladder: a lesson with a target tempo shows the ladder card, one row per exercise', card.slice(0, 120));
  await p.tap('#fmBox .fm-go[data-x="11"]'); await sleep(400);
  let s0 = await now();
  row(s0.shown && s0.strip && s0.bpm === 40, 'Tempo ladder: "Tempo ladder" opens the metronome at the target minus 20 (40)', `metronome ${s0.shown ? 'open' : 'closed'}, strip ${s0.strip}, ${s0.bpm} bpm`);
  // play, and record every click the metronome books
  await p.evaluate(() => { window.__fmClicks = []; const c = LGClock.click; LGClock.click = function (t, k, d) { window.__fmClicks.push([t, k]); return c.apply(this, arguments); }; window.__fmClickOrig = c; });
  await p.evaluate(() => { const b = document.querySelector('#mStrum button[data-p=""]'); if (b) b.click(); });
  await p.tap('#mPlay'); await sleep(3200);
  const steps = [], marks = [];   // marks: [audio time of the tap, tempo the ladder then asks for]
  const tapMark = async sel => { await p.tap(sel); const m = await p.evaluate(() => [LGClock.now(), LGMetronome.state.bpm]); marks.push(m); return m[1]; };
  steps.push(['Clean', await tapMark('#fmClean')]); await sleep(2600);
  steps.push(['Not yet', await tapMark('#fmNot')]); await sleep(2400);
  steps.push(['Clean', await tapMark('#fmClean')]); await sleep(2400);
  row(steps.map(x => x[1]).join(',') === '45,45,50', 'Tempo ladder: Clean goes up 5, Not yet stays (40, Clean 45, Not yet 45, Clean 50)', steps.map(x => x.join(' ')).join(', '));
  await tapMark('#fmClean'); await sleep(2300); await tapMark('#fmClean'); await sleep(2200);
  let s = await now();
  row(s.bpm === 60, 'Tempo ladder: the climb reaches the target, 60', `${s.bpm} bpm`);
  await tapMark('#fmClean'); await sleep(1800); s = await now();
  const msg = await txt('#fmMsg');
  row(s.bpm === 60 && /teacher's tempo/.test(msg), 'Tempo ladder: Clean at the target stays at 60 (never past it unless chosen)', `${s.bpm} bpm, "${msg}"`);
  await p.tap('#mPlay'); await sleep(200);
  // the click stays on time at every step: each gap is one beat at the tempo of the step it falls in. The clock books
  // clicks 0.25 s ahead and fixes each gap when it books the click that starts it (js/clock.js), so a gap takes the
  // new tempo when its first click is booked after the tap: first click more than 0.3 s after the tap. A gap whose
  // first click falls 0.15 to 0.3 s after a tap was booked around the tap and may be either tempo. Within 2 ms.
  const clicks = await p.evaluate(() => { LGClock.click = window.__fmClickOrig; return window.__fmClicks; });
  let worst = 0, bad = 0, n = 0; const perStep = {};
  for (let i = 1; i < clicks.length; i++) {
    const from = clicks[i - 1][0], gap = clicks[i][0] - from;
    let bpm = 40, alt = null; for (const [t, b] of marks) { if (from > t + 0.3) { bpm = b; alt = null; } else if (from > t + 0.15) alt = b; }
    const offMs = Math.min(...[bpm, alt].filter(x => x).map(x => Math.abs(gap - 60 / x) * 1000)); worst = Math.max(worst, offMs); n++; if (offMs >= 2) bad++;
    perStep[bpm] = (perStep[bpm] || 0) + 1;
  }
  row(n >= 10 && bad === 0 && [40, 45, 50, 55, 60].every(b => perStep[b]), 'Tempo ladder: the click stays on time at every step (each gap is one beat at that step\'s tempo, checked across every change)', `${clicks.length} clicks, gaps per tempo ${JSON.stringify(perStep)}, worst ${worst.toFixed(2)} ms off`);
  const saved = ex.find(x => x.lesson_id === 9301 && x.exercise === '11');
  row(saved && saved.best_bpm === 60 && saved.done_at === null, 'Tempo ladder: the best clean tempo is saved to the account (60), and the tick is left alone', JSON.stringify(saved));
  const tickBtn = await p.$('#fmTick');
  row(!!tickBtn, 'Tempo ladder: reaching the target offers to tick the exercise', tickBtn ? await txt('#fmTick') : 'no button');
  if (tickBtn) { await p.tap('#fmTick'); await sleep(500); }
  const ticked = await p.evaluate(() => LGExercises.isDone(9301, '11'));
  const exRow = ex.find(x => x.lesson_id === 9301 && x.exercise === '11');
  row(ticked && exRow && !!exRow.done_at && exRow.best_bpm === 60, 'Tempo ladder: "Tick exercise 11 as done" ticks it, and the best tempo stays', `ticked ${ticked}, account ${JSON.stringify(exRow)}`);
  // go on past the target
  const past = await p.$('#fmPast');
  if (past) { await p.tap('#fmPast'); await sleep(300); }
  s = await now();
  row(!!past && s.bpm === 65, 'Tempo ladder: "Keep going past 60" goes up 5 to 65', `${past ? 'button shown' : 'no button'}, ${s.bpm} bpm`);
  // Not yet never lowers the best; closing the metronome closes the ladder; the card shows the best
  await p.tap('#fmNot'); await sleep(200);
  await p.tap('button[aria-label="Close the metronome"]'); await sleep(400);
  s = await now(); card = await txt('#fmBox');
  row(!s.shown && !s.strip && /best 60 of 60/.test(card), 'Tempo ladder: closing the metronome closes the ladder, and the card shows "best 60 of 60"', `metronome ${s.shown ? 'open' : 'closed'}, strip ${s.strip}, card "${(card.match(/Exercise 11[^E]*/) || [''])[0].trim()}"`);
  // the metronome opened on its own has no ladder strip
  await p.evaluate(() => openMetronome()); await sleep(200); s = await now();
  row(s.shown && !s.strip, 'Tempo ladder: the metronome opened on its own has no ladder strip', `strip ${s.strip}`);
  await p.evaluate(() => closeMetronome()); await sleep(200);
  // a second device: the account's best (52 on exercise 12, set elsewhere) shows here
  ex.push({ lesson_id: 9301, exercise: '12', done_at: null, best_bpm: 52 });
  await p.evaluate(async () => { await LGLadder.load(true); flOpen(9301); }); await sleep(700);
  card = await txt('#fmBox');
  row(/best 52 of 60/.test(card), 'Tempo ladder: a best tempo saved on another device shows here ("best 52 of 60")', (card.match(/Exercise 12[^E]*/) || [''])[0].trim());
  // a clean run below the best does not lower it, even when this device has not read the best yet
  await p.evaluate(() => { localStorage.removeItem('lg_ladder:click-test-fm-user'); }); 
  const r12 = ex.find(x => x.exercise === '12'); r12.best_bpm = 58;   // raised on another device since the last read
  await p.tap('#fmBox .fm-go[data-x="12"]'); await sleep(300);
  await p.tap('#fmClean'); await sleep(900);
  row(r12.best_bpm === 58, 'Tempo ladder: a clean run at 40 never lowers a best of 58 saved on another device', `account best ${r12.best_bpm}`);
  // reset: needs a second tap, then clears the best
  await p.evaluate(() => LGLadder.load(true)); await sleep(400);
  const rs = await p.$('#fmReset');
  const rl = await linkLook(p, '#fmReset');
  row(rl === 'link', 'Tempo ladder: Reset best tempo shows as a link, not a grey button', rl);
  if (rs) { await p.tap('#fmReset'); await sleep(200); }
  const armed = await txt('#fmReset');
  if (rs) { await p.tap('#fmReset'); await sleep(700); }
  row(!!rs && /Tap again/.test(armed) && r12.best_bpm === null && (await now()).bpm === 40, 'Tempo ladder: Reset best asks for a second tap, then clears the best and starts again at 40', `"${armed}", account best ${r12.best_bpm}`);
  await p.evaluate(() => closeMetronome()); await sleep(200);
  // the metronome's own +, - and slider during a ladder: the ladder follows the live tempo and Clean credits it
  ex = ex.filter(x => x.exercise !== '12');
  await p.evaluate(async () => { localStorage.removeItem('lg_ladder:click-test-fm-user'); await LGLadder.load(true); flOpen(9301); }); await sleep(600);
  await p.tap('#fmBox .fm-go[data-x="12"]'); await sleep(300);
  await p.tap('#mPlus'); await sleep(150); await p.tap('#mPlus'); await sleep(300);
  const shown = await txt('#fmBpm');
  await p.tap('#fmClean'); await sleep(900);
  const after = await now(); const r12m = ex.find(x => x.exercise === '12');
  row(shown === '42' && r12m && r12m.best_bpm === 42 && after.bpm === 47, 'Tempo ladder: + on the metronome during a ladder moves the ladder too; Clean then credits 42 and steps to 47', `strip "Now at ${shown}", account best ${r12m && r12m.best_bpm}, now ${after.bpm}`);
  await p.evaluate(() => { const e = document.getElementById('mSlider'); e.value = 58; e.dispatchEvent(new Event('input')); }); await sleep(300);
  await p.tap('#fmNot'); await sleep(200);
  const nm = await txt('#fmMsg');
  row(/Stay at 58/.test(nm) && (await txt('#fmBpm')) === '58', 'Tempo ladder: the slider during a ladder moves the ladder too; Not yet stays at that tempo', `"${nm}"`);
  await p.evaluate(() => closeMetronome()); await sleep(200);
  // two devices saving at once: the lower best saved last never overwrites the higher one
  { const r = ex.find(x => x.exercise === '12'); r.best_bpm = 50;
    let open; holdPatch = new Promise(res => { open = res; });
    await p.evaluate(async () => { localStorage.removeItem('lg_ladder:click-test-fm-user'); await LGLadder.load(true); flOpen(9301); }); await sleep(500);
    await p.tap('#fmBox .fm-go[data-x="12"]'); await sleep(200);
    await p.evaluate(() => { const e = document.getElementById('mSlider'); e.value = 55; e.dispatchEvent(new Event('input')); }); await sleep(200);
    await p.tap('#fmClean'); await sleep(400);         // this device's 55 is on its way, held before the update
    r.best_bpm = 60;                                    // another device saves 60 meanwhile
    open(); await sleep(900);
    row(r.best_bpm === 60 && /best 60 of 60/.test(await txt('#fmBest')), 'Tempo ladder: two devices saving at once (55 here, 60 there): the account keeps 60, and this device shows it', `account best ${r.best_bpm}, strip "${await txt('#fmBest')}"`);
    await p.evaluate(() => closeMetronome()); await sleep(200); }
  // an offline reset, then a Clean at 40, then a reload while still offline, then back online: the account ends at 40
  { const r = ex.find(x => x.exercise === '12'); r.best_bpm = 60;
    await p.evaluate(async () => { localStorage.removeItem('lg_ladder:click-test-fm-user'); await LGLadder.load(true); flOpen(9301); }); await sleep(500);
    const offH = rr => rr.request().method() === 'GET' ? rr.fallback() : rr.abort('internetdisconnected');
    await p.route(/\/rest\/v1\/exercise_progress/, offH);
    await p.tap('#fmBox .fm-go[data-x="12"]'); await sleep(200);
    await p.tap('#fmReset'); await sleep(100); await p.tap('#fmReset'); await sleep(400);
    await p.tap('#fmClean'); await sleep(500);
    const off = await txt('#fmBest');
    await p.evaluate(() => closeMetronome());
    await p.evaluate(async () => { await LGLadder.load(true); flOpen(9301); }); await sleep(600);   // the account's read still says 60
    const kept = await txt('#fmBox');
    await p.unroute(/\/rest\/v1\/exercise_progress/, offH);
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1200);
    row(/best 40 of 60/.test(off) && /Exercise 12\s*best 40 of 60/.test(kept) && r.best_bpm === 40, 'Tempo ladder: a reset and a Clean made offline survive a read of the old best, and reach the account as 40 once online', `offline "${off}", after a read "${(kept.match(/Exercise 12[^E]*/) || [''])[0].trim()}", account best ${r.best_bpm}`); }
  // above the target by hand, then back to it: the cap is back, and Clean at 60 stays at 60
  { await p.evaluate(() => fmOpen(9301, '11')); await sleep(300);
    await p.evaluate(() => { const e = document.getElementById('mSlider'); e.value = 61; e.dispatchEvent(new Event('input')); }); await sleep(200);
    const pastTxt = await txt('.fm-at');
    await p.evaluate(() => { const e = document.getElementById('mSlider'); e.value = 60; e.dispatchEvent(new Event('input')); }); await sleep(200);
    await p.tap('#fmClean'); await sleep(500);
    const b = (await now()).bpm, m2 = await txt('#fmMsg');
    row(/past the target/.test(pastTxt) && b === 60 && /teacher's tempo/.test(m2), 'Tempo ladder: set above the target by hand, then back to 60: Clean at 60 stays at 60', `at 61 "${pastTxt}", after Clean at 60: ${b} bpm, "${m2}"`);
    await p.evaluate(() => closeMetronome()); await sleep(200); }
  // reset elsewhere while this device still shows 60: a clean run at 40 here is still sent and recorded
  { const r = ex.find(x => x.exercise === '11');
    await p.evaluate(async () => { await LGLadder.load(true); }); await sleep(300);
    r.best_bpm = null; r.best_at = null;            // another device reset it; this device has not read that yet
    await p.evaluate(() => { fmOpen(9301, '11'); }); await p.evaluate(() => fmClean()); await sleep(1000);
    row(r.best_bpm === 40, 'Tempo ladder: after a reset on another device, a clean run at 40 here is still sent (the account records 40)', `account best ${r.best_bpm}`);
    await p.evaluate(() => closeMetronome()); await sleep(200); }
  // a reset sent late never clears a best recorded after the reset was tapped (on another device)
  { const r = ex.find(x => x.exercise === '11'); r.best_bpm = 50; r.best_at = new Date(Date.now() - 60000).toISOString();
    const offH2 = rr => rr.request().method() === 'GET' ? rr.fallback() : rr.abort('internetdisconnected');
    await p.route(/\/rest\/v1\/exercise_progress/, offH2);
    await p.evaluate(() => fmOpen(9301, '11')); await sleep(200);
    await p.tap('#fmReset'); await sleep(100); await p.tap('#fmReset'); await sleep(400);   // reset tapped offline
    await p.evaluate(() => closeMetronome());
    await sleep(50); r.best_bpm = 60; r.best_at = new Date().toISOString();                 // another device records 60 after the tap
    await p.unroute(/\/rest\/v1\/exercise_progress/, offH2);
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1200);
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(800);  // sent again: still no effect
    row(r.best_bpm === 60, 'Tempo ladder: a reset sent late (or twice) never clears a best recorded on another device after it was tapped', `account best ${r.best_bpm}`); }
  // two tabs: a clean run left unsent by another tab is kept and sent with this tab's own
  { const offH3 = rr => rr.request().method() === 'GET' ? rr.fallback() : rr.abort('internetdisconnected');
    await p.route(/\/rest\/v1\/exercise_progress/, offH3);
    ex.find(x => x.exercise === '12').best_bpm = null;
    await p.evaluate(() => { const k = 'lg_ladder:click-test-fm-user'; const o = JSON.parse(localStorage.getItem(k) || '{}'); o['9301:12'] = { best: null, pend: 55 }; localStorage.setItem(k, JSON.stringify(o)); });   // the other tab's unsent 55
    await p.evaluate(() => { fmOpen(9301, '11'); }); await sleep(200);
    await p.evaluate(() => { const e = document.getElementById('mSlider'); e.value = 65; e.dispatchEvent(new Event('input')); }); await sleep(100);
    await p.tap('#fmClean'); await sleep(400);                                             // this tab's unsent 65
    const kept = await p.evaluate(() => JSON.parse(localStorage.getItem('lg_ladder:click-test-fm-user') || '{}')['9301:12']);
    await p.evaluate(() => closeMetronome());
    await p.unroute(/\/rest\/v1\/exercise_progress/, offH3);
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1500);
    const a11 = ex.find(x => x.exercise === '11').best_bpm, a12 = ex.find(x => x.exercise === '12').best_bpm;
    row(kept && kept.pend === 55 && a11 === 65 && a12 === 55, "Tempo ladder: two tabs: this tab's save does not erase another tab's unsent result; both reach the account", `other tab's entry after this tab saved ${JSON.stringify(kept)}, account 11: ${a11}, 12: ${a12}`); }
  // a save of 60 still on its way, then Reset and a Clean at 40: the 40 is kept and reaches the account
  { const r = ex.find(x => x.exercise === '11'); r.best_bpm = null; r.best_at = null;
    await p.evaluate(async () => { localStorage.removeItem('lg_ladder:click-test-fm-user'); await LGLadder.load(true); fmOpen(9301, '11'); }); await sleep(400);
    let open; holdPatch = new Promise(res => { open = res; });
    await p.evaluate(() => { const e = document.getElementById('mSlider'); e.value = 60; e.dispatchEvent(new Event('input')); }); await sleep(100);
    await p.tap('#fmClean'); await sleep(300);                                    // the 60 is on its way, held
    await p.tap('#fmReset'); await sleep(100); await p.tap('#fmReset'); await sleep(100);
    await p.tap('#fmClean'); await sleep(200);                                    // a new clean run at 40
    open(); await sleep(2000);
    row(r.best_bpm === 40 && /best 40/.test(await txt('#fmBest')), 'Tempo ladder: a save still on its way, then Reset and a Clean at 40: the 40 is kept and reaches the account', `account ${r.best_bpm}, strip "${await txt('#fmBest')}"`);
    await p.evaluate(() => closeMetronome()); await sleep(200); }
  // the phone's storage is full: the result is still sent, and the card says it is not saved yet until it is
  { const r = ex.find(x => x.exercise === '12'); r.best_bpm = null; r.best_at = null;
    const offH4 = rr => rr.request().method() === 'GET' ? rr.fallback() : rr.abort('internetdisconnected');
    await p.route(/\/rest\/v1\/exercise_progress/, offH4);
    await p.evaluate(() => { window.__setItem = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/^lg_ladder:/.test(k)) throw new DOMException('full', 'QuotaExceededError'); return window.__setItem.call(this, k, v); }; });
    await p.evaluate(() => fmOpen(9301, '12')); await sleep(300); await p.tap('#fmClean'); await sleep(500);
    await p.evaluate(() => closeMetronome()); await sleep(300);
    const note = await p.evaluate(() => { const n = document.getElementById('fmFail'); return n && n.style.display !== 'none' ? n.innerText : ''; });
    await p.unroute(/\/rest\/v1\/exercise_progress/, offH4);
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); await sleep(1500);
    await p.evaluate(() => { Storage.prototype.setItem = window.__setItem; });
    row(/not saved/.test(note) && r.best_bpm === 40, "Tempo ladder: with the phone's storage full, a clean run still reaches the account, and the card says it is not saved until then", `note "${note.slice(0, 60)}", account ${r.best_bpm}`); }
  // a lesson with no target tempo shows no ladder
  await p.evaluate(() => flOpen(9302)); await sleep(600);
  row(!(await p.$('#fmBox')) && !!(await p.$('#feBox')), 'Tempo ladder: a lesson with no target tempo shows no ladder (its exercise boxes still show)', `ladder ${!!(await p.$('#fmBox'))}`);
  // outside the club: no ladder, and a forced Clean writes nothing
  member = false; await p.evaluate(() => LGClub.refresh()); await sleep(300);
  await p.evaluate(() => flOpen(9301)); await sleep(600);
  const before = writes.length;
  await p.evaluate(() => { fmOpen(9301, '11'); fmClean(); }); await sleep(400);
  row(!(await p.$('#fmBox')) && !(await p.$('#fmStrip')) && writes.length === before, 'Tempo ladder: a buyer outside the club sees no ladder on a club lesson and cannot save a tempo', `card ${!!(await p.$('#fmBox'))}, ${writes.length - before} saved`);
  // signed out: no ladder
  await p.evaluate(() => { sbUser = null; accessOk = false; LGClub.refresh(); }); await sleep(300);
  row(!(await p.$('#fmBox')), 'Tempo ladder: signed out, no ladder', String(!!(await p.$('#fmBox'))));
  await p.evaluate(() => { renderHome(); switchTab('home'); });
  for (const re of [/\/rest\/v1\/exercise_progress/, /\/rest\/v1\/rpc\/lesson_progress_save/, /\/rest\/v1\/practice_log/, /\/rest\/v1\/lessons\?/, /\/rest\/v1\/lesson_progress/, /\/rest\/v1\/access\?.*club_until/, /\/rest\/v1\/rpc\/lesson_play/, /iframe\.mediadelivery\.net\//, /assets\.mediadelivery\.net\/playerjs\//]) await p.unroute(re);
} catch (e) { row(false, 'Tempo ladder checks', String(e.message || e).split('\n')[0]); }

// ---------- 10. record and listen (F10) ----------
// A second browser whose microphone plays a sound file once: 3.5 s of a quiet room, 4 s of plucked notes,
// then silence. Start, the count-in, the take stopping by itself on quiet, the take saved on the device and
// played back by itself, Play and Pause, Keep, Delete, the cap of 20, another account seeing none, a silent
// microphone keeping nothing, and a take recorded with play-along. Every request in the section is watched:
// no sound and no large body may leave the browser.
if (process.env.CT_PROGRESS) console.error('[section 10: record and listen]', Math.round((Date.now() - t0) / 1000), 's');
function wavFile(name, parts) {
  const sr = 48000, segs = [];
  for (const [kind, secs] of parts) {
    const n = Math.round(sr * secs), a = new Float32Array(n);
    if (kind === 'room') for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * 0.0006;
    // a metronome click heard back through the phone's speaker: 50 ms, loud, every third of a second
    if (kind === 'clicks') for (let i = 0; i < n; i++) { const t = (i / sr) % 0.333; a[i] = t < 0.05 ? 0.5 * Math.exp(-t * 60) * Math.sign(Math.sin(2 * Math.PI * 1000 * t)) : (Math.random() * 2 - 1) * 0.0006; }
    if (kind === 'notes') { const f = [196, 247, 294, 392]; for (let i = 0; i < n; i++) { const k = Math.floor(i / (sr * 0.5)), t = (i % (sr * 0.5)) / sr, fr = f[k % 4]; a[i] = 0.45 * Math.exp(-t * 3) * (Math.sin(2 * Math.PI * fr * t) + 0.5 * Math.sin(4 * Math.PI * fr * t)) / 1.5; } }
    segs.push(a);
  }
  const total = segs.reduce((m, x) => m + x.length, 0), buf = Buffer.alloc(44 + total * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + total * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(total * 2, 40);
  let o = 44; for (const a of segs) for (const v of a) { buf.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(v * 32767))), o); o += 2; }
  const f = join(tmpdir(), name); writeFileSync(f, buf); return f;
}
// A browser whose microphone plays a sound file. On Linux (the CI) the file runs from the browser's start, not from
// each new recording, so a scenario that needs the file's start gets its own browser; loop=true repeats the file.
async function micBrowser(file, loop = false) {
  return chromium.launch({
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
    args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${file}${loop ? '' : '%noloop'}`],
  });
}
const b10 = [];
// what a saved take holds: it is decoded, and the loudest 2048 samples give its level and pitch
async function takeSound(pg, id) {
  return pg.evaluate(async (id) => {
    const buf = await new Promise(r => { const q = indexedDB.open('lg_takes'); q.onsuccess = () => { const g = q.result.transaction('audio').objectStore('audio').get(id); g.onsuccess = () => r(g.result); g.onerror = () => r(null); }; q.onerror = () => r(null); });
    if (!buf) return { peak: 0, pitch: 0, note: false };
    const ac = new OfflineAudioContext(1, 48000, 48000); const ab = await ac.decodeAudioData(buf.slice(0)); const d = ab.getChannelData(0), W = 2048, sr = ab.sampleRate;
    let best = 0, at = 0; for (let i = 0; i + W < d.length; i += 512) { let e = 0; for (let j = 0; j < W; j++) e += d[i + j] * d[i + j]; e = Math.sqrt(e / W); if (e > best) { best = e; at = i; } }
    let bl = 0, bc = -1; for (let lag = Math.floor(sr / 1000); lag < Math.floor(sr / 80); lag++) { let c = 0; for (let j = 0; j + lag < W; j++) c += d[at + j] * d[at + j + lag]; if (c > bc) { bc = c; bl = lag; } }
    const pitch = bl ? sr / bl : 0, notes = [196, 247, 294, 392];
    return { peak: +best.toFixed(3), pitch: Math.round(pitch), note: notes.some(f => [f, f * 2, f / 2].some(g => Math.abs(pitch - g) / g < 0.05)) };
  }, id);
}
let cur10 = null;   // the page section 10 is on, for the state shown if a step times out
try {
  const playFile = wavFile('lg-f10-play.wav', [['room', 3.5], ['notes', 4], ['room', 14]]);
  const quietFile = wavFile('lg-f10-quiet.wav', [['room', 1.5], ['clicks', 3], ['room', 26]]);   // clicks across the moment recording starts
  const bp = await micBrowser(playFile); b10.push(bp);
  const p = await makeWorker({ b: bp }); allSigned.push(p); cur10 = p;
  const sent = [];
  const watchSent = pg => pg.on('request', r => { const d = r.postDataBuffer(); const ct = (r.headers()['content-type'] || ''); if (r.url().startsWith('data:') || r.url().startsWith('blob:')) return; if (d && d.length) sent.push({ u: r.url().slice(0, 80), n: d.length, ct }); if (/audio|octet|multipart/.test(ct)) sent.push({ u: r.url().slice(0, 80), n: d ? d.length : 0, ct, audio: true }); });
  watchSent(p);
  await fresh(p);
  // the tool is on the Tools screen
  await p.evaluate(() => switchTab('tools')); await sleep(300);
  const onTools = await p.evaluate(() => [...document.querySelectorAll('#t-tools *')].some(e => /Record and listen/.test(e.textContent) && e.children.length < 4));
  row(onTools, 'Record and listen: shows on the Tools screen', String(onTools));
  await p.evaluate(() => switchTab('record')); await sleep(400);
  row(await p.isVisible('#recStart') && /No takes yet/.test(await p.textContent('#recBox')), 'Record and listen: opens with Start and no takes', (await p.textContent('#recBox')).slice(0, 60));
  // Start: the app's own microphone question first (only the first time), then the count-in
  await p.evaluate(() => { window.__ct.sounds = 0; window.__ct.media = 0; });
  await p.click('#recStart');
  await p.waitForSelector('#micSheet.show', { timeout: 5000 });
  const askTxt = await p.textContent('#micSheet');
  row(/this phone only/.test(askTxt) && /Nothing is uploaded/.test(askTxt), 'Record and listen: asks for the microphone the first time, saying takes stay on the phone', askTxt.replace(/\s+/g, ' ').slice(0, 80));
  await p.click('#micSheet button:has-text("Allow microphone")');
  await p.waitForSelector('#recCount', { timeout: 5000 });
  // when does the screen show 1, and when does recording start?
  // the screen counts 4, 3, 2, 1 a beat apart (90 bpm, 667 ms); recording must start on the 1, one beat after the 2
  const timing = await p.evaluate(() => new Promise(res => { let two = 0; const t = setInterval(() => { const c = document.getElementById('recCount'); if (!two && c && c.textContent === '2') two = performance.now(); if (LGRec.state().phase === 'rec') { clearInterval(t); res({ two, rec: performance.now() }); } }, 10); setTimeout(() => { clearInterval(t); res({ two, rec: 0 }); }, 6000); }));
  const clicks = await p.evaluate(() => window.__ct.sounds);
  row(clicks >= 4, 'Record and listen: counts in with 4 clicks', `${clicks} sounds`);
  const lag = timing.rec && timing.two ? Math.round(timing.rec - timing.two - 667) : null;
  row(lag !== null && Math.abs(lag) < 200, 'Record and listen: recording starts on the 1 of the count-in, with no tap', `recording ${lag} ms from the beat the screen shows 1`);
  // the take stops by itself 4 s after the notes end, is saved and plays back by itself
  await p.waitForFunction(() => LGRec.state().phase === 'idle' && LGRec.state().takes >= 1, null, { timeout: 25000 });
  const t1 = await p.evaluate(async () => (await LGRec.list())[0]);
  row(t1 && t1.secs >= 3 && t1.secs <= 8 && t1.bytes > 1000, 'Record and listen: the take stops by itself when the playing stops, and is saved', t1 ? `${t1.secs} s, ${t1.bytes} bytes, ${t1.mime}` : 'no take');
  const snd1 = t1 ? await takeSound(p, t1.id) : {};
  row(snd1.peak > 0.03 && snd1.note, 'Record and listen: the saved take holds the notes that were played (level and pitch)', JSON.stringify(snd1));
  await sleep(700);
  const auto = await p.evaluate(() => ({ playing: LGRec.state().playing, media: window.__ct.media }));
  row(!!auto.playing, 'Record and listen: the take plays back by itself', JSON.stringify(auto));
  const at = await p.evaluate(() => ([...document.querySelectorAll('audio')].find(x => x.src.startsWith('blob:')) || {}).currentTime);
  row(at > 0.3, 'Record and listen: the saved take is a playable sound (playback moves on)', `at ${at && at.toFixed(2)} s`);
  // Pause, then Play
  await p.click(`#recPlay_${t1.id}`); await sleep(300);
  const paused = await p.evaluate(() => LGRec.state().playing);
  await p.click(`#recPlay_${t1.id}`); await sleep(800);
  const playing = await p.evaluate(() => ({ id: LGRec.state().playing, t: ([...document.querySelectorAll('audio')].find(x => x.src.startsWith('blob:')) || {}).currentTime }));
  row(paused === null && playing.id === t1.id && playing.t > 0.2, 'Record and listen: Pause stops it, Play plays it from the start', `paused ${paused === null}, playing at ${playing.t && playing.t.toFixed(2)} s`);
  await p.click(`#recPlay_${t1.id}`); await sleep(200);
  // Keep
  await p.click('.rec-keep'); await sleep(400);
  const kept = await p.evaluate(async () => (await LGRec.list())[0].kept);
  row(kept === true && /Kept/.test(await p.textContent('.rec-keep')), 'Record and listen: Keep marks the take', String(kept));
  // a second take: no microphone question; leaving the screen while playing saves what was heard
  await p.click('#recStart'); await sleep(400);
  const asked2 = await p.isVisible('#micSheet.show');
  row(!asked2, 'Record and listen: the second take does not ask for the microphone again', asked2 ? 'asked again' : 'not asked');
  await p.waitForFunction(() => LGRec.state().phase === 'rec' && LGRec.state().heard, null, { timeout: 12000 });
  await sleep(800);
  await p.evaluate(() => switchTab('home')); await sleep(1500);
  const left = await p.evaluate(async () => ({ phase: LGRec.state().phase, n: (await LGRec.list()).length }));
  row(left.phase === 'idle' && left.n === 2, 'Record and listen: leaving the screen mid-take ends it and keeps what was played', JSON.stringify(left));
  await p.evaluate(() => switchTab('record')); await sleep(500);
  await p.evaluate(async () => { const l = await LGRec.list(); LGRec.stopPlayback(); }); 
  // remove the second take so the counts below start from the kept one
  await p.evaluate(async () => { const l = await LGRec.list(); const x = l.find(t => !t.kept); if (x) { await LGRec.remove(x.id); await LGRec.remove(x.id); } });
  await sleep(300);
  // the account changes while a take is recording: it stops and nothing is kept for either account
  await p.click('#recStart');
  await p.waitForFunction(() => LGRec.state().phase === 'rec', null, { timeout: 8000 });
  const mid = await p.evaluate(async () => { const me = sbUser; sbUser = { ...me, id: '00000000-0000-4000-8000-0000000000cc' }; await new Promise(r => setTimeout(r, 1600)); const st = LGRec.state(); const other = (await LGRec.list()).length; sbUser = me; await new Promise(r => setTimeout(r, 1300)); return { phase: st.phase, msg: st.msg, other, mine: (await LGRec.list()).length }; });
  row(mid.phase === 'idle' && /not kept/.test(mid.msg) && mid.other === 0 && mid.mine === 1, 'Record and listen: when the account changes mid-take, the take stops and is not kept', JSON.stringify(mid));
  // the cap of 20: 19 more takes, then one more replaces the oldest take not kept (the kept one stays)
  await p.evaluate(async () => { const b = new Uint8Array(64).buffer; for (let i = 0; i < 19; i++) await LGRec._save({ id: 'ct' + i, owner: sbUser.id, at: Date.now() - 1e6 + i, kind: 'any', label: null, song: null, from: 'tool', secs: 2, mime: 'audio/webm', bytes: 64, kept: false }, b); await LGRec.refresh(); });
  const r20 = await p.evaluate(async () => { const b = new Uint8Array(64).buffer; const r = await LGRec._save({ id: 'ct20', owner: sbUser.id, at: Date.now(), kind: 'any', label: null, song: null, from: 'tool', secs: 2, mime: 'audio/webm', bytes: 64, kept: false }, b); const l = await LGRec.list(); return { n: l.length, dropped: r.dropped.map(x => x.id), keptStays: l.some(x => x.kept) }; });
  row(r20.n === 20 && r20.dropped.join() === 'ct0' && r20.keptStays, 'Record and listen: at most 20 takes; a new one replaces the oldest take not kept', JSON.stringify(r20));
  // another account on the same phone sees none of these takes
  const other = await p.evaluate(async () => { const me = sbUser; sbUser = { ...me, id: '00000000-0000-4000-8000-0000000000aa' }; const n = (await LGRec.list()).length; sbUser = me; return n; });
  row(other === 0, 'Record and listen: another account on the same phone sees none of the takes', `${other} seen`);
  // another account signs in on this page with the list open: the list empties and the first account's takes can't be played or deleted
  const a1 = await p.evaluate(async () => (await LGRec.list()).map(x => x.id));
  const sw = await p.evaluate(async (ids) => { const me = sbUser; sbUser = { ...me, id: '00000000-0000-4000-8000-0000000000bb' }; await new Promise(r => setTimeout(r, 1300)); const shown = document.querySelectorAll('.rec-take').length; await LGRec.play(ids[0]); await new Promise(r => setTimeout(r, 300)); const played = LGRec.state().playing; await LGRec.remove(ids[0]); await LGRec.remove(ids[0]); sbUser = me; await LGRec.refresh(); return { shown, played, still: (await LGRec.list()).length }; }, a1);
  row(sw.shown === 0 && !sw.played && sw.still === a1.length, 'Record and listen: when another account signs in on the page, the list empties and the takes can\'t be played or deleted', JSON.stringify(sw));
  // with all 20 kept, Start says to delete one and keeps every take
  const allKept = await p.evaluate(async () => { const l = await LGRec.list(); for (const t of l) if (!t.kept) await LGRec.keep(t.id); await LGRec.refresh(); return (await LGRec.list()).filter(t => t.kept).length; });
  await p.click('#recStart'); await sleep(800);
  const fullMsg = (await p.textContent('#recBox'));
  const stillKept = await p.evaluate(async () => (await LGRec.list()).filter(t => t.kept).length);
  row(allKept === 20 && stillKept === 20 && /kept 20 takes/i.test(fullMsg) && await p.evaluate(() => LGRec.state().phase === 'idle'), 'Record and listen: with 20 takes kept, Start asks to delete one and no kept take is lost', `${stillKept} kept`);
  // Delete: two taps; Delete all: two taps
  await p.evaluate(() => LGRec.refresh()); await sleep(300);
  const del = p.locator('.rec-del').first();
  await del.click(); await sleep(150);
  const asks = await del.textContent();
  await del.click(); await sleep(500);
  const after = await p.evaluate(async () => (await LGRec.list()).length);
  row(/Tap again/.test(asks) && after === 19, 'Record and listen: Delete asks for a second tap, then removes the take from the phone', `"${asks}", ${after} left`);
  await p.evaluate(async () => { await LGRec._save({ id: 'ctOtherTab', owner: sbUser.id, at: Date.now(), kind: 'any', label: null, song: null, from: 'tool', secs: 2, mime: 'audio/webm', bytes: 64, kept: false }, new Uint8Array(64).buffer); });   // saved in another tab: not in this list
  await p.click('.rec-delall'); await sleep(150); await p.click('.rec-delall'); await sleep(600);
  const none = await p.evaluate(async () => (await LGRec.list()).length);
  const audioLeft = await p.evaluate(() => new Promise(r => { const q = indexedDB.open('lg_takes'); q.onsuccess = () => { const g = q.result.transaction('audio').objectStore('audio').count(); g.onsuccess = () => r(g.result); }; }));
  row(none === 0 && audioLeft === 0 && /No takes yet/.test(await p.textContent('#recBox')), 'Record and listen: Delete all removes every take, one saved in another tab too, and its sound', `${none} left, ${audioLeft} sounds left`);
  // play-along with Record on, in its own browser whose microphone plays notes on a loop (a song outlasts the file)
  const loopFile = wavFile('lg-f10-loop.wav', [['room', 1], ['notes', 4]]);
  const bl = await micBrowser(loopFile, true); b10.push(bl);
  const pl = await makeWorker({ b: bl }); allSigned.push(pl); cur10 = pl; watchSent(pl);
  {
  const p = pl;
  await fresh(p);
  // the take starts with the music, ends when it stops, labelled with the song
  await p.evaluate(() => { switchTab('songs'); openPlayAlong(encodeURIComponent(songKey(SONGS[0]))); }); await sleep(500);
  await p.click('.rec-pachip'); await sleep(150);
  await p.evaluate(() => { window.__paPlays = []; const f = window.paPlay; window.paPlay = function () { window.__paPlays.push(LGRec.state().phase); return f.apply(this, arguments); }; });
  await p.click('#paGo');
  await p.waitForSelector('#micSheet.show', { timeout: 5000 });
  await p.click('#micSheet button:has-text("Allow microphone")');
  await p.waitForFunction(() => pa.playing && LGRec.state().phase === 'rec', null, { timeout: 8000 });
  row(/Recording/.test(await p.textContent('#paTake')) && (await p.evaluate(() => window.__paPlays)).join() === 'rec', 'Play along with Record: asks for the microphone, then plays and records together', (await p.textContent('#paTake')).slice(0, 50));
  await sleep(6000);
  await p.click('#paGo');
  await p.waitForSelector('#paListen', { timeout: 8000 });
  const pt = await p.evaluate(async () => ({ t: (await LGRec.list())[0], song: pa.song.title }));
  row(pt.t && pt.t.label === pt.song && pt.t.from === 'playalong' && pt.t.secs >= 4, 'Play along with Record: Stop ends the take, saved under the song\'s name', pt.t ? `"${pt.t.label}", ${pt.t.secs} s` : 'no take');
  const sndP = pt.t ? await takeSound(p, pt.t.id) : {};
  row(sndP.peak > 0.03 && sndP.note, 'Play along with Record: the take holds the notes that were played', JSON.stringify(sndP));
  await p.click('#paListen'); await sleep(1500);
  const lb = await p.evaluate(() => { const a = [...document.querySelectorAll('audio')].find(x => x.src.startsWith('blob:')); return { playing: LGRec.state().playing, t: a ? a.currentTime : 0, paused: a ? a.paused : true }; });
  row(lb.playing === pt.t.id && !lb.paused && lb.t > 0.5, 'Play along with Record: Listen back plays that take (playback moves on)', `at ${lb.t.toFixed(2)} s`);
  await p.evaluate(() => { LGRec.stopPlayback(); });
  // a quick double tap, with the microphone already allowed: the music starts once, and only once the take is recording
  // the microphone is held 0.9 s as it starts (as on a slow phone), so the second tap lands while it starts
  await p.evaluate(() => { window.__paPlays = []; const o = LGMic.open; window.__micOpen2 = o; LGMic.open = async (...a) => { await new Promise(r => setTimeout(r, 900)); return o(...a); }; });
  await p.click('#paGo'); await sleep(150); await p.click('#paGo');
  await p.waitForFunction(() => pa.playing && LGRec.state().phase === 'rec', null, { timeout: 8000 });
  await p.evaluate(() => { LGMic.open = window.__micOpen2; });
  await sleep(600);
  const plays = await p.evaluate(() => window.__paPlays);
  row(plays.length === 1 && plays[0] === 'rec' && await p.evaluate(() => pa.playing), 'Play along with Record: a double tap starts the music once, after the take is recording', JSON.stringify(plays));
  await sleep(1500);   // a take under 1 s is not kept
  await p.click('#paGo'); await p.waitForSelector('#paListen', { timeout: 8000 });
  await p.evaluate(() => { LGRec.stopPlayback(); });
  // Record turned off while the microphone is starting: the music plays once, nothing is recorded
  const nOff = await p.evaluate(async () => (await LGRec.list()).length);
  await p.evaluate(() => { window.__paPlays = []; const o = LGMic.open; window.__micOpen = o; LGMic.open = async (...a) => { await new Promise(r => setTimeout(r, 900)); return o(...a); }; });
  await p.click('#paGo'); await sleep(150);
  await p.click('.rec-pachip'); await sleep(1600);
  const off = await p.evaluate(async () => ({ plays: window.__paPlays, playing: pa.playing, phase: LGRec.state().phase, on: LGRec.isOn() }));
  await p.click('#paGo'); await sleep(500);
  const offN = await p.evaluate(async () => (await LGRec.list()).length);
  await p.evaluate(() => { LGMic.open = window.__micOpen; });
  row(off.plays.length === 1 && off.playing && off.phase !== 'rec' && !off.on && offN === nOff, 'Play along with Record: turning Record off while the microphone starts plays the music once and records nothing', JSON.stringify({ ...off, newTakes: offN - nOff }));
  await p.click('.rec-pachip'); await sleep(150);   // Record back on for the next check
  // hands-free: the song map plays to its end and the take is saved, with no tap
  const nBefore = await p.evaluate(async () => (await LGRec.list()).length);
  const song = await p.evaluate(() => { const s = SONGS.slice().sort((a, b) => a.progression.split('-').length - b.progression.split('-').length)[0]; closePlayAlong(); openPlayAlong(encodeURIComponent(songKey(s))); paSpeed(140); return s.title; });
  await sleep(400);
  const recOn = await p.evaluate(() => LGRec.isOn() && pa.map);
  await p.click('#paGo');
  await p.waitForFunction(() => pa.playing && LGRec.state().phase === 'rec', null, { timeout: 8000 });
  await p.waitForFunction(() => !pa.playing, null, { timeout: 120000 });
  await p.waitForSelector('#paListen', { timeout: 8000 });
  const ended = await p.evaluate(async () => ({ n: (await LGRec.list()).length, t: (await LGRec.list())[0], status: document.getElementById('paStatus').textContent }));
  row(recOn && ended.n === nBefore + 1 && ended.t.label === song && /whole song/.test(ended.status), 'Play along with Record: the song plays to its end and the take is saved, with no tap', `"${ended.t && ended.t.label}", ${ended.t && ended.t.secs} s, ${ended.n - nBefore} new`);
  await p.evaluate(() => closePlayAlong());
  }
  // nothing left the browser: no sound, no large body
  const bad = sent.filter(x => x.audio || x.n > 4096);
  row(bad.length === 0, 'Record and listen: no sound and nothing large leaves the phone', bad.length ? JSON.stringify(bad.slice(0, 3)) : `${sent.length} small requests, none with sound`);
  // a kept take is still there after the app is opened again, and plays; once deleted it stays gone
  const bk = await micBrowser(playFile); b10.push(bk);
  const k = await makeWorker({ b: bk, keepTakes: true }); allSigned.push(k); cur10 = k;
  await fresh(k);
  await k.evaluate(() => switchTab('record')); await sleep(300);
  await k.click('#recStart');
  await k.waitForSelector('#micSheet.show', { timeout: 5000 });
  await k.click('#micSheet button:has-text("Allow microphone")');
  await k.waitForFunction(() => LGRec.state().phase === 'idle' && LGRec.state().takes >= 1, null, { timeout: 30000 });
  await k.evaluate(() => LGRec.stopPlayback());
  await k.click('.rec-keep'); await sleep(400);
  await fresh(k);
  await k.evaluate(() => switchTab('record')); await sleep(800);
  const back = await k.evaluate(async () => (await LGRec.list())[0]);
  if (back) { await k.click(`#recPlay_${back.id}`); await sleep(1200); }
  const kp = await k.evaluate(() => ({ playing: LGRec.state().playing, t: ([...document.querySelectorAll('audio')].find(x => x.src.startsWith('blob:')) || {}).currentTime }));
  const sndK = back ? await takeSound(k, back.id) : {};
  row(back && back.kept && kp.playing === back.id && kp.t > 0.3 && sndK.peak > 0.03 && sndK.note, 'Record and listen: a kept take is still there after the app is opened again, plays, and holds the notes', back ? `kept ${back.kept}, playing at ${kp.t && kp.t.toFixed(2)} s, ${JSON.stringify(sndK)}` : 'gone');
  if (back) { await k.click(`#recPlay_${back.id}`); await k.locator('.rec-del').first().click(); await sleep(150); await k.locator('.rec-del').first().click(); await sleep(500); }
  await fresh(k);
  await k.evaluate(() => switchTab('record')); await sleep(800);
  const gone = await k.evaluate(async () => { const l = await LGRec.list(); const d = await new Promise(r => { const q = indexedDB.open('lg_takes'); q.onsuccess = () => { const g = q.result.transaction('audio').objectStore('audio').count(); g.onsuccess = () => r(g.result); }; q.onerror = () => r(-1); }); return { n: l.length, audio: d }; });
  row(gone.n === 0 && gone.audio === 0, 'Record and listen: a deleted take and its sound are gone after the app is opened again', JSON.stringify(gone));
  // a microphone that hears nothing keeps nothing
  const bq = await micBrowser(quietFile); b10.push(bq);
  const q = await makeWorker({ b: bq }); allSigned.push(q); cur10 = q;
  await fresh(q);
  await q.evaluate(() => switchTab('record')); await sleep(300);
  await q.click('#recStart');
  await q.waitForSelector('#micSheet.show', { timeout: 5000 });
  await q.click('#micSheet button:has-text("Allow microphone")');
  await q.waitForFunction(() => LGRec.state().phase === 'idle' && /Nothing was heard/.test(LGRec.state().msg), null, { timeout: 30000 });
  const qn = await q.evaluate(async () => (await LGRec.list()).length);
  row(qn === 0, 'Record and listen: when only count-in clicks and the room are heard, it stops after 20 s and keeps nothing', `${qn} takes; "${(await q.textContent('#recMsg')).slice(0, 50)}"`);
} catch (e) {
  let st = ''; try { st = JSON.stringify(await cur10.evaluate(() => ({ rec: LGRec.state(), pa: typeof pa !== 'undefined' ? { open: pa.open, playing: pa.playing } : null, take: (document.getElementById('paTake') || {}).textContent, msg: (document.getElementById('recMsg') || {}).textContent }))); } catch (_) {}
  row(false, 'Record and listen checks', String(e.message || e).split('\n')[0] + (st ? ' | state: ' + st.slice(0, 400) : ''));
}
for (const b of b10) await b.close().catch(() => {});

// ---------- 11. send a take to a teacher (F11) ----------
// The paid teacher review on a take. The test answers the app's n8n calls itself (nothing reaches n8n,
// GHL or storage): first no review paid, then one paid. It checks the take is uploaded only after the
// payment, the ticked yes and Send, in that order; that the sheet says where the take goes and for how
// long; that Pay opens the $47 checkout; and that the take shows as sent, after a reload too.
if (process.env.CT_PROGRESS) console.error('[section 11: teacher review]', Math.round((Date.now() - t0) / 1000), 's');
let cur11 = null;
try {
  const p = await makeWorker({ keepTakes: true }); allSigned.push(p); cur11 = p;   // keeps the take over the reload below
  const rv = { paid: 0, reviews: [], calls: [], uploads: [] };
  await p.route(/n8n\.srv895579\.hstgr\.cloud\/webhook\/lea112-teacher-review-8c2f5a17/, async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' } });
    const ct = req.headers()['content-type'] || '', auth = req.headers()['authorization'] || '';
    const cors = { 'access-control-allow-origin': '*' };
    if (/multipart/.test(ct)) {
      while (rv.holdUp) await sleep(100);
      if (rv.answerNotOk) { rv.notOk = (rv.notOk || 0) + 1; return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'storage' }) }); }
      const body = (req.postDataBuffer() || Buffer.alloc(0)).toString('latin1');
      const field = n => { const m = body.match(new RegExp('name="' + n + '"\\r\\n\\r\\n([^\\r]*)')); return m ? m[1] : null; };
      const file = body.match(/name="take"; filename="([^"]+)"\r\nContent-Type: ([^\r]+)\r\n\r\n/);
      const up = { action: field('action'), consent: field('consent'), take_id: field('take_id'), note: field('note'), file: file ? file[1] : null, type: file ? file[2] : null, bytes: (req.postDataBuffer() || []).length, bearer: /^Bearer .{20,}/.test(auth), paidAtUpload: rv.paid };
      rv.uploads.push(up);
      if (rv.paid < 1) return route.fulfill({ status: 402, headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'no_paid_review' }) });
      rv.paid--; rv.reviews.push({ take_id: up.take_id, status: 'sent', sent_at: new Date().toISOString(), delivered_at: null });
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, sent: true, review: rv.reviews.at(-1) }) });
    }
    let j = {}; try { j = JSON.parse(req.postData() || '{}'); } catch (_) {}
    while (rv.hold) await sleep(100);
    rv.calls.push({ action: j.action, bearer: /^Bearer .{20,}/.test(auth) });
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, paid: rv.paid, reviews: rv.reviews, test: true }) });
  });
  await fresh(p);
  // a take on this phone, as F10 saves it (a short real sound, so the upload carries one)
  const takeId = 'ct-f11-take-1';
  const seedTake = (id, n) => p.evaluate(async ({ id, owner, n }) => {
    const ac = new OfflineAudioContext(1, 48000, 48000), o = ac.createOscillator(); o.connect(ac.destination); o.start(); const ab = await ac.startRendering();
    const d = ab.getChannelData(0), buf = new ArrayBuffer(44 + d.length * 2), v = new DataView(buf);
    const w = (o2, s) => [...s].forEach((c, i) => v.setUint8(o2 + i, c.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + d.length * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 48000, true); v.setUint32(28, 96000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, d.length * 2, true);
    d.forEach((x, i) => v.setInt16(44 + i * 2, Math.round(x * 20000), true));
    await new Promise((res, rej) => { const q = indexedDB.open('lg_takes', 1); q.onupgradeneeded = () => { const db = q.result; db.createObjectStore('meta', { keyPath: 'id' }); db.createObjectStore('audio'); };
      q.onsuccess = () => { const t = q.result.transaction(['meta', 'audio'], 'readwrite'); t.objectStore('meta').put({ id, owner, at: Date.now() + n, kind: 'tool', label: 'Click test take ' + n, song: null, from: 'tool', secs: 1, mime: 'audio/wav', bytes: buf.byteLength, kept: false, n }); t.objectStore('audio').put(buf, id); t.oncomplete = () => { q.result.close(); res(); }; t.onerror = () => rej(t.error); }; q.onerror = () => rej(q.error); });
  }, { id, owner: BUYER.id, n });
  await seedTake(takeId, 1);
  await p.evaluate(() => switchTab('record')); await sleep(800);
  const chip0 = await p.locator('.rv-chip').first().textContent().catch(() => null);
  row(chip0 === 'Send to a teacher', 'Teacher review: each take has "Send to a teacher"', String(chip0));
  row(rv.calls.length >= 1 && rv.calls.every(c => c.action === 'status' && c.bearer), 'Teacher review: opening the takes asks n8n only what is paid and sent, signed in', JSON.stringify(rv.calls.slice(0, 2)));
  // the sheet shows no Pay and no Send until this account's status has just been read
  rv.hold = true;
  await p.click('.rv-chip'); await sleep(400);
  const wait0 = await p.evaluate(() => ({ txt: document.getElementById('siBody').innerText, pay: !!document.getElementById('rvPay'), send: !!document.getElementById('rvSend') }));
  rv.hold = false; await sleep(1500);
  row(/Checking your account/.test(wait0.txt) && !wait0.pay && !wait0.send, 'Teacher review: while the account is being checked the sheet shows neither Pay nor Send', wait0.txt.replace(/\s+/g, ' ').slice(0, 90));
  // not paid: the price, what it is, where the take goes and for how long, and the $47 checkout
  const pay = await p.evaluate(() => { const b = document.getElementById('siBody'); const a = document.getElementById('rvPay'); return { txt: b.innerText.replace(/\s+/g, ' '), href: a && a.getAttribute('href'), target: a && a.target }; });
  const cfg = await p.evaluate(() => LGReview.cfg);
  row(/\$47/.test(pay.txt) && !/US\$/.test(pay.txt) && /Charged in US dollars/.test(pay.txt), 'Teacher review: not paid yet, the sheet shows the price ($47, charged in US dollars)', pay.txt.slice(0, 90));
  row(/No recording is uploaded until you have paid, ticked the yes box and tapped Send/.test(pay.txt) && /private storage/.test(pay.txt) && /deleted as soon as your feedback is sent/.test(pay.txt) && /after 30 days at the latest/.test(pay.txt), 'Teacher review: the sheet says where the take is stored, for how long, and that it is deleted after the review', (pay.txt.match(/Where your take goes.{0,200}/) || [''])[0]);
  const me = await p.evaluate(() => (sbUser && sbUser.email) || '');
  row(pay.href && me && pay.href === cfg.checkout + '?email=' + encodeURIComponent(me) && pay.target === '_blank', 'Teacher review: Pay $47 opens the checkout in a new tab with the app email filled in', `${pay.href} (${pay.target})`);
  row(rv.uploads.length === 0, 'Teacher review: nothing is uploaded before paying', `${rv.uploads.length} uploads`);
  // "I've paid" with no payment found: says so and stays
  await p.click('#rvCheck'); await sleep(600);
  const notYet = await p.evaluate(() => ({ msg: document.getElementById('rvMsg').textContent, send: !!document.getElementById('rvSend') }));
  row(!notYet.send && /haven't found a payment/.test(notYet.msg), 'Teacher review: "I\'ve paid" before paying says no payment was found, and offers no Send', notYet.msg.slice(0, 80));
  // paid: the send step, Send off until the yes is ticked
  rv.paid = 1;
  await p.click('#rvCheck'); await p.waitForSelector('#rvSend', { timeout: 5000 });
  const off0 = await p.isDisabled('#rvSend');
  await p.check('#rvYes'); const on1 = !(await p.isDisabled('#rvSend'));
  await p.uncheck('#rvYes'); const off2 = await p.isDisabled('#rvSend');
  row(off0 && on1 && off2, 'Teacher review: once paid, Send stays off until the yes box is ticked (and goes off again when unticked)', `before ${off0 ? 'off' : 'ON'}, ticked ${on1 ? 'on' : 'OFF'}, unticked ${off2 ? 'off' : 'ON'}`);
  row(rv.uploads.length === 0, 'Teacher review: paid but not ticked and sent: still nothing uploaded', `${rv.uploads.length} uploads`);
  // a tap on Send with the box unticked does nothing (the button is off; called directly it checks the box itself)
  await p.evaluate(() => LGReview.send()); await sleep(300);
  row(rv.uploads.length === 0, 'Teacher review: Send without the ticked yes uploads nothing', `${rv.uploads.length} uploads`);
  await p.fill('#rvNote', 'Click test: my chord changes'); await p.check('#rvYes'); await p.click('#rvSend');
  await p.waitForFunction(() => /Your take is with a teacher/.test(document.getElementById('siBody').innerText), null, { timeout: 10000 });
  const u = rv.uploads[0] || {};
  row(rv.uploads.length === 1 && u.action === 'send' && u.consent === 'yes' && u.take_id === takeId && u.bearer && u.paidAtUpload === 1 && u.bytes > 50000 && u.file === 'take.wav' && u.type === 'audio/wav', 'Teacher review: Send uploads this one take once, with the yes, signed in, after the payment', JSON.stringify({ ...u, note: undefined }));
  row(u.note === 'Click test: my chord changes', 'Teacher review: the note goes with the take', String(u.note));
  const done = await p.evaluate(() => document.getElementById('siBody').innerText.replace(/\s+/g, ' '));
  row(/feedback video/.test(done) && /deleted from our storage once your feedback is sent/.test(done), 'Teacher review: after sending, the sheet says a teacher has it and when it is deleted', done.slice(0, 90));
  await p.evaluate(() => closeSignin()); await sleep(400);
  const chip1 = await p.locator('#recBox .rv-sent').first().textContent().catch(() => null);
  row(chip1 === 'Sent to a teacher' && !(await p.locator('#recBox .rv-chip').count()), 'Teacher review: the take now shows "Sent to a teacher"', String(chip1));
  // a second take, with the paid review already used elsewhere: the app shows Send from its last answer,
  // but asks again just before uploading, and no audio leaves the phone
  await seedTake('ct-f11-take-2', 2); await seedTake('ct-f11-take-3', 3);
  await p.evaluate(() => LGRec.render()); await sleep(500);
  rv.paid = 1; await p.evaluate(() => LGReview.open('ct-f11-take-2')); await p.waitForSelector('#rvSend', { timeout: 5000 });
  rv.paid = 0; const up0 = rv.uploads.length;
  await p.check('#rvYes'); await p.click('#rvSend'); await sleep(1200);
  const stale = await p.evaluate(() => document.getElementById('siBody').innerText.replace(/\s+/g, ' '));
  row(rv.uploads.length === up0 && /couldn't find an unused paid review/.test(stale), 'Teacher review: a review used up in another tab or phone stops Send before any audio is uploaded', `${rv.uploads.length - up0} uploads; ${stale.slice(0, 80)}`);
  // one upload at a time: while take 2 is sending, take 3 can't take over the sheet, and take 2 alone is marked sent
  rv.paid = 1; await p.evaluate(() => LGReview.open('ct-f11-take-2')); await p.waitForSelector('#rvSend', { timeout: 5000 });
  rv.holdUp = true; await p.check('#rvYes'); await p.click('#rvSend'); await sleep(600);
  await p.evaluate(() => LGReview.open('ct-f11-take-3')); await sleep(500);
  const during = await p.evaluate(() => ({ take: LGReview._state().take.id, txt: document.getElementById('siBody').innerText.replace(/\s+/g, ' ') }));
  rv.holdUp = false;
  await p.waitForFunction(() => /Your take is with a teacher/.test(document.getElementById('siBody').innerText), null, { timeout: 10000 });
  const after = await p.evaluate(() => ({ txt: document.getElementById('siBody').innerText, sent: Object.keys(JSON.parse(localStorage.getItem('lg_rv_sent:' + sbUser.id) || '{}')) }));
  row(during.take === 'ct-f11-take-2' && /Sending your take/.test(during.txt) && /Click test take 2/.test(after.txt) && after.sent.includes('ct-f11-take-2') && !after.sent.includes('ct-f11-take-3'), 'Teacher review: while one take is sending another can\'t open, and only the sent take is marked sent', JSON.stringify({ during: during.take, sent: after.sent }));
  // n8n answers without its explicit yes: the take is not marked sent and the player is told it didn't send
  await seedTake('ct-f11-take-4', 4); await p.evaluate(() => LGRec.render()); await sleep(300);
  rv.paid = 1; rv.answerNotOk = true;
  await p.evaluate(() => LGReview.open('ct-f11-take-4')); await p.waitForSelector('#rvSend', { timeout: 5000 });
  await p.check('#rvYes'); await p.click('#rvSend'); await sleep(1200); rv.answerNotOk = false;
  const notOk = await p.evaluate(() => ({ txt: document.getElementById('siBody').innerText.replace(/\s+/g, ' '), sent: Object.keys(JSON.parse(localStorage.getItem('lg_rv_sent:' + sbUser.id) || '{}')) }));
  // the app logs that answer as a fault, as it should; it was made here on purpose, so it is taken off the run's error log
  const expectedAt = p.__errs.findIndex(x => /review: send/.test(x) && /send not confirmed/.test(x)); if (expectedAt >= 0) p.__errs.splice(expectedAt, 1);
  row(expectedAt >= 0 && rv.notOk === 1 && !notOk.sent.includes('ct-f11-take-4') && /didn't send/.test(notOk.txt) && /Send my take/.test(notOk.txt), 'Teacher review: an answer without n8n\'s yes leaves the take unsent and says so', `${notOk.sent.join(', ')}; ${(notOk.txt.match(/Your take didn't send[^.]*\./) || [''])[0]}`);
  // already sent from another phone after this sheet opened: Send shows the done sheet and marks it, with no second upload
  const upA = rv.uploads.length;
  rv.paid = 1; await p.evaluate(() => LGReview.open('ct-f11-take-3')); await p.waitForSelector('#rvSend', { timeout: 5000 });
  rv.reviews.push({ take_id: 'ct-f11-take-3', status: 'sent', sent_at: new Date().toISOString(), delivered_at: null });
  await p.check('#rvYes'); await p.click('#rvSend');
  await p.waitForFunction(() => /Your take is with a teacher/.test(document.getElementById('siBody').innerText) && /Click test take 3/.test(document.getElementById('siBody').innerText), null, { timeout: 8000 });
  const sentNow = await p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('lg_rv_sent:' + sbUser.id) || '{}')));
  row(rv.uploads.length === upA && sentNow.includes('ct-f11-take-3'), 'Teacher review: a take already sent from another phone shows as sent, with no second upload', `${rv.uploads.length - upA} uploads; sent: ${sentNow.join(', ')}`);
  await p.evaluate(() => closeSignin()); await sleep(300);
  // the phone switches account while an upload is on its way: n8n's yes is kept with the account that sent it,
  // and the sheet closes, so the new account sees nothing of that take
  await seedTake('ct-f11-take-5', 5); await p.evaluate(() => LGRec.render()); await sleep(300);
  rv.paid = 1; await p.evaluate(() => LGReview.open('ct-f11-take-5')); await p.waitForSelector('#rvSend', { timeout: 5000 });
  rv.holdUp = true; await p.check('#rvYes'); await p.click('#rvSend'); await sleep(600);
  await p.evaluate(() => { window.__ctRealUser = sbUser; sbUser = Object.assign({}, sbUser, { id: 'ct-other-account', email: 'other@example.com' }); });
  rv.holdUp = false; await sleep(1500);
  const sw = await p.evaluate(() => { const r = { mine: Object.keys(JSON.parse(localStorage.getItem('lg_rv_sent:' + window.__ctRealUser.id) || '{}')), other: localStorage.getItem('lg_rv_sent:ct-other-account'), open: document.getElementById('loginGate').style.display !== 'none' && !!document.querySelector('#siBody .rv-sheet') }; sbUser = window.__ctRealUser; return r; });
  row(sw.mine.includes('ct-f11-take-5') && !sw.other && !sw.open, 'Teacher review: an account switch during the upload keeps the sent take with the account that sent it and closes the sheet', JSON.stringify(sw));
  await p.evaluate(() => LGRec.render()); await sleep(300);
  // opened again: still sent, and its sheet offers no second upload
  await fresh(p); await p.evaluate(() => switchTab('record')); await sleep(900);
  const chip2 = await p.locator('#recBox .rv-sent').first().textContent().catch(() => null);
  row(chip2 === 'Sent to a teacher' && (await p.locator('#recBox .rv-sent').count()) === 4, 'Teacher review: after the app is opened again the take still shows as sent', String(chip2));
  row(rv.uploads.length === 3 && rv.uploads[1].take_id === 'ct-f11-take-2' && rv.uploads[2].take_id === 'ct-f11-take-5', 'Teacher review: three uploads in the whole section, each for its own take', `${rv.uploads.length} uploads: ${rv.uploads.map(x => x.take_id).join(', ')}`);
} catch (e) {
  let st = ''; try { st = JSON.stringify(await cur11.evaluate(() => ({ rv: LGReview._state(), sheet: (document.getElementById('siBody') || {}).innerText }))); } catch (_) {}
  row(false, 'Teacher review checks', String(e.message || e).split('\n')[0] + (st ? ' | state: ' + st.slice(0, 400) : ''));
}

// ---------- 12. milestones, the weekly goal and points (F14) ----------
// Two phones signed in to one account, with the account's practice log, milestones and settings answered here as
// the database answers them (public.milestones, public.player_settings, the practice_points_before function). The
// log holds 12 minutes on each of the last 7 days. The first phone earns and shows the milestones once; a reload
// is a new phone (the test clears the device), so it must show them earned without a second pop-up. Points stay
// hidden until switched on, then match the rule (1 a minute, 25 a milestone); the weekly goal changes and holds.
if (process.env.CT_PROGRESS) console.error('[section 12: milestones]', Math.round((Date.now() - t0) / 1000), 's');
try {
  const p = pages[1] || page;
  const J = (r, s, b) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
  const one = r => /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || '');
  const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const log = []; for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); log.push({ id: '00000000-0000-4000-8000-0000000014' + String(i).padStart(2, '0'), day: ymd(d), kind: 'timer', seconds: 720, routine_day: null }); }
  let ms = [], set = null, setWrites = [];
  await p.route(/\/rest\/v1\/practice_log/, r => { if (r.request().method() !== 'GET') { held++; return J(r, 201, []); } return J(r, 200, log); });
  await p.route(/\/rest\/v1\/rpc\/practice_points_before/, r => J(r, 200, [{ minutes: 0, plan_days: [] }]));
  await p.route(/\/rest\/v1\/milestones/, r => {
    const q = r.request(), m = q.method(), u = new URL(q.url());
    if (m === 'GET') return J(r, 200, ms.map(x => ({ code: x.code, earned_on: x.earned_on, shown_at: x.shown_at })));
    held++;
    if (m === 'POST') { let b = []; try { b = [].concat(JSON.parse(q.postData() || '[]')); } catch (_) {} b.forEach(x => { if (!ms.some(y => y.code === x.code)) ms.push({ code: x.code, earned_on: x.earned_on, shown_at: x.shown_at || null }); }); return J(r, 201, []); }
    if (m === 'PATCH') { const codes = ((u.searchParams.get('code') || '').match(/^in\.\((.*)\)$/) || [, ''])[1].split(',').map(s => s.replace(/"/g, '')); let b = {}; try { b = JSON.parse(q.postData() || '{}'); } catch (_) {} ms.forEach(x => { if (codes.includes(x.code) && !x.shown_at) x.shown_at = b.shown_at; }); return J(r, 204, null); }
    return J(r, 405, {});
  });
  await p.route(/\/rest\/v1\/player_settings/, r => {
    if (/usage_data/.test(r.request().url())) return r.fallback(); // the usage question: answered as everywhere else
    const q = r.request();
    if (q.method() === 'GET') return one(r) ? J(r, 200, set) : J(r, 200, set ? [set] : []);
    held++; let b = {}; try { b = JSON.parse(q.postData() || '{}'); } catch (_) {} b = Array.isArray(b) ? b[0] : b; setWrites.push(b); set = { weekly_goal_min: 70, show_points: false, ...(set || {}), ...b }; return J(r, 201, []);
  });
  const popUp = () => p.evaluate(() => { const e = document.getElementById('msPop'); return e ? e.textContent : ''; });
  // the first phone
  await fresh(p);
  await p.waitForFunction(() => document.getElementById('msPop'), null, { timeout: 15000 }).catch(() => {});
  const pop1 = await popUp();
  await sleep(2500);   // the shown mark goes to the account
  const codes = ms.map(x => x.code).sort();
  const want = ['first', 'h1', 'streak3', 'streak7'];
  row(want.every(c => codes.includes(c)), 'Milestones: 12 minutes on 7 days in a row earns first practice, 3 and 7 day streaks and 1 hour, saved to the account', codes.join(', ') || 'none saved');
  row(/new milestones/.test(pop1) && !!(await p.$('#msPop button:has-text("See your milestones")')), 'Milestones: one pop-up names the new milestones, with See your milestones and Close', pop1.slice(0, 120) || 'no pop-up');
  row(ms.length > 0 && ms.every(x => x.shown_at), 'Milestones: each one is marked shown on the account once the pop-up appears', ms.map(x => x.code + (x.shown_at ? ' shown' : ' not shown')).join(', '));
  await p.click('#msPop button:has-text("See your milestones")'); await sleep(500);
  const tab = await p.evaluate(() => { const t = document.getElementById('t-ready'); return t && getComputedStyle(t).display !== 'none'; });
  const list = await p.evaluate(() => { const b = document.getElementById('msBox'); return b ? { head: b.querySelector('.ms-head span').textContent, earned: [...b.querySelectorAll('.ms-bd:not(.lock)')].map(x => x.dataset.ms), locked: b.querySelectorAll('.ms-bd.lock').length, toGo: (b.querySelector('[data-ms="streak30"] small') || {}).textContent } : null; });
  row(tab && list && list.earned.length === ms.length && list.locked === 17 - ms.length && !(await p.$('#msPop')), 'Milestones: See your milestones opens Progress with the list, earned and still to come', list ? `${list.head}; earned ${list.earned.join(', ')}; 30 day streak: ${list.toGo}` : 'no list');
  // points: hidden until switched on
  await p.evaluate(() => switchTab('home')); await sleep(300);
  const ptsOff = !(await p.$('#msPts'));
  await p.click('#msGoal .ms-change'); await p.waitForSelector('#msPtsSw', { timeout: 5000 });
  const swOff = await p.getAttribute('#msPtsSw', 'aria-checked');
  await p.click('#msPtsSw'); await p.click('#msSaveBtn'); await sleep(1500);
  const pts = await p.evaluate(() => { const e = document.querySelector('#msPts b'); return e ? Number(e.textContent.replace(/,/g, '')) : null; });
  const wantPts = 84 + 25 * ms.length;
  row(ptsOff && swOff === 'false' && pts === wantPts && setWrites.some(b => b.show_points === true), 'Points: hidden to start; Show my points on shows 84 for 84 minutes plus 25 for each milestone, and saves to the account', `hidden first ${ptsOff}, switch ${swOff}, then ${pts} (rule says ${wantPts})`);
  // the weekly goal: 70 to start, + twice is 90, held on the account
  const ring0 = await p.getAttribute('#msGoal .ms-ring', 'aria-label');
  await p.click('#msGoal .ms-change'); await p.waitForSelector('#msGoalOut', { timeout: 5000 });
  await p.click('button[aria-label="10 minutes more"]'); await p.click('button[aria-label="10 minutes more"]');
  const out = await p.textContent('#msGoalOut');
  await p.click('#msSaveBtn'); await sleep(1500);
  const ring1 = await p.getAttribute('#msGoal .ms-ring', 'aria-label');
  row(/of 70 minutes/.test(ring0) && /90/.test(out) && /of 90 minutes/.test(ring1) && setWrites.some(b => b.weekly_goal_min === 90), 'Weekly goal: starts at 70 minutes, + twice makes 90 and the Home ring follows, saved to the account', `${ring0} -> ${ring1}`);
  // the lowest goal is 30: − stops there
  await p.click('#msGoal .ms-change'); await p.waitForSelector('#msGoalOut');
  for (let i = 0; i < 8; i++) { const b = await p.$('button[aria-label="10 minutes less"]:not([disabled])'); if (!b) break; await b.click(); }
  const low = await p.textContent('#msGoalOut'), lowOff = await p.$('button[aria-label="10 minutes less"][disabled]');
  await p.click('.gate button:has-text("Back to the app")'); await sleep(300);
  const ring2 = await p.getAttribute('#msGoal .ms-ring', 'aria-label');
  row(/30/.test(low) && !!lowOff && /of 90 minutes/.test(ring2), 'Weekly goal: the lowest is 30 minutes, and Back leaves the saved goal as it was', `${low.trim()}, minus ${lowOff ? 'off' : 'on'}; ring ${ring2}`);
  // the second phone: the same account on a fresh device
  await fresh(p); await sleep(3000);
  const pop2 = await popUp();
  await p.evaluate(() => switchTab('ready')); await sleep(300);
  const earned2 = await p.evaluate(() => [...document.querySelectorAll('#msBox .ms-bd:not(.lock)')].map(x => x.dataset.ms));
  await p.evaluate(() => switchTab('home')); await sleep(300);
  const ring3 = await p.getAttribute('#msGoal .ms-ring', 'aria-label'), pts3 = await p.evaluate(() => { const e = document.querySelector('#msPts b'); return e ? Number(e.textContent.replace(/,/g, '')) : null; });
  row(!pop2 && earned2.length === ms.length, 'Milestones: a second phone on the account shows them earned and does not pop them up again', `pop-up ${pop2 ? 'shown' : 'none'}; earned ${earned2.join(', ')}`);
  row(/of 90 minutes/.test(ring3) && pts3 === wantPts, 'Weekly goal and points: the second phone shows the 90 minute goal and the same points', `${ring3}; points ${pts3}`);
  for (const re of [/\/rest\/v1\/practice_log/, /\/rest\/v1\/rpc\/practice_points_before/, /\/rest\/v1\/milestones/, /\/rest\/v1\/player_settings/]) await p.unroute(re);
} catch (e) { row(false, 'Milestones checks', String(e.message || e).split('\n')[0]); }

// ---------- 13. the weekly practice board (F15) ----------
// A signed-in player, with the board answered here as public.practice_board() answers it: only joined players, by the
// name they picked, with their minutes and days. Two other players have joined (one under a nickname); a third has
// not, so never shows. The player's own board choice is answered as public.player_settings holds it. The player joins
// under a nickname (a rude one is refused first), shows on the board, then leaves and is off it on the next read.
// Nothing is written to Supabase.
if (process.env.CT_PROGRESS) console.error('[section 13: weekly board]', Math.round((Date.now() - t0) / 1000), 's');
try {
  const p = pages[1] || page;
  const J = (r, s, b) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
  const one = r => /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || '');
  let set = null; const writes = []; let reads = 0;
  const others = [{ name: 'Strum King', minutes: 120, days: 3 }, { name: 'Anna S.', minutes: 50, days: 2 }];   // Cara has not joined
  const mineName = () => set && set.on_board ? (set.board_name_style === 'nickname' ? set.nickname : 'Test') : null;
  await p.route(/\/rest\/v1\/rpc\/practice_board/, r => {
    reads++;
    const all = others.map(x => ({ ...x, me: false }));
    if (mineName()) all.push({ name: mineName(), minutes: 64, days: 4, me: true });
    all.sort((a, b) => b.minutes - a.minutes || b.days - a.days);
    return J(r, 200, all.map((x, i) => ({ place: i + 1, ...x, players: all.length })));
  });
  await p.route(/\/rest\/v1\/player_settings/, r => {
    const q = r.request();
    if (q.method() === 'GET') return one(r) ? J(r, 200, set) : J(r, 200, set ? [set] : []);
    held++; let b = {}; try { b = JSON.parse(q.postData() || '{}'); } catch (_) {} b = Array.isArray(b) ? b[0] : b; writes.push(b); set = { ...(set || {}), ...b }; return J(r, 201, []);
  });
  const names = () => p.evaluate(() => [...document.querySelectorAll('#bdCard .bd-row')].map(x => x.querySelector('.bd-nm').textContent + '|' + x.querySelector('.bd-mn').textContent + (x.classList.contains('me') ? '|me' : '')));
  await fresh(p);
  await p.evaluate(() => switchTab('ready'));
  await p.waitForSelector('#bdCard .bd-row', { timeout: 10000 });
  const n0 = await names(), btn0 = await p.textContent('#bdOpenBtn');
  row(n0.length === 2 && /Strum King\|120 min/.test(n0[0]) && /Anna S\.\|50 min/.test(n0[1]) && !n0.some(x => /Cara/.test(x)) && /Join the weekly board/.test(btn0),
    'Weekly board: Progress shows the two joined players by their chosen names, most minutes first; the one not joined never shows', n0.join(', '));
  await p.click('#bdOpenBtn'); await p.waitForSelector('#bdJoinSw', { timeout: 5000 });
  const sw0 = await p.getAttribute('#bdJoinSw', 'aria-checked');
  await p.click('#bdJoinSw'); await p.waitForSelector('input[name="bdStyle"]', { timeout: 5000 });
  const def = await p.evaluate(() => { const c = document.querySelector('input[name="bdStyle"]:checked'); return c && c.value; }), shown0 = await p.textContent('#bdShown');
  row(sw0 === 'false' && def === 'first' && /Test/.test(shown0), 'Weekly board: Join is off to start; switched on, the name pick starts at first name only', `switch ${sw0}, pick ${def}, "${shown0.trim()}"`);
  await p.click('input[name="bdStyle"][value="nickname"]'); await p.waitForSelector('#bdNick');
  await p.fill('#bdNick', 'F4ck Face'); await p.click('#bdSaveBtn'); await sleep(300);
  const err = await p.textContent('#bdErr');
  row(/can't be used/.test(err) && writes.length === 0, 'Weekly board: a rude nickname is refused before anything is saved', `"${err.trim()}", ${writes.length} saves`);
  await p.fill('#bdNick', 'Picker Pete'); await p.click('#bdSaveBtn'); await sleep(1500);
  const w1 = writes[writes.length - 1] || {};
  const n1 = await names();
  row(w1.on_board === true && w1.board_name_style === 'nickname' && w1.nickname === 'Picker Pete' && !!w1.time_zone && n1.some(x => x === 'Picker Pete you|64 min|me'),
    'Weekly board: joining under a nickname saves it with the time zone, and the player shows on the board as "Picker Pete"', `${JSON.stringify(w1)}; ${n1.join(', ')}`);
  const btn1 = await p.textContent('#bdOpenBtn');
  await p.click('#bdOpenBtn'); await p.waitForSelector('#bdJoinSw');
  const sw1 = await p.getAttribute('#bdJoinSw', 'aria-checked');
  const before = reads;
  await p.click('#bdJoinSw'); await p.click('#bdSaveBtn'); await sleep(1500);
  const w2 = writes[writes.length - 1] || {}, n2 = await names();
  row(/Board settings/.test(btn1) && sw1 === 'true' && w2.on_board === false && reads > before && !n2.some(x => /Picker|me/.test(x)),
    'Weekly board: leaving saves at once and the board read straight after no longer has the player', `${JSON.stringify({ on_board: w2.on_board })}; ${n2.join(', ')}`);
  // the account screen opens the same settings
  await p.click('[aria-label="Your account"]'); await p.waitForSelector('.gate button:has-text("Weekly practice board")', { timeout: 5000 });
  await p.click('.gate button:has-text("Weekly practice board")'); await p.waitForSelector('#bdJoinSw', { timeout: 5000 });
  const sw2 = await p.getAttribute('#bdJoinSw', 'aria-checked');
  await p.click('.gate button:has-text("Back to the app")'); await sleep(300);
  row(sw2 === 'false', 'Weekly board: the account screen opens the board settings, showing the player off the board', `switch ${sw2}`);
  // another screen takes the place of the settings while they are still loading: they stay closed, and nothing is left over
  const took = await p.evaluate(async () => {
    bdOpenSettings(); showSignin('account'); await bd.p; await new Promise(r => setTimeout(r, 300));
    const o = { screen: document.getElementById('loginGate').dataset.screen, draft: !!bdDraft }; closeSignin(); return o;
  });
  row(took.screen === 'account' && !took.draft, 'Weekly board: settings replaced by another screen while loading do not open again by themselves', JSON.stringify(took));
  // the same once they have loaded, and when a save fails after another screen has taken their place
  const later = await p.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), screen = () => document.getElementById('loginGate').dataset.screen, o = {};
    bdOpenSettings(); await bd.p; await wait(300); o.loaded = !!(bdDraft && bdDraft.ready);
    showSignin('account'); o.open = bdSettingsOpen(); o.draft = !!bdDraft;
    bdOpenSettings(); await bd.p; await wait(300);
    const from = sb.from, log = LGOps.logError; o.logged = 0; LGOps.logError = () => { o.logged++; };   // the made-up failure stays out of the app's error log
    sb.from = () => ({ upsert: async () => { await wait(300); return { error: { message: 'test: no connection' } }; } });
    try { const s = bdSave(); showSignin('account'); await s; } finally { sb.from = from; LGOps.logError = log; }
    o.afterFail = screen(); o.draftAfterFail = !!bdDraft; closeSignin(); return o;
  });
  row(later.loaded && !later.open && !later.draft && later.afterFail === 'account' && !later.draftAfterFail && later.logged === 1, 'Weekly board: settings replaced after loading, or during a save that fails, leave the other screen alone', JSON.stringify(later));
  for (const re of [/\/rest\/v1\/rpc\/practice_board/, /\/rest\/v1\/player_settings/]) await p.unroute(re);
} catch (e) { row(false, 'Weekly board checks', String(e.message || e).split('\n')[0]); }

// ---------- 11. the course shelves (C2) ----------
// A signed-in player, with the course and its bumps answered here the way the database answers them:
// a product's lessons come back only for an owner, a course video address is refused with reason
// "product" when asked, and a tick saved on the account shows on this device. Nothing is written to Supabase.
if (process.env.CT_PROGRESS) console.error('[section 11: course shelves]', Math.round((Date.now() - t0) / 1000), 's');
try {
  const p = await makeWorker(); allSigned.push(p);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' };
  const J = (r, status, body) => r.fulfill({ status, headers: cors, body: body === undefined ? '' : JSON.stringify(body) });
  const video = (id, module, position, title, seconds, tool, setting) => ({ id, shelf: 'product', product: 'core-chord-formula', module, position, title, seconds, vault: false, words: '<p>Words for ' + title + '.</p><script>alert(1)</script>', downloads: [], links: [], practice_tool: tool, practice_setting: setting, practice_bpm: null, summary: null, chords: null, free: false });
  const CCF = [
    { id: 74, shelf: 'product', product: 'core-chord-formula', module: 'Start Here', position: 1, title: 'Welcome: how this works', seconds: null, vault: false, words: '<p>Welcome words.</p><script>alert(1)</script>', downloads: [], links: [], practice_tool: null, practice_setting: null, free: false },
    video(75, 'Module 1: Your First Song (Days 1-2)', 2, 'Getting started with your pick', 92, null, null),
    video(76, 'Module 1: Your First Song (Days 1-2)', 3, 'Your first two chords', 100, 'chords', 'G and D chord shapes'),
    video(77, 'Module 2: Doubling Your Catalog (Days 3-7)', 4, 'The C chord', 80, 'chords', 'C chord shape and the C-to-G change'),
    video(78, 'Module 2: Doubling Your Catalog (Days 3-7)', 5, 'Two more songs', 60, null, null),
    video(79, 'Module 2: Doubling Your Catalog (Days 3-7)', 6, 'Wrap-up', 49, null, null),
    video(80, 'Module 3: The Unlock (Days 8-14)', 7, 'The E minor chord', 90, 'chords', 'E minor chord and the changes from E minor to C'),
    video(81, 'Module 4: Performance Ready (Days 15-21)', 8, 'Common mistakes', 70, null, null),
    video(82, 'Module 4: Performance Ready (Days 15-21)', 9, 'How to learn any song', 50, null, null),
    { id: 83, shelf: 'product', product: 'core-chord-formula', module: 'Bonus Vault', position: 10, title: 'Your bonus downloads', seconds: null, vault: true, words: null, downloads: ['core-chord-formula/campfire-ready-checklist.pdf'], links: [{ title: 'Getting-Started Sheet', url: 'https://offers.leanguitarist.com/free/first/' }], free: false },
  ];
  const FA = [{ id: 84, shelf: 'product', product: 'finger-autopilot', module: 'Finger Autopilot', position: 1, title: 'Finger Autopilot', seconds: 1056, vault: false, words: '<p>Fingers.</p>', downloads: [], links: [], practice_tool: 'drill', practice_setting: 'Three drills', free: false }];
  const CLUB = [{ id: 9101, shelf: 'course', position: 1, level: 1, skill: 'getting started', title: 'Club lesson one', exercises: null, seconds: 120, summary: null, chords: null, app_tools: [], free: true }];
  let keys = ['core-chord-formula'];
  let member = false;
  let refuse = false;
  let srvProg = [];
  const ownedLessons = () => CCF.filter(l => keys.includes(l.product)).concat(FA.filter(l => keys.includes(l.product)));
  const findLesson = id => ownedLessons().concat(CLUB).find(l => l.id === id);
  await p.route(/\/rest\/v1\/rpc\/my_products/, r => r.request().method() === 'OPTIONS' ? J(r, 200, {}) : J(r, 200, keys));
  await p.route(/\/rest\/v1\/offers/, r => J(r, 200, [])); // the shelves on their own: C5's offer cards are section 13
  await p.route(/\/rest\/v1\/lessons\?/, r => {
    if (r.request().method() === 'OPTIONS') return J(r, 200, {});
    const productQuery = /product=not\.is\.null/.test(r.request().url());
    return J(r, 200, productQuery ? ownedLessons() : CLUB);
  });
  await p.route(/\/rest\/v1\/access\?/, r => {
    if (r.request().method() === 'OPTIONS') return J(r, 200, {});
    const one = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || '');
    const row = { email: BUYER.email, first_name: 'Test', products: keys.includes('core-chord-formula') ? 'Core Chord Formula' : '', founder: false, library_granted: false, club_until: member ? new Date(Date.now() + 7 * 864e5).toISOString() : null, club_status: member ? 'active' : null };
    return J(r, 200, one ? row : [row]);
  });
  await p.route(/\/rest\/v1\/lesson_progress/, r => {
    if (r.request().method() === 'OPTIONS') return J(r, 200, {});
    if (r.request().method() !== 'GET') { held++; return J(r, 201, []); }
    return J(r, 200, srvProg);
  });
  await p.route(/\/rest\/v1\/rpc\/lesson_progress_save/, r => {
    held++; let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (_) {}
    let row = srvProg.find(x => x.lesson_id === b.p_lesson);
    if (!row) { row = { lesson_id: b.p_lesson, position_s: 0, seen: '', watched_s: 0, done_at: null, rev: 0 }; srvProg.push(row); }
    row.position_s = b.p_position || 0; row.seen = b.p_seen || '';
    if (b.p_mark === 'done' || b.p_mark === 'auto') row.done_at = row.done_at || new Date().toISOString();
    if (b.p_mark === 'undo') { row.done_at = null; row.rev = (row.rev || 0) + 1; row.seen = ''; }
    return J(r, 200, Object.assign({ stale: false }, row));
  });
  await p.route(/\/rest\/v1\/rpc\/lesson_play/, r => {
    held++; let id = 0; try { id = JSON.parse(r.request().postData() || '{}').p_lesson; } catch (_) {}
    const l = findLesson(id);
    if (!l) return J(r, 200, { ok: false, reason: 'missing' });
    if (l.shelf === 'product') {
      if (refuse || !keys.includes(l.product)) return J(r, 200, { ok: false, reason: 'product' });
      return J(r, 200, { ok: true, signed: true, expires: Math.floor(Date.now() / 1000) + 21600, url: 'https://iframe.mediadelivery.net/embed/825533/course-' + id + '?token=x&expires=1' });
    }
    return J(r, 200, (member || l.free) ? { ok: true, signed: true, expires: Math.floor(Date.now() / 1000) + 21600, url: 'https://iframe.mediadelivery.net/embed/825533/club?token=x&expires=1' } : { ok: false, reason: 'club' });
  });
  await p.route(/\/rest\/v1\/practice_log/, r => r.request().method() === 'GET' ? J(r, 200, []) : (held++, J(r, 201, [])));
  await p.route(/\/storage\/v1\/object\/sign\/printables\//, r => { held++; const path = decodeURIComponent((r.request().url().split('/printables/')[1] || '').split('?')[0]); return J(r, 200, { signedURL: '/object/sign/printables/' + path + '?token=click' }); });
  await p.route(/iframe\.mediadelivery\.net\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>test player</title>' }));
  await p.route(/assets\.mediadelivery\.net\/playerjs\//, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.playerjs={Player:function(){var h={};return {on:function(e,f){h[e]=f;if(e==="ready")setTimeout(f,0);},off:function(){},setCurrentTime:function(t){window.__flSeek=t;}};}};' }));
  await fresh(p);
  const show = async () => { await p.evaluate(async () => { await LGClub.refresh(); await LGCourse.load(true); await LGLessons.load(true); await LGLessons.loadProg(true); if (typeof LGOnboard !== 'undefined') LGOnboard.sessionReady(sbUser); switchTab('lessons'); }); await sleep(500); };
  await show();
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
  let t = await txt('#t-lessons');
  const shelfBits = await p.evaluate(() => {
    const box = document.getElementById('t-lessons'); const shelf = box.querySelector('.c2-shelf'); const sum = box.querySelector('.fl-sum');
    const text = box.innerText.replace(/\s+/g, ' ');
    return {
      above: !!(shelf && sum && (shelf.compareDocumentPosition(sum) & Node.DOCUMENT_POSITION_FOLLOWING)),
      hasSum: !!sum,
      module: /module 1: your first song/i.test(text),
      welcome: /Welcome: how this works/.test(text),
      vault: /Your bonus downloads/.test(text),
      bump: /Finger Autopilot/.test(text),
      count: /0 of 8 done/.test(text)
    };
  });
  row(shelfBits.above && shelfBits.count && shelfBits.module && shelfBits.welcome && shelfBits.vault && !shelfBits.bump, 'Course: a Core Chord Formula owner sees that shelf at the top, by module, 0 of 8 done, and not the bumps', JSON.stringify(shelfBits));
  const homeCard = await txt('#t-home');
  row(!/Start lesson 1 now/.test(t) && !/Start lesson 1 now/.test(homeCard) && !/members' area/.test(t + homeCard), 'Course: the portal "Start lesson 1 now" card is gone once the course is in the app', 'no portal card');
  await p.evaluate(() => switchTab('home')); await sleep(200);
  t = await txt('#t-home .fl-today');
  row(/today's lesson/i.test(t) && /welcome: how this works/i.test(t) && /core chord formula/i.test(t), "Course: Home's Today's lesson is the owner's next course lesson", t.slice(0, 140));
  await p.evaluate(() => flOpen(74)); await sleep(300);
  const welcome = await p.evaluate(() => ({ text: document.getElementById('t-lesson').innerText, html: document.querySelector('.c2-words') ? document.querySelector('.c2-words').innerHTML : '', frame: !!document.getElementById('flFrame') }));
  row(/Welcome words/.test(welcome.text) && !/script|alert/.test(welcome.html) && !welcome.frame, 'Course: the welcome lesson shows its words, with no video and no script', welcome.text.slice(0, 80));
  await p.evaluate(() => flOpen(76)); await sleep(700);
  t = await txt('#t-lesson .fp-box');
  row(/Practise this/.test(t) && /Chord library: G/.test(t), 'Course: Practise this reads the lesson sentence as chord names', t.slice(0, 80));
  await p.tap('#fpGo'); await sleep(250);
  const chord = await p.evaluate(() => { const d = document.getElementById('chordDetail'); return d && d.classList.contains('show') ? d.innerText.slice(0, 40) : ''; });
  await p.evaluate(() => { if (typeof closeChordDetail === 'function') closeChordDetail(); });
  row(/^G\b/.test(chord), 'Course: Practise this opens the G chord', chord);
  await p.waitForFunction(() => { const c = LGLessons._cur(); return !!(c && c.player); }, null, { timeout: 5000 });
  await p.evaluate(async () => { const c = LGLessons._cur(); c.playing = true; c.last = null; for (let s = 0; s <= 91; s++) LGLessons._onTime(s, 100); });
  for (let i = 0; i < 20 && !(srvProg.find(x => x.lesson_id === 76 && x.done_at)); i++) await sleep(100);
  const watched = await p.evaluate(() => ({ done: LGLessons.isDone(76), share: LGLessons.share(76, 100) }));
  row(watched.done && watched.share >= 0.9 && !!(srvProg.find(x => x.lesson_id === 76 && x.done_at)), 'Course: watching 90% ticks the lesson and saves it to the account', Math.round(watched.share * 100) + '%');
  await p.evaluate(() => switchTab('lessons')); await sleep(300);
  const ticked = await p.evaluate(() => { const rows = [...document.querySelectorAll('#t-lessons .c2-shelf .fl-row')]; const row = rows.find(e => /Your first two chords/.test(e.innerText)); return row ? row.className : ''; });
  row(/\bdone\b/.test(ticked), 'Course: the tick shows on the shelf', ticked);
  srvProg = srvProg.filter(x => x.lesson_id !== 77).concat([{ lesson_id: 77, position_s: 40, seen: '', watched_s: 0, done_at: null, rev: 0 }]);
  await p.evaluate(async () => { await LGLessons.loadProg(true); switchTab('lessons'); }); await sleep(300);
  const resume = await p.evaluate(() => { const rows = [...document.querySelectorAll('#t-lessons .c2-shelf .fl-row')]; const row = rows.find(e => /The C chord/.test(e.innerText)); return row ? row.innerText.replace(/\s+/g, ' ') : ''; });
  row(/resume at 0:40/.test(resume), 'Course: a lesson resumes where the other device got to', resume.slice(0, 80));
  srvProg = srvProg.map(x => x.lesson_id === 77 ? Object.assign({}, x, { done_at: new Date().toISOString() }) : x);
  await p.evaluate(async () => { await LGLessons.loadProg(true); switchTab('lessons'); }); await sleep(300);
  const other = await p.evaluate(() => ({ done: LGLessons.isDone(77), text: (() => { const rows = [...document.querySelectorAll('#t-lessons .c2-shelf .fl-row')]; const row = rows.find(e => /The C chord/.test(e.innerText)); return row ? row.className : ''; })() }));
  row(other.done && /done/.test(other.text), 'Course: a tick saved on another device shows on this one', other.text);
  await p.evaluate(() => { window.__fpTabs = []; window.open = () => { const w = { closed: false, document: { write() {}, close() {} }, location: {}, close() { w.closed = true; } }; window.__fpTabs.push(w); return w; }; flOpen(83); });
  await sleep(300);
  t = await txt('#t-lesson');
  row(/Campfire ready checklist/.test(t) && /Getting-Started Sheet/.test(t) && /offers\.leanguitarist\.com/.test(await p.content()), 'Course: the Bonus Vault lists its download and the getting-started link', t.slice(0, 120));
  await p.tap('#t-lesson .c2-file'); await sleep(400);
  const file = await p.evaluate(() => { const w = window.__fpTabs[window.__fpTabs.length - 1]; return w ? (w.location.href || '') : ''; });
  row(/campfire-ready-checklist\.pdf/.test(file), 'Course: an owner opens a Bonus Vault file through a signed link', file.slice(0, 100));
  refuse = true;
  await p.evaluate(() => flOpen(76)); await sleep(500);
  t = await txt('#t-lesson');
  row(/part of Core Chord Formula/.test(t) && /bought it/.test(t) && !(await p.$('#flFrame')), 'Course: a refused video address shows the course lock, not the club card', t.slice(0, 140));
  keys = ['finger-autopilot']; refuse = false; member = false;
  await show();
  t = await txt('#t-lessons');
  row(/Finger Autopilot/.test(t) && /0 of 1 done/.test(t) && !/Core Chord Formula/.test(t) && !/Getting started with your pick/.test(t) && !/Rhythm Range/.test(t), 'Course: a Finger Autopilot owner sees only that bump', t.slice(0, 140));
  keys = []; member = true;
  await show();
  t = await txt('#t-lessons');
  const noShelf = await p.evaluate(() => !document.querySelector('#t-lessons .c2-shelf'));
  row(noShelf && /Club lesson one/.test(t) && !/Core Chord Formula/.test(t) && !/Finger Autopilot/.test(t) && !/Getting started with your pick/.test(t), 'Course: a club member who does not own a course sees no course shelf', t.slice(0, 140));
  await p.evaluate(() => flOpen(75)); await sleep(200);
  t = await txt('#t-lesson');
  row(/isn't in the library/.test(t), 'Course: a club member who opens a course lesson by its number is kept out', t.slice(0, 80));
} catch (e) { row(false, 'Course shelves', String(e.message || e).split('\n')[0]); }

// ---------- 13. every offer in the app (C5) ----------
// A signed-in player, with what they own, the club and the offers table answered here the way the database
// answers them. Buy buttons are checked (address, new tab), not opened; the trip to a checkout is made by
// tapping the button with window.open and new tabs held back. Nothing is written to Supabase.
if (process.env.CT_PROGRESS) console.error('[section 13: offers]', Math.round((Date.now() - t0) / 1000), 's');
try {
  const p = await makeWorker(); allSigned.push(p);
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' };
  const J = (r, status, body) => r.fulfill({ status, headers: cors, body: body === undefined ? '' : JSON.stringify(body) });
  const v = (id, module, position, title, product = 'core-chord-formula') => ({ id, shelf: 'product', product, module, position, title, seconds: 60, vault: false, words: null, downloads: [], links: [], practice_tool: null, practice_setting: null, practice_bpm: null, summary: null, chords: null, free: false });
  const LES = [
    v(75, 'Module 1: Your First Song (Days 1-2)', 1, 'Pick'), v(77, 'Module 2: Doubling Your Catalog (Days 3-7)', 2, 'The C chord'),
    v(80, 'Module 3: The Unlock (Days 8-14)', 3, 'The E minor chord'), v(81, 'Module 4: Performance Ready (Days 15-21)', 4, 'Common mistakes'),
    v(84, 'Finger Autopilot', 1, 'Finger Autopilot', 'finger-autopilot'),
  ];
  let keys = [], member = false, founder = false, former = false, failAccess = false, failOwned = false, offers = OFFERS_FIX, srvProg = [];
  await p.route(/\/rest\/v1\/rpc\/my_products/, r => r.request().method() === 'OPTIONS' ? J(r, 200, {}) : failOwned ? J(r, 503, { message: 'test: products down' }) : J(r, 200, keys));
  await p.route(/\/rest\/v1\/offers/, r => r.request().method() === 'OPTIONS' ? J(r, 200, {}) : J(r, 200, offers));
  await p.route(/\/rest\/v1\/lessons\?/, r => r.request().method() === 'OPTIONS' ? J(r, 200, {}) : J(r, 200, /product=not\.is\.null/.test(r.request().url()) ? LES.filter(l => keys.includes(l.product)) : []));
  await p.route(/\/rest\/v1\/access\?/, r => {
    if (r.request().method() === 'OPTIONS') return J(r, 200, {});
    if (failAccess) return J(r, 503, { message: 'test: access down' });
    const one = /vnd\.pgrst\.object/.test(r.request().headers()['accept'] || '');
    const row = { email: BUYER.email, first_name: 'Test', founder, library_granted: false, club_until: member ? new Date(Date.now() + 7 * 864e5).toISOString() : former ? new Date(Date.now() - 864e5).toISOString() : null, club_status: member ? 'active' : former ? 'cancelled' : null };
    return J(r, 200, one ? row : [row]);
  });
  await p.route(/\/rest\/v1\/lesson_progress/, r => r.request().method() === 'GET' ? J(r, 200, srvProg) : (held++, J(r, 201, [])));
  await p.route(/\/rest\/v1\/rpc\/lesson_play/, r => { held++; return J(r, 200, { ok: true, signed: true, expires: Math.floor(Date.now() / 1000) + 21600, url: 'https://iframe.mediadelivery.net/embed/825533/c5?token=x&expires=1' }); });
  await p.route(/iframe\.mediadelivery\.net\//, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>test player</title>' }));
  await p.route(/assets\.mediadelivery\.net\/playerjs\//, r => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.playerjs={Player:function(){var h={};return {on:function(){},off:function(){},setCurrentTime:function(){}};}};' }));
  await p.route(/example\.com\/ct-/, r => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>checkout</title>' }));
  await fresh(p);
  const txt = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, sel);
  const show = async tab => { await p.evaluate(async t => { await LGClub.refresh(); await LGCourse.load(true); await LGMore.load(true); await LGLessons.load(true); await LGLessons.loadProg(true); switchTab(t); }, tab || 'lessons'); await sleep(400); };

  // a buyer who owns nothing: Courses with three locked cards, the Club library below, the More link
  await show();
  let t = await txt('#t-lessons');
  const order = await p.evaluate(() => { const b = document.getElementById('t-lessons').innerText; return [b.indexOf('Courses'), b.indexOf('Core Chord Formula'), b.indexOf('Club library'), b.indexOf('More from Lean Guitarist')]; });
  row(order.every((x, i) => x >= 0 && (!i || x > order[i - 1])) && /Get it · \$67/.test(t) && /Get it · \$47/.test(t) && /Get it · \$27/.test(t), 'Offers: Lessons shows Courses with the three locked cards and their table prices, the Club library, then the More link', order.join(', '));
  const lockedCards = await p.evaluate(() => [...document.querySelectorAll('#t-lessons .c5-card')].map(c => c.dataset.offer + ':' + !!c.querySelector('.c5-lock') + ':' + c.querySelectorAll('a.c5-btn').length));
  row(lockedCards.join(',') === 'core-chord-formula:true:1,finger-autopilot:true:1,rhythm-range-system:true:1', 'Offers: each locked card has a lock on its picture and one button', lockedCards.join(', '));
  const btn = await p.evaluate(() => { const a = document.querySelector('#t-lessons .c5-card[data-offer="finger-autopilot"] a.c5-btn'); return a ? [a.href, a.target, a.rel, a.innerText] : []; });
  row(btn[0] === 'https://example.com/ct-fa' && btn[1] === '_blank' && /noopener/.test(btn[2]) && btn[3] === 'Get it · $47', 'Offers: a buy button goes to the table\'s checkout in a new tab, its price said once', btn.join(' '));
  const once = await p.evaluate(() => { const c = document.querySelector('#t-lessons .c5-card[data-offer="finger-autopilot"]'); return (c.innerText.match(/\$47/g) || []).length; });
  const cardText = await txt('#t-lessons .c5-card[data-offer="finger-autopilot"]');
  row(once === 1 && !/not yours yet/i.test(t) && !/US dollars/i.test(cardText), 'Offers: the price shows once on a card, with no "not yours yet" and no currency line', once + ' time(s)');
  await p.tap('#t-lessons .c5-card[data-offer="finger-autopilot"] .c5-pic'); await sleep(150);
  row(/Tap the button below to get it/.test(await txt('#t-lessons .c5-card[data-offer="finger-autopilot"]')), 'Offers: tapping the lock says to use the button', await txt('#t-lessons .c5-card[data-offer="finger-autopilot"] .c5-tip'));

  // the More screen: every offer, the ones to get first; Back goes to Lessons
  await p.tap('#t-lessons .c5-link'); await sleep(300);
  t = await txt('#t-more');
  const tabNow = await p.evaluate(() => (document.querySelector('.tab.active') || {}).id + ' ' + (document.querySelector('#nav .on') || {}).id);
  const moreKeys = await p.evaluate(() => [...document.querySelectorAll('#t-more .c5-card')].map(c => c.dataset.offer).join(','));
  row(tabNow === 't-more nav-lessons' && moreKeys === OFFERS_FIX.map(o => o.key).filter(k => k !== 'teacher-check-4').join(',') && !/Yours/.test(t), 'Offers: the More link opens More from Lean Guitarist with every offer but the 4 teacher checks (held), under Lessons', tabNow + ' | ' + moreKeys);
  const club = await p.evaluate(() => { const c = document.querySelector('#t-more .c5-card[data-offer="club"]'); return c ? c.innerText.replace(/\s+/g, ' ') : ''; });
  const foot = await txt('#t-more .c5-foot');
  row(/Prices in US dollars/.test(foot) && /info@leanguitarist\.com/.test(foot), 'Offers: More says once, under the cards, that prices are in US dollars, with the help email', foot);
  row(/Try 7 days for \$1/.test(club) && /Then \$19 a month/.test(club), 'Offers: the club card shows the trial button and the monthly price under it', club.slice(0, 100));
  await p.tap('#t-more .c5-card[data-offer="coaching-room"] .c5-pic'); await sleep(150);
  const gcrCard = await p.evaluate(() => { const c = document.querySelector('#t-more .c5-card[data-offer="coaching-room"]'), b = c && c.querySelector('.c5-btn'); return { text: c ? c.innerText.replace(/\s+/g, ' ') : '', off: !!(b && b.disabled), links: c ? c.querySelectorAll('a').length : -1 }; });
  row(gcrCard.off && gcrCard.links === 0 && /Opening soon/.test(gcrCard.text) && /isn't open yet/.test(gcrCard.text) && !/\$/.test(gcrCard.text), 'Offers: the Coaching Room card reads Opening soon, with no price and no checkout', JSON.stringify(gcrCard));
  await p.tap('#t-more .c5-card[data-offer="teacher-check"] .c5-pic'); await sleep(150);
  const tcCard = await p.evaluate(() => { const c = document.querySelector('#t-more .c5-card[data-offer="teacher-check"]'); return { text: c ? c.innerText.replace(/\s+/g, ' ') : '', links: c ? c.querySelectorAll('a').length : -1, buy: c ? c.querySelectorAll('.c5-btn').length : -1 }; });
  row(/Personalized teacher check/.test(tcCard.text) && /Coming soon/.test(tcCard.text) && /isn't open yet/.test(tcCard.text) && tcCard.links === 0 && tcCard.buy === 0 && !/\$|zoom|minute|joakim|\bbook\b/i.test(tcCard.text), 'Offers: the teacher check card says Coming soon, with no price, no button and no checkout', JSON.stringify(tcCard));
  const mb = await linkLook(p, '#t-more .fl-back');
  row(mb === 'link', 'Offers: Lessons (back) on More shows as a link, not a grey button', mb);
  await p.tap('#t-more .fl-back'); await sleep(200);
  row((await p.evaluate(() => document.querySelector('.tab.active').id)) === 't-lessons', 'Offers: Back on More goes to Lessons', 'Lessons');
  await p.evaluate(() => { location.hash = '#more'; }); await sleep(300);
  row((await p.evaluate(() => document.querySelector('.tab.active').id)) === 't-more', 'Offers: the #more address (the portal button) opens More', 'More');

  // a right-click is not a trip to the checkout; a middle-click (new tab) is
  const aux = b => p.evaluate(b => { localStorage.removeItem('lg_c5_trip'); document.querySelector('#t-more .c5-card[data-offer="finger-autopilot"] a.c5-btn').dispatchEvent(new MouseEvent('auxclick', { button: b, bubbles: true, cancelable: true })); const had = !!localStorage.getItem('lg_c5_trip'); localStorage.removeItem('lg_c5_trip'); return had; }, b);
  const right = await aux(2), middle = await aux(1);
  row(!right && middle, 'Offers: a right-click on a buy button starts no wait, a middle-click does', `right ${right}, middle ${middle}`);

  // a course checkout: the trip, the wait on return, and the product opening once the buyer list has it
  await p.evaluate(() => { window.open = () => null; document.querySelectorAll('#t-more a.c5-btn').forEach(a => a.addEventListener('click', e => e.preventDefault())); });
  await p.tap('#t-more .c5-card[data-offer="finger-autopilot"] a.c5-btn'); await sleep(100);
  const trip = await p.evaluate(() => ({ t: JSON.parse(localStorage.getItem('lg_c5_trip') || 'null'), me: sbUser && sbUser.id }));
  row(!!trip.t && trip.t.key === 'finger-autopilot' && trip.t.user === trip.me, 'Offers: tapping a course\'s button remembers the trip to its checkout', JSON.stringify(trip));
  await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }); await sleep(400);
  t = await txt('#t-more .c5-wait');
  row(/Waiting for your purchase/i.test(t) && /Finger Autopilot opens here/.test(t) && /every 20 seconds/.test(t), 'Offers: back in the app, More shows "Waiting for your purchase"', t.slice(0, 120));
  const sold = async () => p.evaluate(() => { const at = s => [...document.querySelectorAll(s + ' .c5-card')].map(c => c.dataset.offer); switchTab('lessons'); const l = at('#t-lessons'); switchTab('more'); return { lessons: l, more: at('#t-more') }; });
  const w1 = await sold();
  row(!w1.lessons.includes('finger-autopilot') && !w1.more.includes('finger-autopilot') && w1.lessons.includes('rhythm-range-system') && w1.more.includes('rhythm-range-system'), 'Offers: while a course purchase is on its way, that course is not sold again on More or Lessons', JSON.stringify(w1));
  await p.evaluate(() => switchTab('home')); await sleep(200);
  row(/Waiting for your purchase/i.test(await txt('#t-home')), 'Offers: Home shows the wait too', 'shown');
  // a second course checkout replaces the wait; a page load before sign-in is back keeps the trip
  await p.evaluate(() => switchTab('more')); await sleep(200);
  await p.evaluate(() => { document.querySelectorAll('#t-more a.c5-btn').forEach(a => a.addEventListener('click', e => e.preventDefault())); });
  await p.tap('#t-more .c5-card[data-offer="rhythm-range-system"] a.c5-btn'); await sleep(100);
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await sleep(400);
  const second = await p.evaluate(() => ({ wait: (LGMore._waiting() || {}).key, trip: (JSON.parse(localStorage.getItem('lg_c5_trip') || 'null') || {}).key, txt: (document.querySelector('#t-more .c5-wait') || {}).innerText || '' }));
  row(second.wait === 'rhythm-range-system' && second.trip === 'rhythm-range-system' && /Rhythm Range System opens here/.test(second.txt), 'Offers: a second course checkout replaces the wait with the newer course', JSON.stringify(second).slice(0, 120));
  const first = await p.evaluate(() => { const c = document.querySelector('#t-more .c5-card[data-offer="finger-autopilot"]'); return c ? c.innerText.replace(/\s+/g, ' ') : ''; });
  row(/Already paid\? Email us/.test(first), 'Offers: the course from the first checkout says "Already paid?" as soon as a second checkout replaces its wait', first.slice(0, 160));
  const early = await p.evaluate(() => { const s = sbUser; sbUser = null; LGMore.onReturn(); const kept = !!localStorage.getItem('lg_c5_trip'); sbUser = s; return kept; });
  row(early, 'Offers: a return before sign-in is back keeps the trip for after sign-in', String(early));
  await p.tap('#t-more .c5-card[data-offer="finger-autopilot"] a.c5-btn'); await sleep(100);
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await sleep(400);
  await p.evaluate(() => switchTab('home')); await sleep(200);
  keys = ['finger-autopilot'];
  await p.evaluate(() => LGMore.checkNow()); await sleep(500);
  const after = await p.evaluate(() => ({ wait: ['lessons', 'more', 'home'].some(x => { switchTab(x); return !!document.querySelector('.tab.active .c5-wait'); }), trip: localStorage.getItem('lg_c5_trip') }));
  row(!after.wait && !after.trip, 'Offers: once the buyer list has it, the wait ends', JSON.stringify(after));
  await p.evaluate(() => switchTab('more')); await sleep(300);
  const yours = await p.evaluate(() => { const b = document.getElementById('t-more'); const h = [...b.querySelectorAll('.c5-sec')].find(e => /Yours/.test(e.innerText)); const c = b.querySelector('.c5-card[data-offer="finger-autopilot"]'); return { after: !!(h && c && (h.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING)), open: c ? c.innerText.replace(/\s+/g, ' ') : '', lock: c ? !!c.querySelector('.c5-lock') : true }; });
  row(yours.after && /Open/.test(yours.open) && !/\$47/.test(yours.open) && !yours.lock, 'Offers: a product you own moves to Yours, open, with no price', yours.open.slice(0, 80));
  await p.tap('#t-more .c5-card[data-offer="finger-autopilot"] .c5-btn'); await sleep(300);
  row(/Finger Autopilot/.test(await txt('#t-lesson h2')), 'Offers: Open on an owned course opens its lesson', await txt('#t-lesson h2'));
  // the wait lasts 90 minutes (two 30-minute jobs bring the order in); when it ends first, the card says "Already paid?" for a day
  await p.evaluate(() => switchTab('more')); await sleep(200);
  const lateRow = async () => p.evaluate(() => { const c = document.querySelector('#t-more .c5-card[data-offer="rhythm-range-system"]'); return { late: (c && c.querySelector('.c5-late') || {}).innerText || '', btn: !!(c && c.querySelector('a.c5-btn')), wait: !!document.querySelector('#t-more .c5-wait') }; });
  await p.evaluate(() => { localStorage.removeItem('lg_c5_late'); localStorage.setItem('lg_c5_trip', JSON.stringify({ key: 'rhythm-range-system', at: Date.now() - 89 * 60000, user: sbUser.id })); LGMore.onReturn(); }); await sleep(300);
  const l89 = await lateRow();
  row(l89.wait && !l89.late, 'Offers: 89 minutes after the checkout the course is still "Waiting for your purchase"', JSON.stringify(l89));
  await p.evaluate(() => { LGMore._stop(false); localStorage.setItem('lg_c5_trip', JSON.stringify({ key: 'rhythm-range-system', at: Date.now() - 90 * 60000 + 600, user: sbUser.id })); LGMore.onReturn(); }); await sleep(1500);
  const lEnd = await lateRow();
  row(!lEnd.wait && /Already paid\? Email us at info@leanguitarist\.com before buying again/.test(lEnd.late) && lEnd.btn, 'Offers: the wait ends at 90 minutes with the app open, and the card says "Already paid?" above its button', JSON.stringify(lEnd));
  await p.evaluate(() => { localStorage.removeItem('lg_c5_late'); localStorage.setItem('lg_c5_trip', JSON.stringify({ key: 'rhythm-range-system', at: Date.now() - 91 * 60000, user: sbUser.id })); LGMore.onReturn(); }); await sleep(300);
  const lOld = { ...(await lateRow()), trip: await p.evaluate(() => localStorage.getItem('lg_c5_trip')) };
  row(!lOld.wait && /Already paid\?/.test(lOld.late) && !lOld.trip, 'Offers: back after more than 90 minutes, no wait, and "Already paid?" on the card', JSON.stringify(lOld));
  const lWho = await p.evaluate(async () => {
    const s = sbUser, k = 'lg_c5_late', card = () => { LGMore.redraw(); const c = document.querySelector('#t-more .c5-card[data-offer="rhythm-range-system"]'); return { card: !!(c && c.querySelector('a.c5-btn')), late: !!(c && c.querySelector('.c5-late')) }; };
    sbUser = { ...s, id: 'someone-else' }; await LGClub.refresh(); await LGCourse.load(true); const other = card();
    sbUser = s; await LGClub.refresh(); await LGCourse.load(true); const mine = card();
    const kept = localStorage.getItem(k), m = JSON.parse(kept); Object.keys(m).forEach(x => { m[x] = Date.now() - 25 * 3600000; });
    localStorage.setItem(k, JSON.stringify(m)); const old = card(); localStorage.setItem(k, kept); return { other, mine, old };
  });
  row(lWho.other.card && !lWho.other.late && lWho.mine.late && lWho.old.card && !lWho.old.late, 'Offers: "Already paid?" shows only to the player who went to the checkout, and for 24 hours', JSON.stringify(lWho));
  keys = ['core-chord-formula', 'finger-autopilot']; await show('more');
  await p.evaluate(() => flOpen(81)); await sleep(300);
  const recNow = () => p.evaluate(() => { const r = document.getElementById('c5Rec'); return r ? r.innerText.replace(/\s+/g, ' ').trim() : 'no slot'; });
  const lRec = await recNow();
  await p.evaluate(() => { localStorage.removeItem('lg_c5_late'); LGMore.redraw(); }); const lRecAfter = await recNow();
  row(lRec === '' && /Rhythm Range System/.test(lRecAfter), 'Offers: Recommended next does not sell a course whose order may still be coming, and does again after', JSON.stringify([lRec, lRecAfter.slice(0, 60)]));
  // the order arrives after the last timed check: only the look at the end of the wait can find it
  await p.evaluate(() => { switchTab('more'); localStorage.setItem('lg_c5_trip', JSON.stringify({ key: 'rhythm-range-system', at: Date.now() - 90 * 60000 + 2500, user: sbUser.id })); LGMore.onReturn(); }); await sleep(1200);
  const lBefore = await p.evaluate(() => !!document.querySelector('#t-more .c5-wait'));
  keys = ['core-chord-formula', 'finger-autopilot', 'rhythm-range-system']; await sleep(2800);
  const lLast = await p.evaluate(() => ({ late: localStorage.getItem('lg_c5_late'), own: !!document.querySelector('#t-more .c5-card.c5-own[data-offer="rhythm-range-system"]') }));
  row(lBefore && !lLast.late && lLast.own, 'Offers: an order that arrived by the end of the wait opens the course, with no "Already paid?"', JSON.stringify({ waiting: lBefore, ...lLast }));
  await show('more');
  const lOwn = await p.evaluate(() => !!document.querySelector('#t-more .c5-late'));
  row(!lOwn, 'Offers: once the course is owned, "Already paid?" goes', String(lOwn));
  await p.evaluate(() => localStorage.removeItem('lg_c5_late')); keys = ['finger-autopilot'];

  // Recommended next: Module 3 names Finger Autopilot (not to its owner), Module 4 Rhythm Range System
  keys = ['core-chord-formula']; await show('home');
  await p.evaluate(() => flOpen(80)); await sleep(300);
  t = await txt('#c5Rec');
  row(/Recommended next/i.test(t) && /Finger Autopilot/.test(t) && /\$47/.test(t), 'Offers: a Module 3 lesson recommends Finger Autopilot', t.slice(0, 100));
  await p.evaluate(() => flOpen(81)); await sleep(300);
  t = await txt('#c5Rec');
  row(/Rhythm Range System/.test(t) && !/Finger Autopilot/.test(t), 'Offers: a Module 4 lesson recommends Rhythm Range System, one at a time', t.slice(0, 100));
  await p.evaluate(() => flOpen(77)); await sleep(300);
  row(!(await txt('#c5Rec')), 'Offers: a Module 2 lesson recommends nothing', 'none');
  keys = ['core-chord-formula', 'finger-autopilot']; await show('home');
  await p.evaluate(() => flOpen(80)); await sleep(300);
  row(!(await txt('#c5Rec')), 'Offers: never recommended to its owner', 'none');

  // Home after every Core Chord Formula lesson: the club, unless the library is open
  srvProg = [75, 77, 80, 81].map(id => ({ lesson_id: id, position_s: 0, seen: '', watched_s: 60, done_at: new Date().toISOString(), rev: 0 }));
  await show('home');
  t = await txt('#t-home .c5-rec');
  row(/Core Chord Formula done/.test(t) && /Lean Guitarist Club/.test(t) && /Try 7 days for \$1/.test(t), 'Offers: Home recommends the club once every course lesson is done', t.slice(0, 120));
  member = true; await show('home');
  row(!(await txt('#t-home .c5-rec')), 'Offers: not to a club member', 'none');

  member = false;
  // #more is used once: closing the tuner later (history.back) stays on the screen the player is on
  await p.evaluate(() => { switchTab('home'); location.hash = '#more'; }); await sleep(300);
  const used = await p.evaluate(() => ({ tab: document.querySelector('.tab.active').id, hash: location.hash }));
  await p.evaluate(() => { switchTab('home'); location.hash = 'tuner'; }); await sleep(500);
  const tunerUp = await p.evaluate(() => document.getElementById('tunerView').classList.contains('show'));
  await p.evaluate(() => history.back()); await sleep(600);
  const closed = await p.evaluate(() => ({ tab: document.querySelector('.tab.active').id, up: document.getElementById('tunerView').classList.contains('show') }));
  row(used.tab === 't-more' && used.hash === '' && tunerUp && !closed.up && closed.tab === 't-home', 'Offers: #more is used once, so closing the tuner later does not reopen More', JSON.stringify({ used, tunerUp, closed }));

  // a former club member is offered the club on the rejoin checkout, with no $1 week, on More and on Home
  const FORMER = 'https://leanguitarist.com/club-rejoin-3741';
  const clubBtn = sel => p.evaluate(s => { const c = document.querySelector(s); const a = c && c.querySelector('a.c5-btn'); return { href: a ? a.href : '', label: a ? a.innerText.trim() : '', text: c ? c.innerText.replace(/\s+/g, ' ') : '' }; }, sel);
  keys = ['core-chord-formula']; former = true;
  srvProg = [75, 77, 80, 81].map(id => ({ lesson_id: id, position_s: 0, seen: '', watched_s: 60, done_at: new Date().toISOString(), rev: 0 }));
  await show('more'); const fm = await clubBtn('#t-more .c5-card[data-offer="club"]');
  await show('home'); const fh = await clubBtn('#t-home .c5-rec');
  row([fm, fh].every(x => x.href === FORMER && x.label === 'Join the club' && !/\$/.test(x.text)), 'Offers: a former club member goes to the rejoin checkout from More and Home, with no $1 week', JSON.stringify([fm, fh]).slice(0, 220));
  former = false; srvProg = []; keys = [];

  // back from the club checkout: More says the access is on its way, with no club buy button; Home does not recommend it
  keys = ['core-chord-formula']; srvProg = [75, 77, 80, 81].map(id => ({ lesson_id: id, position_s: 0, seen: '', watched_s: 60, done_at: new Date().toISOString(), rev: 0 }));
  await show('more');
  await p.evaluate(() => document.querySelectorAll('#t-more a.c5-btn').forEach(a => a.addEventListener('click', e => e.preventDefault())));
  await p.tap('#t-more .c5-card[data-offer="club"] a.c5-btn'); await sleep(100);
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await sleep(900);
  const cw = await p.evaluate(() => { const b = document.getElementById('t-more'); switchTab('home'); renderHome(); return { wait: /Your club access is on its way/.test(b.innerText || b.textContent), buy: !!b.querySelector('a[href*="club-checkout"]'), rec: !!document.querySelector('#t-home .c5-rec[data-offer="club"]') }; });
  await p.evaluate(() => { LGClub.stopWaiting(); switchTab('more'); }); await sleep(200);
  const cwEnd = await p.evaluate(() => !!document.querySelector('#t-more .c5-card[data-offer="club"] a[href*="club-checkout"]'));
  row(cw.wait && !cw.buy && !cw.rec && cwEnd, 'Offers: back from the club checkout, More says the access is on its way and the club is not sold again', JSON.stringify(cw) + ', after the wait ends the button is back: ' + cwEnd);
  // an owned club opens the library
  member = true; keys = []; srvProg = []; await show('more');
  await p.tap('#t-more .c5-card[data-offer="club"] .c5-btn'); await sleep(300);
  const lib = await p.evaluate(() => ({ tab: document.querySelector('.tab.active').id, open: LGClub.hasLibrary() }));
  row(lib.tab === 't-lessons' && lib.open, 'Offers: Open the library takes a club member to Lessons', JSON.stringify(lib)); member = false;

  // nothing is sold before the app knows the player does not have it: a failed first read shows no buy button
  const firstRead = tab => p.evaluate(async t => { const s = sbUser; sbUser = null; await LGClub.refresh(); LGCourse.reset(); Object.keys(localStorage).filter(k => k === 'lg_c2:' + s.id).forEach(k => localStorage.removeItem(k)); sbUser = s; await LGClub.refresh(); await LGCourse.load(true); await LGMore.load(true); switchTab(t); return [...document.querySelectorAll('#t-more .c5-card')].map(c => c.dataset.offer).join(','); }, tab);
  const e1 = p.__errs.length; founder = true; failAccess = true;
  const noClub = await firstRead('more');
  row(noClub === 'finger-autopilot,rhythm-range-system,teacher-check,coaching-room', 'Offers: the club read fails, so neither the club nor Core Chord Formula is sold', noClub);
  failAccess = false; founder = false; failOwned = true; keys = ['finger-autopilot'];
  const noOwned = await firstRead('more');
  row(noOwned === 'club,teacher-check,coaching-room', 'Offers: the owned-products read fails on a new device, so no course is sold', noOwned);
  failOwned = false; await p.evaluate(() => LGCourse.load(true)); await sleep(300);
  const nowKnown = await p.evaluate(() => [...document.querySelectorAll('#t-more .c5-card')].map(c => c.dataset.offer + (c.classList.contains('c5-own') ? ':own' : '')).join(','));
  row(/finger-autopilot:own/.test(nowKnown) && /core-chord-formula(,|$)/.test(nowKnown), 'Offers: once that read comes back, More shows the courses by itself', nowKnown);
  p.__errs.splice(e1); keys = []; // the app logs the failed reads on purpose

  // the day-7 teacher check card on Home takes its price from the table, and Home draws without one
  const day7 = () => p.evaluate(async () => {
    const was = Object.assign({}, practiceDone); for (let d = 1; d <= 4; d++) practiceDone[d] = true;
    LGOnboard.sessionReady({ id: sbUser.id, created_at: new Date(Date.now() - 9 * 864e5).toISOString() });
    let threw = ''; try { switchTab('home'); renderHome(); } catch (e) { threw = String(e.message || e); }
    const c = document.querySelector('#t-home .ob-tc'), out = { card: c ? c.querySelector('.k').textContent : '', text: c ? c.innerText.replace(/\s+/g, ' ').trim() : '', threw };
    for (let d = 1; d <= 4; d++) { if (was[d]) practiceDone[d] = was[d]; else delete practiceDone[d]; }
    return out;
  });
  await show('home'); const d7h = await day7();
  row(!d7h.threw && /coming soon personalized teacher check/i.test(d7h.text) && /got it$/i.test(d7h.text) && !/\$|zoom|minute/i.test(d7h.text), 'Offers: held, the day-7 card on Home says Coming soon, with no price and only Got it', JSON.stringify(d7h));
  const d7got = await p.evaluate(() => { obTeacherHide(); const k = Object.keys(localStorage).filter(x => /tc_(soon|hide)/.test(x)); return k.join(','); }); const d7gone = await day7();
  row(/tc_soon/.test(d7got) && !/tc_hide/.test(d7got) && d7gone.text === '', 'Offers: Got it hides that card, and leaves the real teacher check card to show once it opens', d7got);
  await p.evaluate(TC_SELL); await show('home'); const d7 = await day7();
  row(!d7.threw && /Teacher check · \$47/.test(d7.card), 'Offers: the day-7 teacher check card on Home shows the price from the table', JSON.stringify(d7));
  offers = []; await show('home'); const d7n = await day7();
  row(!d7n.threw && d7n.card === 'Teacher check', 'Offers: with no price loaded, the day-7 card and Home still draw', JSON.stringify(d7n));
  await p.evaluate(TC_HOLD); offers = OFFERS_FIX; await show('more');

  // Core Chord Formula is never priced to a club member or a founder who does not own it
  keys = []; srvProg = []; member = true; founder = false; await show('more');
  t = await txt('#t-more');
  row(!/Core Chord Formula/.test(t) && /Finger Autopilot/.test(t) && /Open the library/.test(t), 'Offers: a club member sees no Core Chord Formula price, and the club as open', t.slice(0, 120));
  member = false; founder = true; await show('lessons');
  row(!(await p.$('#t-lessons .c5-card[data-offer="core-chord-formula"]')) && !/\$67/.test(await txt('#t-lessons')), 'Offers: nor does a founder', 'none');

  // the offers fail to load and the copy in hand is over 3 days old (a page left open, or a fresh device):
  // no old price or link shows, Lessons keeps the More link, More and the teacher check screen offer Try again
  const nShown = await p.evaluate(() => LGMore.offers().length);
  const e0 = p.__errs.length; offers = 'FAIL';
  await p.unroute(/\/rest\/v1\/offers/);
  let offerReads = 0;
  await p.route(/\/rest\/v1\/offers/, r => r.request().method() === 'OPTIONS' ? J(r, 200, {}) : (offerReads++, offers === 'FAIL' ? J(r, 503, { message: 'test: offers down' }) : J(r, 200, offers)));
  await p.evaluate(async () => { window.__ctNow = Date.now; const d = Date.now() + 4 * 864e5; Date.now = () => d; await LGMore.load(true); switchTab('lessons'); }); await sleep(400);
  t = await txt('#t-lessons');
  row(!!(await p.$('#t-lessons .c5-link')) && !(await p.$('#t-lessons .c5-card')) && !/\$47|\$27|\$67/.test(t), 'Offers: prices over 3 days old are not shown, and a failed load keeps the More link', t.slice(0, 60));
  await p.evaluate(() => switchTab('more')); await sleep(200);
  t = await txt('#t-more');
  row(/didn't load/.test(t) && !!(await p.$('#t-more .c5-empty button')) && !/\$\d/.test(t.replace(/Prices in US dollars.*/, '')), 'Offers: More says the offers didn\'t load, with Try again and no price', t.slice(0, 110));
  await p.evaluate(TC_SELL); member = true; await p.evaluate(async () => { await LGClub.refresh(); asOpen(); }); await sleep(300); // the teacher check screen is for club members
  const tcDown = await txt('#siBody');
  await p.evaluate(async () => { closeSignin(); }); member = false; await p.evaluate(async () => { await LGClub.refresh(); switchTab('more'); }); await sleep(200);
  row(/didn't load\. Try again/.test(tcDown) && !/Opening soon/.test(tcDown.split('practice pack')[0]), 'Offers: the teacher check screen says the prices didn\'t load, not Opening soon', tcDown.slice(0, 120));
  // Try again on both teacher check sheets: the open sheet shows the price and the buy link once they load
  const sheetRetry = async (open, sel) => {
    offers = 'FAIL'; await p.evaluate(async o => { await LGMore.load(true); window[o] ? window[o]() : LGAssess.openSingle(); }, open); await sleep(200);
    const before = /didn't load\. Try again/.test(await txt('#siBody')); offers = OFFERS_FIX;
    await p.tap('#siBody button:has-text("Try again")'); await sleep(900);
    const now = await p.evaluate(() => ({ text: document.getElementById('siBody').innerText, href: (document.querySelector('#siBody a.as-btn') || {}).href || '', single: !!document.querySelector('#siBody .as-single') }));
    return before && now.single === (sel === 'single') && /\$47/.test(now.text) && !/didn't load/.test(now.text) && /bookings\/teacher-check/.test(now.href);
  };
  member = true; await p.evaluate(() => LGClub.refresh()); const okAll = await sheetRetry('asOpen', 'all'); await p.evaluate(() => closeSignin());
  await p.evaluate(() => { const d = Date.now() + 4 * 864e5; Date.now = () => d; }); // the copy just read is out of date again
  const okOne = await sheetRetry('', 'single'); await p.evaluate(() => closeSignin()); await p.evaluate(TC_HOLD);
  member = false; offers = 'FAIL'; await p.evaluate(async () => { const d = Date.now() + 4 * 864e5; Date.now = () => d; await LGClub.refresh(); await LGMore.load(true); switchTab('more'); }); await sleep(200);
  row(okAll && okOne, 'Offers: Try again on the open teacher check sheets shows the price and the buy link', `all offers ${okAll}, the single check ${okOne}`);
  p.__errs.splice(e0); // the app logs the failed read on purpose
  offers = OFFERS_FIX; await p.evaluate(() => { Date.now = window.__ctNow; });
  await p.tap('#t-more .c5-empty button'); await sleep(800);
  const nBack = await p.evaluate(() => LGMore.offers().length);
  row(nBack === nShown && !/didn't load/.test(await txt('#t-more')), 'Offers: Try again on More loads them once the table answers', nShown + ' -> ' + nBack);
  // a page left open past the prices' age: coming back to it reads them again before any old button can be used
  const r0 = offerReads;
  await p.evaluate(() => { window.__ctNow2 = Date.now; const d = Date.now() + 4 * 864e5; Date.now = () => d; document.dispatchEvent(new Event('visibilitychange')); }); await sleep(800);
  const leftOpen = await p.evaluate(() => ({ cards: document.querySelectorAll('#t-more .c5-card').length, shown: LGMore.offers().length }));
  await p.evaluate(() => { Date.now = window.__ctNow2; });
  row(offerReads > r0 && leftOpen.shown === nShown && leftOpen.cards === nShown, 'Offers: back to a page left open over 3 days, the prices are read again', `${offerReads - r0} read(s), ${leftOpen.cards} cards`);

  // a card's picture is fetched and drawn
  await p.route('https://example.com/ct-pic.png', r => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }));
  offers = OFFERS_FIX.map(o => o.key === 'teacher-check' ? { ...o, picture_url: 'https://example.com/ct-pic.png' } : o); await show('more');
  await p.evaluate(() => document.querySelector('#t-more .c5-card[data-offer="teacher-check"]').scrollIntoView()); await sleep(600);
  const pic = await p.evaluate(() => { const i = document.querySelector('#t-more .c5-card[data-offer="teacher-check"] .c5-pic img'); return i ? { src: i.src, loaded: i.complete && i.naturalWidth > 0 } : null; });
  row(!!pic && pic.loaded && pic.src === 'https://example.com/ct-pic.png', 'Offers: a card shows its picture', JSON.stringify(pic));

  // Same Day Guitarist is never shown, even if its row is ticked in the Offers list
  offers = OFFERS_FIX.concat([{ key: 'same-day-guitarist', name: 'Same Day Guitarist', line: 'x', button: 'Get it · $9', note: null, price: 9, checkout_url: 'https://example.com/ct-sdg', picture_url: null, sort: 9 }]); await show('more');
  const sdg = await p.evaluate(() => { const at = s => !!document.querySelector(s + ' .c5-card[data-offer="same-day-guitarist"]'); const m = at('#t-more'); switchTab('lessons'); const l = at('#t-lessons'); switchTab('home'); return m || l || at('#t-home') || /Same Day Guitarist/.test(document.body.innerText); });
  row(!sdg, 'Offers: Same Day Guitarist is never shown, even when its row is ticked', String(sdg));
  offers = OFFERS_FIX;

  // the More link names courses only when a course is on sale
  founder = false; offers = OFFERS_FIX; await show('lessons'); const withC = await txt('#t-lessons .c5-link');
  offers = OFFERS_FIX.filter(o => !['core-chord-formula', 'finger-autopilot', 'rhythm-range-system'].includes(o.key)); await show('lessons'); const noC = await txt('#t-lessons .c5-link');
  row(/Courses, the club/.test(withC) && /The club and what's coming soon/.test(noC) && !/Courses/.test(noC), 'Offers: the More link names courses only when one is on sale', noC);

  // an empty table: no card, no link, no price anywhere
  founder = false; offers = []; await show('lessons');
  t = await txt('#t-lessons');
  row(!(await p.$('#t-lessons .c5-card')) && !(await p.$('#t-lessons .c5-link')) && !/\$67|\$47|\$27/.test(t), 'Offers: with no rows in the table, no offer card, no link and no course price show', 'none');
} catch (e) { row(false, 'Offers', String(e.message || e).split('\n')[0]); }

// ---------- links to one lesson: #lesson-<id> (js/deeplink.js) ----------
// The portal's buttons open app.leanguitarist.com/#lesson-<id>. Each case is its own context that keeps its
// storage across loads (unlike the walk's), with every Supabase request answered here.
// ---------- S2: the usage question, asked once (only where the app has it: this file runs against main too) ----------
if (process.env.CT_PROGRESS) console.error('[section: usage question]', Math.round((Date.now() - t0) / 1000), 's');
{
  const p = await makeWorker();
  try {
    const saved = [], hog = [];
    p.on('request', r => { if (/posthog\.com/.test(r.url())) hog.push(r.url()); });
    await p.route(/\/rest\/v1\/player_settings/, r => {
      const q = r.request();
      if (q.method() === 'GET') return /usage_data/.test(q.url()) ? r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: /vnd\.pgrst\.object/.test(q.headers()['accept'] || '') ? 'null' : '[]' }) : r.fallback();
      if (q.method() !== 'OPTIONS') { let b = {}; try { b = [].concat(JSON.parse(q.postData() || '{}'))[0]; } catch (_) {} if ('usage_data' in b) saved.push(b.usage_data); }
      return r.fallback();
    });
    await p.goto(base, { waitUntil: 'load' });
    if (await p.evaluate(() => !!(window.LGActivity && LGActivity.answer))) {
      const shown = await p.waitForSelector('#udAsk', { timeout: 8000 }).then(() => true, () => false);
      row(shown, 'Usage question: a player never asked sees the card', shown ? (await p.textContent('#udAskT')).slice(0, 90) : 'no card');
      await p.tap('#udNo', { timeout: 4000 }); await sleep(600);
      row(!(await p.$('#udAsk')) && saved.join() === 'false', 'Usage question: "Not now" puts the card away and saves the answer', `saved ${saved.join() || 'nothing'}`);
      row(hog.length === 0, 'Usage question: nothing is asked of PostHog before a Yes or after "Not now"', `${hog.length} requests`);
      row(p.__errs.length === 0, 'Usage question: no script errors', p.__errs.join(' | ') || 'none');
    }
  } catch (e) { row(false, 'Usage question checks', String(e.message || e).split('\n')[0]); }
  await p.__ctx.close();
}
if (process.env.CT_PROGRESS) console.error('[section: lesson links]', Math.round((Date.now() - t0) / 1000), 's');
try {
  const prod = { id: 9201, shelf: 'product', product: 'core-chord-formula', module: 'Module 1', position: 2, title: 'Link test course lesson', seconds: 100, vault: false, words: '<p>Words.</p>', downloads: [], links: [], practice_tool: null, practice_setting: null, practice_bpm: null, summary: null, chords: null, free: false };
  const token = () => { const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'); const exp = Math.floor(Date.now() / 1000) + 3600; return b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: BUYER.id, email: BUYER.email, role: 'authenticated', aud: 'authenticated', exp }) + '.click-test'; };
  const user = { id: BUYER.id, aud: 'authenticated', role: 'authenticated', email: BUYER.email, app_metadata: {}, user_metadata: {} };
  const errs = [];
  async function linkCase({ signedIn = true, owns = true } = {}) {
    const c = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    if (signedIn) await c.addInitScript(({ key, access, user }) => { try { if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ access_token: access, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'click-test-refresh', user })); } catch (_) {} }, { key: SB_KEY, access: token(), user });
    const J = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });
    await c.route('**/*', async r => {
      const req = r.request(), u = req.url(), m = req.method();
      if (/\/\.netlify\/scripts\/cdp|app\.netlify\.com\/cdp/.test(u)) return r.abort();
      if (/iframe\.mediadelivery\.net\//.test(u)) return r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' });
      if (/assets\.mediadelivery\.net\/playerjs\//.test(u)) return r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.playerjs={Player:function(){this.on=this.off=this.setCurrentTime=function(){}}};' });
      if (/supabase\.co\/(auth|rest)\/v1\//.test(u)) {
        if (m === 'OPTIONS') return J(r, {});
        if (/\/rpc\/my_products/.test(u)) { await sleep(1200); return J(r, owns ? ['core-chord-formula'] : []); } // the course arrives late
        if (/\/rest\/v1\/lessons\?/.test(u)) return J(r, /product=not\.is\.null/.test(u) ? (owns ? [prod] : []) : WALK_LESSONS);
        if (/\/rpc\/lesson_play/.test(u)) return J(r, { ok: true, signed: true, expires: Math.floor(Date.now() / 1000) + 21600, url: 'https://iframe.mediadelivery.net/embed/825533/link-test?token=x&expires=1' });
        if (/\/auth\/v1\/verify/.test(u)) return J(r, { access_token: token(), token_type: 'bearer', expires_in: 3600, refresh_token: 'click-test-refresh', user });
        return r.fulfill(buyerAnswer(req));
      }
      if (['GET', 'HEAD', 'OPTIONS'].includes(m)) return r.continue();
      held++; return r.fulfill({ status: 201, contentType: 'application/json', body: '[]' });
    });
    const open = async url => { const p = await c.newPage(); p.on('pageerror', e => errs.push(String(e.message || e).split('\n')[0])); await p.goto(url, { waitUntil: 'load' }); return p; };
    return { c, open };
  }
  const at = p => p.evaluate(() => ({ tab: (document.querySelector('.tab.active') || {}).id, title: (document.querySelector('#t-lesson.active h2') || {}).textContent || '', gate: document.getElementById('loginGate').style.display === 'flex', hash: location.hash, tuner: !!document.querySelector('#tunerView.show'), kept: Object.keys(localStorage).filter(k => k.indexOf('lg-wanted-lesson') === 0).map(k => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return { id: '?', at: 0 }; } }).sort((x, y) => x.at - y.at).map(v => v.id).join(',') }));
  const settle = async (p, tab) => { await p.waitForFunction(t => (document.querySelector('.tab.active') || {}).id === t && !Object.keys(localStorage).some(k => k.indexOf('lg-wanted-lesson') === 0), tab, { timeout: 8000 }).catch(() => {}); await sleep(300); return at(p); };
  const say = a => `tab ${a.tab}, "${a.title}", gate ${a.gate}, address "${a.hash}"`;
  // a tab the player is not looking at, and looking at it again (every page of a test browser counts as in front)
  const look = (p, on) => p.evaluate(on => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (on ? 'visible' : 'hidden') }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => !on }); document.dispatchEvent(new Event('visibilitychange')); }, on);
  const emailed = () => base + `#access_token=${token()}&expires_in=3600&refresh_token=click-test-refresh&token_type=bearer&type=magiclink`;
  const codeSignIn = async p => { await p.fill('#siEmail', BUYER.email); await p.tap('#siSend'); await p.waitForSelector('#siCode', { timeout: 8000 }); await p.fill('#siCode', '123456'); await p.tap('#siVerify'); await p.waitForFunction(() => document.getElementById('loginGate').dataset.screen === 'moved', null, { timeout: 10000 }); };

  let k = await linkCase(), p = await k.open(base + '#lesson-9101'), a = await settle(p, 't-lesson');
  row(a.tab === 't-lesson' && a.title === 'Walk test lesson one' && !a.gate && a.hash === '', 'Lesson link: signed in, a club lesson the player may watch opens', say(a));
  await p.evaluate(() => { switchTab('home'); location.hash = 'lesson-9201'; }); a = await settle(p, 't-lesson');
  row(a.title === 'Link test course lesson' && !!(await p.$('#flFrame')), 'Lesson link: followed on an open app, a course lesson that loads late opens with its player', say(a));
  for (const [id, what] of [[9102, 'a locked lesson'], [424242, 'an unknown number']]) {
    await p.evaluate(h => { switchTab('home'); location.hash = h; }, 'lesson-' + id); await sleep(2000); a = await at(p);
    row(a.tab === 't-lessons' && !a.gate && !a.kept && (await p.$$('#t-lessons .fl-row')).length >= 3, `Lesson link: ${what} stays on the Lessons tab`, say(a));
  }
  await p.evaluate(() => { switchTab('home'); location.hash = 'lessons'; }); await sleep(600); a = await at(p);
  row(a.tab === 't-lessons', 'Lesson link: #lessons still opens the Lessons tab', say(a));
  await p.evaluate(() => { location.hash = 'tuner'; }); await sleep(900); a = await at(p);
  row(a.tuner, 'Lesson link: #tuner still opens the tuner', `tuner ${a.tuner}`);
  await k.c.close();

  k = await linkCase({ owns: false }); p = await k.open(base + '#lesson-9201'); await sleep(3000); a = await at(p);
  row(a.tab === 't-lessons' && !a.title && !a.kept, "Lesson link: a course lesson the player doesn't own stays on the Lessons tab", say(a));
  await k.c.close();

  k = await linkCase({ signedIn: false }); p = await k.open(base + '#lesson-9201'); await sleep(1500); a = await at(p);
  row(a.gate && a.tab === 't-lessons' && !!a.kept, 'Lesson link: signed out, the gate shows and the lesson is kept', say(a));
  await codeSignIn(p); a = await settle(p, 't-lesson');
  await p.tap('#siBody .sibtn'); await sleep(300); a = await at(p);
  row(!a.gate && a.tab === 't-lesson' && a.title === 'Link test course lesson', 'Lesson link: after the 6-digit code, "Back to the app" shows the lesson', say(a));
  await k.c.close();

  k = await linkCase({ signedIn: false }); p = await k.open(base + '#lesson-9201'); await sleep(1500);
  // the emailed link: a new tab on the app's address without the lesson, the session in the hash
  const mail = await k.open(emailed());
  a = await settle(mail, 't-lesson');
  row(!a.gate && a.title === 'Link test course lesson' && !a.kept, 'Lesson link: after the emailed link, which drops the lesson from the address, it opens', say(a));
  await k.c.close();

  k = await linkCase({ signedIn: false });
  await k.c.addInitScript(() => { try { if (!sessionStorage.getItem('click-test-old')) { sessionStorage.setItem('click-test-old', '1'); localStorage.setItem('lg-wanted-lesson:clicktestold', JSON.stringify({ id: 9101, at: Date.now() - 61 * 60000 })); } } catch (_) {} });
  p = await k.open(emailed()); await p.waitForFunction(() => document.getElementById('loginGate').style.display !== 'flex', null, { timeout: 8000 }).catch(() => {}); await sleep(2000); a = await at(p);
  row(!a.gate && a.tab === 't-home' && !a.title && !a.kept, 'Lesson link: a lesson kept over an hour ago is forgotten, the emailed link opens Home', say(a));
  await k.c.close();

  // ----- two tabs (outside check round 3): a tab never erases or takes a lesson another tab was asked for -----
  // 1. the first tab is asked for a lesson signed out; the library, then another lesson, open in a second tab;
  //    the emailed sign-in link (a third tab) must still open the first tab's lesson
  k = await linkCase({ signedIn: false }); p = await k.open(base + '#lesson-9201'); await sleep(1500); await look(p, false);
  const lib = await k.open(base + '#lessons'); await sleep(1500); a = await at(lib);
  row(a.gate && a.tab === 't-lessons' && a.kept === '9201', 'Lesson link, two tabs: the library opened in a second tab leaves the first tab\'s lesson waiting', say(a) + `, waiting "${a.kept}"`);
  await lib.evaluate(() => { location.hash = 'lesson-9101'; }); await sleep(700); const both = (await at(lib)).kept;
  await lib.evaluate(() => { location.hash = 'lessons'; }); await sleep(700); a = await at(lib);
  row(both === '9201,9101' && a.kept === '9201', 'Lesson link, two tabs: the second tab asking for its own lesson, then the library, forgets only its own', `waiting "${both}", then "${a.kept}"`);
  await look(lib, false);
  const mail2 = await k.open(emailed()); a = await settle(mail2, 't-lesson');
  row(!a.gate && a.title === 'Link test course lesson' && !a.kept, 'Lesson link, two tabs: the emailed link still opens the first tab\'s lesson', say(a) + `, waiting "${a.kept}"`);
  await look(lib, true); await sleep(2000); a = await at(lib);
  row(!a.gate && a.tab === 't-lessons' && !a.title, 'Lesson link, two tabs: the library tab, signed in from the other tab, stays on the library', say(a));
  await k.c.close();

  // 2. the first tab is asked for a lesson signed out; the plain app opens in a second tab and the player signs in there
  k = await linkCase({ signedIn: false }); p = await k.open(base + '#lesson-9201'); await sleep(1500); await look(p, false);
  const plain = await k.open(base); await sleep(1500); a = await at(plain);
  row(a.gate && a.tab === 't-home' && a.kept === '9201', 'Lesson link, two tabs: the plain app opened in a second tab starts on Home behind the gate', say(a) + `, waiting "${a.kept}"`);
  await codeSignIn(plain); await plain.tap('#siBody .sibtn'); await sleep(2500); a = await at(plain);
  row(!a.gate && a.tab === 't-home' && !a.title && a.kept === '9201', 'Lesson link, two tabs: signing in on the plain app opens no lesson and leaves the first tab\'s waiting', say(a) + `, waiting "${a.kept}"`);
  await look(p, true); a = await settle(p, 't-lesson');
  row(!a.gate && a.title === 'Link test course lesson' && !a.kept, 'Lesson link, two tabs: the first tab opens its lesson when the player goes back to it', say(a) + `, waiting "${a.kept}"`);
  a = await at(plain);
  row(a.tab === 't-home' && !a.title, 'Lesson link, two tabs: the plain app still shows Home after that', say(a));
  await k.c.close();

  // 3. the tab that was asked reloads while signed out (a phone that dropped the tab while the player read the code)
  k = await linkCase({ signedIn: false }); p = await k.open(base + '#lesson-9201'); await sleep(1500);
  await p.reload({ waitUntil: 'load' }); await sleep(1500); a = await at(p);
  row(a.gate && a.tab === 't-lessons' && a.hash === '' && a.kept === '9201', 'Lesson link: the same tab reloading signed out keeps its lesson', say(a) + `, waiting "${a.kept}"`);
  await codeSignIn(p); a = await settle(p, 't-lesson'); await p.tap('#siBody .sibtn'); await sleep(300); a = await at(p);
  row(!a.gate && a.tab === 't-lesson' && a.title === 'Link test course lesson' && !a.kept, 'Lesson link: after that reload, the 6-digit code still opens the lesson', say(a));
  await k.c.close();
  // C5: the portal's "More from Lean Guitarist" button opens #more as a fresh page load
  const moreAt = pg => pg.evaluate(() => ({ tab: (document.querySelector('.tab.active') || {}).id, nav: (document.querySelector('#nav .on') || {}).id, hash: location.hash, gate: gateOpen(), cards: document.querySelectorAll('#t-more .c5-card a.c5-btn').length }));
  k = await linkCase({ owns: false }); p = await k.open(base + '#more'); await p.waitForFunction(() => document.querySelectorAll('#t-more .c5-card a.c5-btn').length > 5, null, { timeout: 9000 }).catch(() => {}); a = await moreAt(p);
  row(a.tab === 't-more' && a.nav === 'nav-lessons' && a.hash === '' && !a.gate && a.cards === 4, 'Offers: #more opened from cold, signed in, shows the offers under Lessons', JSON.stringify(a));
  await k.c.close();
  k = await linkCase({ signedIn: false, owns: false }); p = await k.open(base + '#more'); await sleep(1500); const g0 = await moreAt(p);
  await codeSignIn(p); await p.waitForFunction(() => document.querySelectorAll('#t-more .c5-card a.c5-btn').length > 5, null, { timeout: 9000 }).catch(() => {}); await p.tap('#siBody .sibtn').catch(() => {}); await sleep(400); a = await moreAt(p);
  row(g0.gate && a.tab === 't-more' && !a.gate && a.cards === 4, 'Offers: #more opened signed out shows the offers once the 6-digit code signs the player in', JSON.stringify([g0, a]));
  await k.c.close();
  // signed out, a lesson link and then #more in the same tab: the newest request wins, both as a fresh load and as a change of address
  for (const fresh of [true, false]) {
    k = await linkCase({ signedIn: false }); p = await k.open(base + '#lesson-9201'); await sleep(1200);
    const waited = await p.evaluate(() => LGDeepLink.wanted());
    if (fresh) { await p.goto('about:blank'); await p.goto(base + '#more', { waitUntil: 'load' }); } else await p.evaluate(() => { location.hash = '#more'; });
    await sleep(1200); await codeSignIn(p); await p.waitForFunction(() => document.querySelectorAll('#t-more .c5-card a.c5-btn').length > 3, null, { timeout: 9000 }).catch(() => {}); await p.tap('#siBody .sibtn').catch(() => {}); await sleep(3000); a = await moreAt(p);
    row(waited === 9201 && a.tab === 't-more' && !a.gate, `Offers: #more after a waiting lesson link, same tab (${fresh ? 'fresh load' : 'address changed'}): More shows, not the lesson`, JSON.stringify([waited, a]));
    await k.c.close();
  }
  row(!errs.length, 'Lesson link: no script error', errs.length ? errs.slice(0, 3).join(' | ') : 'none');
} catch (e) { row(false, 'Lesson links', String(e.message || e).split('\n')[0]); }

await finish();

async function finish() {
const ee = allErrs();
row(true, 'Page loads refused by the host', refused.loads ? `${refused.loads} refused and loaded again on a later try (Netlify limiting repeated loads)` : 'none');
row(ee.length === 0, 'Error log over the whole run', (ee.length ? ee.length + ' errors; different ones: ' + [...new Set(ee)].slice(0, 5).join(' | ') : 'empty') + (cutByReload ? `; ${cutByReload} save(s) cancelled by the test's own page reload, not counted` : ''));
await browser.close();
if (server) server.close();

// ---------- the table ----------
if (process.env.CT_PROGRESS) console.error('[results]', Math.round((Date.now() - t0) / 1000), 's');
const w = Math.min(70, Math.max(...rows.map(r => r[1].length)));
const secs = Math.round((Date.now() - t0) / 1000);
const heldTxt = `${held} writes held back in the browser${heldHosts.size ? ' (' + [...heldHosts].join(', ') + ')' : ''}`;
const hostTxt = server ? `, the app's host served ${served.requests} requests, ${(served.gz / 1e6).toFixed(1)} MB compressed (${(served.bytes / 1e6).toFixed(1)} MB as files)` : '';
const kind = LIGHT ? 'Light check' : 'Click test', good = LIGHT ? 'Every screen loads with no script error. No button was pressed.' : 'Every control works.';
console.log(`\n${kind} (${arg}, ${base}), ${LIGHT ? 'each screen once' : SAMPLE ? 'long lists sampled' : 'every row'}, ${rows.length} rows, ${screens} screens, ${heldTxt}, ${secs} s${hostTxt}\n`);
for (const [s, c, what] of rows) console.log(`${s}  ${c.padEnd(w)}  ${what}`);
// the failures again at the end, so they show even when a long log is cut
if (failed) { console.log(`\n${failed} ${LIGHT ? 'check' : 'control'}(s) failed:`); for (const [s, c, what] of rows) if (s === 'FAIL') console.log(`FAIL  ${c}  ${what}`); if (strayLoads.length) console.log(`\nPage loads outside fresh(), last 20 of ${strayLoads.length}:\n${strayLoads.slice(-20).join('\n')}`); }
else console.log('\n' + good);
if (process.env.GITHUB_STEP_SUMMARY) {
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${kind} (${arg}): ${failed ? failed + ' failed' : good}\n\n${base}, ${rows.length} rows, ${screens} screens, ${heldTxt}, ${secs} s${hostTxt}\n\n| Result | Control | What it did |\n|---|---|---|\n` + rows.map(r => `| ${r[0]} | ${r[1].replace(/\|/g, '/')} | ${r[2].replace(/\|/g, '/')} |`).join('\n') + '\n', { flag: 'a' });
}
// exit only once the table has been written out: a plain process.exit drops the end of a long table on a pipe (CI)
process.exitCode = failed ? 1 : 0;
process.stdout.write('', () => process.exit(process.exitCode));
}
