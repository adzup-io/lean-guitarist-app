// F9 click test: serves this branch on this machine and plays a signed-in club member through the chord drill
// with real taps, the AI notes question and its switch. Supabase and the n8n job are answered
// by the test itself, so nothing is sent anywhere and no AI model is called.
//   cd tests/click && npm ci && node f9-real.mjs [folder for screenshots]
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, normalize, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = normalize(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const shots = process.argv[2] || '';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = normalize(join(ROOT, p)); if (!f.startsWith(ROOT) || /node_modules|\/\.git/.test(f)) { res.writeHead(404); return res.end(); }
  try { const body = await readFile(f); res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(body); }
  catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const out = []; const row = (ok, what, d = '') => { out.push((ok ? 'PASS ' : 'FAIL ') + what + (d ? '  ' + d : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const BUYER = { id: '7a1f3c5e-0000-4000-8000-00000000f9f9', email: 'f9-click-test@example.com' };
const SB_KEY = 'sb-xoyatbnihfnbovnstewu-auth-token';
const ymd = n => { const d = new Date(Date.now() + n * 86400000); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
// earlier scores on this phone for another pair, so "what your coach has seen improve" has something to show
const OLD = [[-6, 8], [-4, 10], [-1, 15]].map(([n, c], i) => ({ id: '0000000' + i + '-0000-4000-8000-000000000000', d: ymd(n), k: 'drill', l: 'G-D', n: { changes: c, seconds: 60 }, t: null, at: ymd(n) + 'T08:00:00.000Z', u: BUYER.id, st: 1 }));

const browser = await chromium.launch({ ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}), args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
await ctx.addInitScript(({ key, buyer, old }) => {
  if (sessionStorage.getItem('f9-seeded')) return; sessionStorage.setItem('f9-seeded', '1');
  localStorage.clear();
  const b64 = o => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
  const user = { id: buyer.id, aud: 'authenticated', role: 'authenticated', email: buyer.email, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-11-01T00:00:00Z' };
  localStorage.setItem(key, JSON.stringify({ access_token: b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: buyer.id, email: buyer.email, role: 'authenticated', aud: 'authenticated', exp }) + '.f9-click-test', token_type: 'bearer', expires_in: 30 * 86400, expires_at: exp, refresh_token: 'f9-click-test-refresh', user }));
  localStorage.setItem('lg_ob_started:' + buyer.id, '1');   // past the Day 1 welcome
  localStorage.setItem('lg_meas', JSON.stringify(old));
  localStorage.setItem('lg_drill_pair', JSON.stringify('G-C'));
}, { key: SB_KEY, buyer: BUYER, old: OLD });

// ---------- the test's own answers: Supabase (a club member on the buyer list) and the n8n job ----------
const outside = []; const calls = []; let answer = () => ({ status: 200, body: { note: null } });
const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }, body: body === undefined ? '' : JSON.stringify(body) });
await ctx.route('**/*', async route => {
  const req = route.request(), u = new URL(req.url()), m = req.method();
  if (u.origin === new URL(base).origin) return route.continue();
  if (/cdn\.jsdelivr\.net$/.test(u.host)) return route.continue();                       // supabase-js, pinned in index.html
  if (/fonts\.(googleapis|gstatic)\.com$/.test(u.host)) return route.fulfill({ status: 200, contentType: 'text/css', body: '' }); // the app's web font: not needed here
  if (/supabase\.co$/.test(u.host)) {
    if (m === 'OPTIONS') return route.fulfill(json(200, {}));
    const user = { id: BUYER.id, aud: 'authenticated', role: 'authenticated', email: BUYER.email, app_metadata: { provider: 'email' }, user_metadata: {} };
    if (u.pathname.endsWith('/auth/v1/user')) return route.fulfill(json(200, user));
    // a token refresh is answered as a real one is, or supabase-js signs the player out
    if (u.pathname.endsWith('/auth/v1/token') || u.pathname.endsWith('/auth/v1/verify')) return route.fulfill(json(200, { access_token: 'f9-click-test', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'f9-click-test-refresh', user }));
    if (u.pathname.startsWith('/auth/')) return route.fulfill(json(200, {}));
    const table = u.pathname.split('/').pop(), one = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
    if (u.pathname.endsWith('/rpc/my_products')) return route.fulfill(json(200, []));
    const rows = m !== 'GET' ? (table === 'progress' ? [{ user_id: BUYER.id }] : []) : table === 'access' ? [{ email: BUYER.email, first_name: 'Test', club_until: new Date(Date.now() + 10 * 864e5).toISOString(), club_status: 'active', founder: false, library_granted: false }] : [];
    if (one) return route.fulfill(rows.length ? json(200, rows[0]) : json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }));
    return route.fulfill(json(m === 'GET' ? 200 : 201, rows));
  }
  if (/\/webhook\/lea112-coach-note-/.test(u.pathname)) {
    if (m === 'OPTIONS') return route.fulfill(json(200, {}));
    calls.push({ auth: req.headers()['authorization'] || '', body: req.postData() || '' });
    const a = answer(JSON.parse(req.postData() || '{}'));
    if (a.never) return;                                                                 // no answer at all: the app must not wait for it
    return route.fulfill(json(a.status, a.body));
  }
  outside.push(m + ' ' + u.host + u.pathname.slice(0, 40));
  return route.fulfill(json(200, {}));
});

