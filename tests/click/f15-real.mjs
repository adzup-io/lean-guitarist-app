// F15 real check (not part of CI): the weekly board's "done means" on a Netlify preview, against the live database,
// with three real test accounts signed in through the app test link (docs/app-test-link.md).
//   BASE=https://deploy-preview-<PR>--leanguitar.netlify.app/ node tests/click/f15-real.mjs [screenshot folder]
// After a merge, the same check on the live app: BASE=https://app.leanguitarist.com/
// Player A (club test buyer) joins under the first name on record; player B (as=buyer) joins under a nickname;
// player C (as=founder) does not join. A logs 3 hours today (only 2 may count). Then B leaves, and C's key is used to try
// to read the others' practice rows and emails. At the end A leaves too, so the shared test accounts are off the board.
// The practice rows it adds stay in the test accounts (players have no delete on practice rows), so no check rests on
// the accounts' earlier practice: the 2-hour check compares the board with A's own rows read at the time.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const shots = process.argv[2] || '';
const base = process.env.BASE || '';
if (!/^https:\/\/(deploy-preview-\d+--leanguitar\.netlify\.app|app\.leanguitarist\.com)\/$/.test(base)) { console.error('BASE must be a leanguitar deploy preview or https://app.leanguitarist.com, ending in /'); process.exit(2); }
const key = (process.env.LEA112_TEST_LINK_KEY || readFileSync(process.env.HOME + '/.adzup_lea112_test_link_key', 'utf8')).trim();
const out = []; let fails = 0; const row = (ok, what, d = '') => { if (!ok) fails++; out.push((ok ? 'PASS ' : 'FAIL ') + what + (d ? '  ' + d : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch();
const home = new URL(base).origin;
async function signIn(as) {
  const r = await fetch('https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=' + encodeURIComponent(key) + '&to=' + encodeURIComponent(base.replace(/\/$/, '')) + (as === 'club' ? '' : '&as=' + as), { redirect: 'manual' });
  const loc = r.headers.get('location') || ''; const hash = loc.slice(loc.indexOf('#'));
  if (r.status !== 302 || !hash) throw new Error(as + ': test link ' + r.status);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await ctx.route('**/*', route => { const q = route.request(); if (q.isNavigationRequest() && q.frame() === q.frame().page().mainFrame() && new URL(q.url()).origin !== home) return route.abort('blockedbyclient'); return route.continue(); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e.message)));
  await p.goto(base + hash);
  if (new URL(p.url()).origin !== home) throw new Error(as + ': page left ' + home);
  await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && typeof accessOk !== 'undefined' && accessOk, null, { timeout: 60000 });
  await p.evaluate(() => { localStorage.setItem('lg_ob_started:' + sbUser.id, '1'); });
  return { p, ctx, errs, as };
}
const shot = async (P, n) => { if (shots) { try { await P.p.screenshot({ path: shots + '/' + n + '.png', fullPage: true }); } catch (_) {} } };
// the board as the player sees it on the Progress tab: "name|minutes|me"
async function seen(P) {
  await P.p.evaluate(async () => { switchTab('ready'); await bdLoad(true); });
  await P.p.waitForFunction(() => !bd.loading, null, { timeout: 20000 }); await sleep(400);
  return P.p.evaluate(() => [...document.querySelectorAll('#bdBox .bd-row')].map(r => {
    const n = r.querySelector('.bd-nm'); const nm = n ? n.childNodes[0].textContent.trim() : '';
    return nm + '|' + ((r.querySelector('.bd-mn') || {}).innerText || '').trim() + (r.classList.contains('me') ? '|me' : '');
  }));
}
async function rpc(P) { return P.p.evaluate(async () => { const r = await sb.rpc('practice_board'); return r.error ? { error: r.error.code + ' ' + r.error.message } : r.data; }); }
async function joinAs(P, style, nick) {
  await P.p.evaluate(() => bdOpenSettings());
  await P.p.waitForSelector('#bdJoinSw:not([disabled])', { timeout: 20000 });
  if (await P.p.getAttribute('#bdJoinSw', 'aria-checked') !== 'true') await P.p.click('#bdJoinSw');
  await P.p.check('#bdStyle-' + style);
  if (nick) await P.p.fill('#bdNick', nick);
  const shown = await P.p.evaluate(() => (document.getElementById('bdShown') || {}).innerText || '');
  await P.p.click('#bdSaveBtn'); await sleep(2000);
  return shown;
}
async function leave(P) {
  await P.p.evaluate(() => bdOpenSettings());
  await P.p.waitForSelector('#bdJoinSw:not([disabled])', { timeout: 20000 });
  if (await P.p.getAttribute('#bdJoinSw', 'aria-checked') === 'true') await P.p.click('#bdJoinSw');
  await P.p.click('#bdSaveBtn'); await sleep(2000);
}

// the code the preview serves is this checkout's: js/board.js on the preview must match the file here byte for byte
{ const { createHash } = await import('node:crypto'); const { execSync } = await import('node:child_process');
  const here = readFileSync(new URL('../../js/board.js', import.meta.url)); const there = Buffer.from(await (await fetch(base + 'js/board.js', { cache: 'no-store' })).arrayBuffer());
  const h = b => createHash('sha256').update(b).digest('hex').slice(0, 12);
  const head = execSync('git rev-parse --short HEAD', { cwd: new URL('../..', import.meta.url) }).toString().trim();
  row(h(here) === h(there), 'the site serves this checkout\'s js/board.js (commit ' + head + ')', 'here ' + h(here) + ', preview ' + h(there)); }
const A = await signIn('club'), B = await signIn('buyer'), C = await signIn('founder');
const ids = {};
for (const P of [A, B, C]) ids[P.as] = await P.p.evaluate(() => ({ id: sbUser.id, email: sbUser.email }));
row(ids.club.id !== ids.buyer.id && ids.buyer.id !== ids.founder.id, 'three different test players signed in on the site (live database)', Object.values(ids).map(x => x.email).join(', '));

// each player's board choice before the run, put back at the end
const prior = {};
for (const P of [A, B, C]) prior[P.as] = await P.p.evaluate(async () => { const r = await sb.from('player_settings').select('on_board,board_name_style,nickname,board_first,board_initial,time_zone').eq('user_id', sbUser.id).maybeSingle(); if (r.error) throw new Error('could not read the board choice before the run: ' + r.error.message); return r.data || null; });
// whatever happens below, each account's board choice is put back as it was
async function restore() {
  for (const P of [A, B, C]) {
    const res = await P.p.evaluate(async pr => {
      const row = pr ? Object.assign({}, pr, { user_id: sbUser.id }) : { user_id: sbUser.id, on_board: false, board_name_style: 'first', nickname: null, board_first: null, board_initial: null, time_zone: null };
      const r = await sb.from('player_settings').upsert(row, { onConflict: 'user_id' }); return r.error ? r.error.message : 'ok';
    }, prior[P.as]).catch(e => String(e.message || e));
    row(res === 'ok', P.as + ': board choice put back as it was before the run', res);
  }
}
try {
// start from a clean board for these three
for (const P of [A, B, C]) await P.p.evaluate(async () => { await sb.from('player_settings').upsert({ user_id: sbUser.id, on_board: false }, { onConflict: 'user_id' }); });

// A logs 3 hours today (two rows of 90 minutes); only 2 hours may count
await A.p.evaluate(async () => {
  const d = new Date(); const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  for (let i = 0; i < 2; i++) { const r = await sb.from('practice_log').insert({ id: crypto.randomUUID(), user_id: sbUser.id, day, kind: 'timer', seconds: 5400 }); if (r.error) throw new Error(r.error.message); }
});
// B logs 20 minutes today
await B.p.evaluate(async () => {
  const d = new Date(); const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const r = await sb.from('practice_log').insert({ id: crypto.randomUUID(), user_id: sbUser.id, day, kind: 'timer', seconds: 1200 }); if (r.error) throw new Error(r.error.message);
});
// C logs 10 minutes today but never joins
await C.p.evaluate(async () => {
  const d = new Date(); const day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const r = await sb.from('practice_log').insert({ id: crypto.randomUUID(), user_id: sbUser.id, day, kind: 'timer', seconds: 600 }); if (r.error) throw new Error(r.error.message);
});

const shownA = await joinAs(A, 'first');
const shownB = await joinAs(B, 'nickname', 'Strum Tester');
const recA = await A.p.evaluate(() => bdRecordFirst(bd.record));
row(/You'll show as/.test(shownA) && /Strum Tester/.test(shownB), 'A joins under the first name on record, B under a nickname', `A: "${shownA}" (record "${recA}"); B: "${shownB}"`);

const sA = await seen(A), sB = await seen(B), sC = await seen(C);
await shot(A, 'f15-A-board'); await shot(C, 'f15-C-board');
const nameA = recA || '';
const onBoard = s => s.map(x => x.split('|')[0]);
row(onBoard(sC).includes(nameA) && onBoard(sC).includes('Strum Tester') && sC.length === 2,
  'the two joined players show with their chosen names (seen by the third player)', sC.join(', '));
const rC = await rpc(C);
row(Array.isArray(rC) && rC.length === 2 && !rC.some(r => r.me), 'the player not joined never shows (no row of their own, 2 rows in all)', JSON.stringify(rC));
const aRow = (Array.isArray(rC) ? rC : []).find(r => r.name === nameA);
// A's own rows this week (A may read its own): what the board should show with and without the cap
const mine = await A.p.evaluate(async () => {
  const d = new Date(); const dow = (d.getDay() + 6) % 7; const m = new Date(d); m.setDate(d.getDate() - dow);
  const iso = x => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  const r = await sb.from('practice_log').select('day,kind,seconds').eq('user_id', sbUser.id).gte('day', iso(m)).lte('day', iso(d));
  const per = {}; for (const x of r.data || []) if (x.kind !== 'tick') per[x.day] = (per[x.day] || 0) + x.seconds;
  const capped = Math.round(Object.values(per).reduce((t, v) => t + Math.min(v, 7200), 0) / 60), raw = Math.round(Object.values(per).reduce((t, v) => t + v, 0) / 60);
  return { per, capped, raw };
});
row(!!aRow && aRow.minutes === mine.capped && mine.raw > mine.capped && sA.some(x => x.endsWith('|me')),
  'minutes over 2 hours a day are not counted: the board shows the capped total, not the logged total', `board ${aRow && aRow.minutes} min; capped ${mine.capped}, logged ${mine.raw}, per day ${JSON.stringify(mine.per)}`);
row(Object.keys(rC[0] || {}).sort().join(',') === 'days,me,minutes,name,place,players', 'the board returns only place, name, minutes, days, me and players', Object.keys(rC[0] || {}).join(','));

// B leaves: gone at once for everyone. C has the board open on the Progress tab while B leaves.
const openBefore = await seen(C);
await leave(B);
const afterA = await rpc(A), sB2 = await seen(B);
row(Array.isArray(afterA) && !afterA.some(r => r.name === 'Strum Tester') && !sB2.some(x => x.endsWith('|me')), 'leaving the board removes the player at once (the next read, by another player and by them)', JSON.stringify(afterA) + '; B sees ' + sB2.join(', '));
await shot(B, 'f15-B-left');
// C's open board at the app's own one-minute refresh: no test call, just wait for the timer (at most about 2 minutes)
await C.p.waitForFunction(() => ![...document.querySelectorAll('#bdBox .bd-row .bd-nm')].some(n => n.childNodes[0].textContent.trim() === 'Strum Tester'), null, { timeout: 130000 }).catch(() => {});
const openAfter = await C.p.evaluate(() => [...document.querySelectorAll('#bdBox .bd-row .bd-nm')].map(n => n.childNodes[0].textContent.trim()));
row(openBefore.some(x => x.startsWith('Strum Tester|')) && !openAfter.includes('Strum Tester'), "a board already open on another player's screen drops the player who left by itself, at the app's minute refresh", 'before: ' + openBefore.join(', ') + '; after: ' + openAfter.join(', '));

// another screen takes the place of the board settings while they load: they stay closed and leave nothing behind
const took = await C.p.evaluate(async () => {
  bdOpenSettings(); showSignin('account'); await bd.p; await new Promise(r => setTimeout(r, 300));
  const o = { screen: document.getElementById('loginGate').dataset.screen, draft: !!bdDraft }; closeSignin(); return o;
});
row(took.screen === 'account' && !took.draft, 'board settings replaced by another screen while loading do not open again by themselves', JSON.stringify(took));
// the same once they have loaded, and when a save fails after another screen has taken their place
const later = await C.p.evaluate(async () => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), screen = () => document.getElementById('loginGate').dataset.screen, o = {};
  bdOpenSettings(); await bd.p; await wait(300); o.loaded = !!(bdDraft && bdDraft.ready);
  showSignin('account'); o.open = bdSettingsOpen(); o.draft = !!bdDraft;
  bdOpenSettings(); await bd.p; await wait(300);
  const from = sb.from, log = LGOps.logError; o.logged = 0; LGOps.logError = () => { o.logged++; };   // the made-up failure stays out of the app's error log
  sb.from = () => ({ upsert: async () => { await wait(300); return { error: { message: 'test: no connection' } }; } });
  try { const s = bdSave(); showSignin('account'); await s; } finally { sb.from = from; LGOps.logError = log; }
  o.afterFail = screen(); o.draftAfterFail = !!bdDraft; closeSignin(); return o;
});
row(later.loaded && !later.open && !later.draft && later.afterFail === 'account' && !later.draftAfterFail && later.logged === 1, 'settings replaced after loading, or during a save that fails, leave the other screen alone', JSON.stringify(later));

// C's key: no other player's practice rows or emails
const priv = await C.p.evaluate(async ([a, b]) => {
  const pl = await sb.from('practice_log').select('user_id').in('user_id', [a, b]);
  const pl2 = await sb.from('practice_log').select('user_id').neq('user_id', sbUser.id).limit(5);
  const ac = await sb.from('access').select('email');
  const ps = await sb.from('player_settings').select('user_id,nickname').neq('user_id', sbUser.id);
  return { pl: pl.error ? 'error' : pl.data.length, pl2: pl2.error ? 'error' : pl2.data.length, ac: ac.error ? 'error ' + ac.error.code : ac.data.map(r => r.email), ps: ps.error ? 'error' : ps.data.length };
}, [ids.club.id, ids.buyer.id]);
row(priv.pl === 0 && priv.pl2 === 0 && priv.ps === 0 && Array.isArray(priv.ac) && priv.ac.length === 1 && priv.ac[0] === ids.founder.email.toLowerCase(),
  "a player's key cannot read another player's email, practice rows or board settings", JSON.stringify(priv));

// tidy: A leaves too, then each player's board choice is put back as it was before the run
await leave(A);
const end = await rpc(C);
row(Array.isArray(end) && end.length === 0, 'the test players are off the board at the end of the checks', JSON.stringify(end));
  const nm = await C.p.evaluate(async () => { const o = {}; for (const n of ['Harshit', 'Nazir', 'Dick', 'Kikuko', 'Shit', 'Nazi', 'F-u-c-k', 'Fück', 'Big-Dick']) { const r = await sb.rpc('board_name_ok', { p_name: n }); o[n] = r.error ? r.error.message : r.data; } return o; });
  row(nm.Harshit === true && nm.Nazir === true && nm.Dick === true && nm.Kikuko === true && nm.Shit === false && nm.Nazi === false && nm['F-u-c-k'] === false && nm['Fück'] === false && nm['Big-Dick'] === false, 'the live database has the latest name check: real first names kept (Harshit, Nazir, Dick, Kikuko), rude ones refused', JSON.stringify(nm));
} catch (e) { row(false, 'the run stopped early', String(e.message || e).split('\n')[0]); }
finally { await restore(); }
for (const P of [A, B, C]) row(P.errs.length === 0, P.as + ': no page errors', P.errs.join(' | '));
await browser.close();
console.log(out.join('\n')); console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