const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e.message)));
await p.goto(base);
await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && typeof accessOk !== 'undefined' && accessOk, null, { timeout: 30000 });
await p.evaluate(async () => { try { await LGClub.refresh(); } catch (_) {} try { closeSignin(); } catch (_) {} }); await sleep(600);
const loaded = await p.evaluate(() => ({ coach: typeof LGCoach === 'object', wrapped: !!(window.msAdd && window.msAdd.f9), css: [...document.styleSheets].some(s => /css\/f9\.css/.test(s.href || '')), url: LGCoach.cfg.url }));
row(loaded.coach && loaded.wrapped && loaded.css && /^https:\/\/n8n\.srv895579\.hstgr\.cloud\/webhook\/lea112-coach-note-[0-9a-f]{16}$|^$/.test(loaded.url), "F9's three files load in the app with no error, with the n8n job's address (or none: AI notes off for everyone)", JSON.stringify(loaded));

const txt = s => p.evaluate(s => (document.querySelector(s) || {}).innerText || '', s);
const noteText = () => txt('#drResult .f9-note .f9-text');
// One full drill minute with real taps: Start, 4 count-in clicks, a tap per change, then the minute ends.
async function drillMinute(changes, first) {
  await p.tap(first ? '#drStart' : '#drAgain');
  await p.clock.fastForward(4400);
  await p.waitForSelector('#drTap:not([disabled])', { timeout: 5000 });
  for (let i = 0; i < changes; i++) await p.tap('#drTap');
  await p.clock.fastForward(61000);
  await p.waitForSelector('#drResult', { timeout: 5000 });
  await sleep(150);
}

// ---------- to the drill by the app's own buttons ----------
await p.tap('#nav-tools'); await sleep(300);
const tool = p.locator('#toolList button', { hasText: 'Chord drill' }).first();
row(await tool.count() === 1, 'Tools lists the chord drill for a club member');
await tool.tap(); await sleep(400);
row(await p.evaluate(() => document.getElementById('t-drill').classList.contains('active')), 'Tapping it opens the Chord Change Drill');
if (await p.locator('#drTapMode').count()) { await p.tap('#drTapMode'); await sleep(150); }
await p.clock.install();
await p.evaluate(() => { LGCoach.cfg.url = ''; });
row(await p.evaluate(() => plSignedIn() && msView('drill').length === 3), 'The player is signed in, with 3 earlier scores for another pair on this phone');

// ---------- 1. no n8n address: the rules write the note, nothing is sent ----------
await drillMinute(14, true);
let t = await noteText();
row(t === '14 changes between G and C in your first minute. That is your starting line for this pair.', 'Drill, 14 taps, no n8n address: the coach note shows under the result, written by the rules', t);
row(calls.length === 0, 'and nothing was sent to n8n', String(calls.length));
row(/Coach note/i.test(await txt('#drResult .f9-note')) && await p.evaluate(() => { const c = document.querySelector('#drResult .f9-note'); return c.getAttribute('role') === 'status' && getComputedStyle(c).borderLeftStyle === 'solid'; }), 'The card is labelled "Coach note", is announced to screen readers and takes its style from css/f9.css');
if (shots) await p.screenshot({ path: shots + '/f9-drill-rules-note.png', fullPage: true });
await p.evaluate(() => renderDrill()); await sleep(150);
row(await noteText() === t, 'The note stays when the drill screen redraws itself');

// ---------- 2. the n8n job answers: its note shows, and only numbers went out ----------
await p.evaluate(() => { LGCoach.cfg.url = 'https://n8n.srv895579.hstgr.cloud/webhook/lea112-coach-note-click-test'; sb.auth.getSession = async () => ({ data: { session: { access_token: 'f9-click-test-token' } } }); });
// the question comes first: nothing leaves before a yes
await p.waitForSelector('#udAsk', { timeout: 5000 });
await p.evaluate(() => renderDrill()); await sleep(150);
row(await p.locator('.f9-ask').count() === 0, 'While the usage data question is on the screen, the AI notes question waits');
await p.tap('#udNo'); await sleep(150);
const check = (l, n) => p.evaluate(([l, n]) => { msAdd('chordcheck', l, { strings: 5, rings: n, muted: [], wrong: [], missed: [] }, null); }, [l, n]);
await p.evaluate(() => renderDrill()); await sleep(150);
row(/Want AI to write your coach notes\?/.test(await txt('#drResult .f9-ask')), 'With no answer yet, the question shows under the note', (await txt('#drResult .f9-ask')).replace(/\s+/g, ' '));
if (shots) await p.screenshot({ path: shots + '/f9-question.png', fullPage: true });
await check('C', 4); await sleep(200);
row(calls.length === 0, 'Before an answer, an exercise sends nothing');
await p.locator('#drResult .f9-ask button', { hasText: 'Not now' }).tap(); await sleep(150);
await check('C', 3); await sleep(200);
row(await p.locator('.f9-ask').count() === 0 && calls.length === 0 && /3 of 5 strings/.test(await p.evaluate(() => LGCoach.notes()[0].text)), 'Not now: the question goes, nothing is sent and the rules still write the note');
await p.evaluate(() => { localStorage.removeItem('lg_f9_ai'); renderDrill(); }); await sleep(150);
await p.locator('#drResult .f9-ask button', { hasText: 'Yes' }).tap(); await sleep(150);
row(await p.locator('.f9-ask').count() === 0 && calls.length === 0, 'Yes: the question goes; the next exercise is the first one sent');
const AI = '16 changes between G and C, up 2 on your best of 14. Keep each change clean tomorrow.';
answer = () => ({ status: 200, body: { note: AI } });
await drillMinute(16); await sleep(300);
t = await noteText();
row(t === AI, 'Drill, 16 taps, the n8n job answers: its note shows under the result', t);
row(/written by AI/i.test(await txt('#drResult .f9-note .k')), 'and it is labelled as written by AI', await txt('#drResult .f9-note .k'));
const sent = calls.length ? JSON.parse(calls[0].body) : {};
row(calls.length === 1 && calls[0].auth === 'Bearer f9-click-test-token', 'One request went to n8n, with the sign-in token in the header', calls.length + ' ' + (calls[0] || {}).auth);
row(JSON.stringify(Object.keys(sent).sort()) === '["f","id","k","l","v"]' && sent.k === 'drill' && sent.l === 'G-C' && JSON.stringify(sent.f) === JSON.stringify({ v: 16, ear: 0, n: 1, prev: 14, best: 14, avg: 14 }),
  'What was sent: the kind, the chord pair and whole numbers only (16 today, 1 earlier score, last 14, best 14, average 14)', calls.length ? calls[0].body : '');
row(calls.length === 1 && !/example\.com|Test|f9-click-test@/.test(calls[0].body) && Object.values(sent.f || {}).every(Number.isInteger), 'No email, no name and no text in it');
if (shots) await p.screenshot({ path: shots + '/f9-drill-ai-note.png', fullPage: true });

// ---------- 3. the answer breaks a wording rule: the rules write the note ----------
answer = () => ({ status: 200, body: { note: 'You made 99 changes today, amazing work. Keep going and stay clean.' } });
await drillMinute(17); await sleep(300);
t = await noteText();
row(t === '17 changes between G and C, up 1 on your best of 16. Your hands are learning this change.', 'The n8n job answers with a number that is not in the facts: that note is refused and the rules write it', t);

// ---------- 4. no answer in time: the rules note at once, with "AI is writing your note..." under it until 15 seconds ----------
answer = () => ({ never: true });
await drillMinute(17);
const waiting = await noteText(), line = () => txt('#drResult .f9-wait'), l0 = await line();
await p.clock.fastForward(14000); await sleep(300);
const l1 = await line();                                                                  // 14 seconds in: the app still waits
await p.clock.fastForward(1300); await sleep(400);
t = await noteText(); const l2 = await line();
row(waiting === t && l0 === 'AI is writing your note...' && l1 === l0 && l2 === '' && t === '17 changes between G and C, level with your best. One more clean change next time sets a new mark.', 'The n8n job does not answer: the rules note shows at once and stays, and "AI is writing your note..." goes after 15 seconds', waiting + ' | ' + [l0, l1, l2].join(' -> '));

// ---------- 5. the n8n job fails ----------
answer = () => ({ status: 500, body: { message: 'error' } });
await drillMinute(12); await sleep(300);
t = await noteText();
row(t === '12 changes between G and C today, and your best is 17. A slower minute is normal, so keep the changes clean and build the speed again.', 'The n8n job fails: the rules note shows, with no error on the screen', t);
row(calls.length === 4, 'One request for each of the 4 drills played with the address set, none repeated', String(calls.length));

// ---------- 6. the other kinds, saved the way their features save them (no microphone here, so no taps) ----------
await p.evaluate(() => { window.__u = LGCoach.cfg.url; LGCoach.cfg.url = ''; });
const others = await p.evaluate(() => {
  msAdd('chordcheck', 'G', { strings: 6, rings: 5, muted: ['A'], wrong: [], missed: [] }, null);
  msAdd('strum', 'Basic', { c: 1, on: 39, of: 48, e: 5, l: 3, m: 1, r: 2, x: 0, p: 'basic', md: 's' }, 90);
  msAdd('take', '', { s: 30 }, null);
  return LGCoach.notes().slice(0, 2).map(n => n.k + ': ' + n.text);
});
row(JSON.stringify(others) === JSON.stringify(['strum: On the beat for 39 of 48 strums at 90 beats a minute. Most of the others came early, so let the click lead you.', 'chordcheck: 5 of 6 strings rang on G. The A string is the one to watch: pick it on its own and check no other finger touches it.']),
  "A chord check and a strum run (F8's numbers) each get a note; a take gets none", JSON.stringify(others));

// ---------- 7. what your coach has seen improve ----------
await p.clock.resume?.().catch(() => {});
await p.tap('#nav-home'); await sleep(300);
await p.locator('.hm-stat').first().tap(); await sleep(400);
const imp = await txt('#f9Improve');
row(await p.evaluate(() => document.getElementById('t-ready').classList.contains('active')) && /What your coach has seen improve/.test(imp), 'Home, tap the day streak: the Campfire Ready screen shows "What your coach has seen improve"', imp.replace(/\s+/g, ' ').slice(0, 90));
row(/G \u2194 D changes: 8 to 15 a minute since \d+ (November|December|January)\./.test(imp) && /G \u2194 C changes: 14 to 12|G \u2194 C/.test(imp) === false, 'It lists G \u2194 D (8 to 15 a minute, from the earlier days) and not G \u2194 C, played on one day only', imp.replace(/\s+/g, ' ').slice(0, 200));
row(/Your latest coach note/.test(imp) && /never record or send sound/.test(imp), 'with the latest coach note and the line that no sound is recorded or sent');
if (shots) await p.screenshot({ path: shots + '/f9-improve.png', fullPage: true });

await p.evaluate(() => { LGCoach.cfg.url = window.__u; LGCoach.renderImprove(); });
row(await p.getAttribute('#f9AiSw', 'aria-checked') === 'true', 'The "AI coach notes" switch shows on after the yes');
if (shots) await p.locator('#f9Improve').screenshot({ path: shots + '/f9-switch.png' });
const late = await p.evaluate(async () => { // two checks close together, the first one's AI answer coming last; then a drill inside the routine
  const real = window.fetch, wait = ms => new Promise(r => setTimeout(r, ms)); let n = 0;
  window.fetch = async (u, o) => { if (u !== LGCoach.cfg.url) return real(u, o); const first = ++n === 1, f = JSON.parse(o.body).f; await wait(first ? 700 : 100); return new Response(JSON.stringify({ note: `${f.rings} of 6 strings rang on this check. Pick each string slowly.` })); };
  msAdd('chordcheck', 'G', { strings: 6, rings: 3, muted: ['A', 'D', 'B'], wrong: [], missed: [] }, null);
  msAdd('chordcheck', 'G', { strings: 6, rings: 5, muted: ['A'], wrong: [], missed: [] }, null);
  await wait(1200); const two = LGCoach.notes().slice(0, 2).map(x => x.src + ': ' + x.text.slice(0, 4)).join(', '), asked = n;
  const rt = window.rtRunning; dr.fromRoutine = true; window.rtRunning = () => true;
  msAdd('drill', 'G-C', { changes: 9, seconds: 60 }, null); await wait(300);
  const routine = LGCoach.notes()[0].src + ', asked ' + (n - asked); window.rtRunning = rt; dr.fromRoutine = false; window.fetch = real;
  return { two, routine };
});
row(late.two === 'ai: 5 of, ai: 3 of', 'Two checks close together: a late AI note stays in its own place, so the newest check has the latest note', late.two);
row(late.routine === 'rules, asked 0', 'A drill inside the routine: the note the app writes, and no AI call for a screen that closes after 6 seconds', late.routine);
await p.tap('#f9AiSw'); await sleep(150); await check('C', 5); await sleep(200);
row(await p.getAttribute('#f9AiSw', 'aria-checked') === 'false' && calls.length === 4, 'Switched off: the next exercise sends nothing', String(calls.length));

row(errs.length === 0, 'No script error on any screen', errs.slice(0, 3).join(' | '));
row(outside.length === 0, 'Nothing went to any address other than the app, Supabase and the n8n job (all answered by the test)', outside.slice(0, 3).join(' | '));

await browser.close(); server.close();
console.log(out.join('\n'));
const failed = out.filter(l => l.startsWith('FAIL')).length;
console.log(failed ? failed + ' FAILED' : 'all ' + out.length + ' passed');
process.exit(failed ? 1 : 0);
