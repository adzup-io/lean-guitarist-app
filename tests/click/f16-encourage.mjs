// F16 click test: the encouragement email switch (js/encourage.js), in a real browser at phone size.
// Same method as click-test.mjs: serves this repo on this machine, signs in as a pretend buyer inside
// the test browser only, and answers every Supabase request itself, so nothing reaches Supabase and
// no email is sent. Two passes:
//   1. the app as shipped (EN_CFG.live is false): the account screen has no encouragement button,
//      and nothing else about it changed;
//   2. the app as it will be at switch-on: this test serves js/encourage.js with live:true (the file
//      on disk is not changed) and clicks every control on the new screen.
//   cd tests/click && npm ci && npx playwright install chromium && node f16-encourage.mjs
// It is a file of its own because the shared click-test.mjs is not this job's to edit; its rows move
// into click-test.mjs in the switch-on pull request.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SB_KEY = 'sb-xoyatbnihfnbovnstewu-auth-token';
const BUYER = { id: '00000000-0000-4000-8000-00000000c7e5', email: 'click-test-buyer@example.com' };
const rows = []; let failed = 0;
const row = (pass, control, what) => { rows.push([pass ? 'PASS' : 'FAIL', control, what]); if (!pass) failed++; };

let live = false;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = normalize(join(ROOT, p));
  if (!f.startsWith(ROOT) || /node_modules|\/\.git/.test(f)) { res.writeHead(404); return res.end(); }
  try {
    let body = await readFile(f);
    if (live && p === '/js/encourage.js') {
      const src = body.toString('utf8'), on = src.replace('const EN_CFG={live:false};', 'const EN_CFG={live:true};');
      if (on === src) throw new Error('EN_CFG line not found');
      body = Buffer.from(on);
    }
    res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;

const stop = setTimeout(() => { console.log('FAIL  the run took over 4 minutes and was stopped'); process.exit(1); }, 240000);
process.on('unhandledRejection', async e => { console.log('FAIL  the test itself stopped: ' + String((e && e.message) || e).split('\n')[0]); for (const r of rows) console.log(r[0] + '  ' + r[1] + ': ' + r[2]); try { await browser.close(); } catch (_) {} process.exit(1); });
const browser = await chromium.launch({ ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}), args: ['--autoplay-policy=no-user-gesture-required'] });
// What the pretend database holds for the buyer's settings row, what the app sent, and how it answers.
const db = { row: null, writes: [], zoneWrites: [], reads: 0, failRead: false, failWrite: false };
function answer(req) {
  const u = new URL(req.url()), m = req.method(), path = u.pathname;
  const json = (status, body) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }, body: body === undefined ? '' : JSON.stringify(body) });
  if (m === 'OPTIONS') return json(200, {});
  if (path.endsWith('/rpc/my_products')) return json(200, []);
  const user = { id: BUYER.id, aud: 'authenticated', role: 'authenticated', email: BUYER.email, app_metadata: { provider: 'email' }, user_metadata: {} };
  if (path.endsWith('/auth/v1/user')) return json(200, user);
  if (path.startsWith('/auth/')) return json(200, {});
  const table = path.split('/').pop();
  const one = /vnd\.pgrst\.object/.test(req.headers()['accept'] || '');
  if (table === 'player_settings') {
    if (m === 'GET') {
      if ((u.searchParams.get('select') || '') === 'encouragement_emails') db.reads++; // F14 reads the same row for the weekly goal; only F16's own read is counted
      if (db.failRead) return json(500, { message: 'f16 click test: read refused on purpose' });
      const want = (u.searchParams.get('select') || '*').split(',');
      const r = db.row ? Object.fromEntries(Object.entries(db.row).filter(([k]) => want.includes('*') || want.includes(k))) : null;
      if (one) return r ? json(200, r) : json(406, { code: 'PGRST116', details: 'The result contains 0 rows', hint: null, message: 'JSON object requested, multiple (or no) rows returned' });
      return json(200, r ? [r] : []);
    }
    let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (_) {}
    if (Array.isArray(b)) b = b[0] || {};
    // the time zone save is its own request, counted apart from the switch's saves
    if ('time_zone' in b) { db.zoneWrites.push(b); db.row = Object.assign({ show_points: false, weekly_goal_min: 70, encouragement_emails: true }, db.row || {}, b); return json(201, []); }
    db.writes.push({ method: m, on_conflict: u.searchParams.get('on_conflict'), prefer: req.headers()['prefer'] || '', body: b });
    if (db.failWrite) return json(403, { code: '42501', message: 'f16 click test: save refused on purpose' });
    db.row = Object.assign({ show_points: false, weekly_goal_min: 70, encouragement_emails: true }, db.row || {}, b);
    return json(201, []);
  }
  const out = m === 'GET' ? (table === 'access' ? [{ email: BUYER.email, first_name: 'Test' }] : []) : (table === 'progress' ? [{ user_id: BUYER.id }] : []);
  if (one) return out.length ? json(200, out[0]) : json(406, { code: 'PGRST116', details: 'The result contains 0 rows', hint: null, message: 'JSON object requested, multiple (or no) rows returned' });
  return json(m === 'GET' ? 200 : 201, out);
}
async function open() {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript(({ key, buyer }) => {
    if (sessionStorage.getItem('__f16')) return; sessionStorage.setItem('__f16', '1');
    const b64 = o => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
    const exp = Math.floor(Date.now() / 1000) + 30 * 86400;
    const user = { id: buyer.id, aud: 'authenticated', role: 'authenticated', email: buyer.email, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-11-01T00:00:00Z' };
    localStorage.setItem(key, JSON.stringify({ access_token: b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: buyer.id, email: buyer.email, role: 'authenticated', aud: 'authenticated', exp }) + '.click-test', token_type: 'bearer', expires_in: 30 * 86400, expires_at: exp, refresh_token: 'click-test-refresh', user }));
  }, { key: SB_KEY, buyer: BUYER });
  // fail closed: every Supabase request is answered here; any other write, to any address, is held back
  await ctx.route('**/*', route => {
    const req = route.request(), u = req.url();
    if (/supabase\.co\/(auth|rest)\/v1\//.test(u)) return route.fulfill(answer(req));
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method())) return route.continue();
    return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' });
  });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push('script error: ' + String(e.message || e).split('\n')[0]));
  page.on('console', m => { const t = m.text(), u = (m.location() && m.location().url) || ''; if (/on purpose/.test(t)) return; if (m.type() === 'error' && u.startsWith(base) && !/^Failed to load resource/.test(t)) errs.push('console error: ' + t.slice(0, 200)); });
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => document.getElementById('acctBtn') && document.getElementById('acctBtn').classList.contains('in'), null, { timeout: 20000 });
  // a first-run screen may be up for a new player: the account screen is opened the way its button does it
  const acct = async () => { await page.evaluate(() => openAcct()); await page.waitForFunction(() => document.getElementById('loginGate').dataset.screen === 'account' || /Sign out/.test(document.getElementById('siBody').textContent)); };
  const labels = () => page.evaluate(() => [...document.querySelectorAll('#siBody button')].filter(b => b.getBoundingClientRect().height > 0).map(b => b.textContent.trim() || b.getAttribute('role')));
  const toast = () => page.evaluate(() => { const t = document.getElementById('toast'); return t.classList.contains('show') ? t.textContent : ''; });
  const gateUp = () => page.evaluate(() => getComputedStyle(document.getElementById('loginGate')).display !== 'none');
  return { ctx, page, errs, acct, labels, toast, gateUp };
}
const tap = (page, sel) => page.locator(sel).first().click();

// ---------- 1. as shipped: no button, nothing else changed ----------
{
  const { ctx, page, errs, acct, labels } = await open();
  await acct();
  const l = await labels();
  row(!l.includes('Encouragement emails') && l.includes('Sign out') && l.includes('Practice reminder by email'), 'Account screen, as shipped', 'no encouragement button while EN_CFG.live is false; its buttons are ' + JSON.stringify(l));
  row(await page.evaluate(() => typeof enOpen === 'function' && EN_CFG.live === false), 'js/encourage.js', 'loaded by index.html, switched off');
  await page.waitForTimeout(4000);
  row(db.reads === 0 && db.writes.length === 0 && db.zoneWrites.length === 0, 'Supabase', 'as shipped the app neither reads nor writes the setting or the time zone');
  row(errs.length === 0, 'Script errors, as shipped', errs.length ? errs.join(' | ') : 'none');
  await ctx.close();
}

// ---------- 2. at switch-on ----------
live = true;
{
  const { ctx, page, errs, acct, labels, toast, gateUp } = await open();
  await acct();
  let l = await labels();
  row(l.includes('Encouragement emails') && l.indexOf('Encouragement emails') === l.indexOf('Sign out') - 1 && l.filter(x => x === 'Encouragement emails').length === 1, 'Account screen, at switch-on', 'the button shows once, just above Sign out: ' + JSON.stringify(l));
  await acct(); l = await labels();
  row(l.filter(x => x === 'Encouragement emails').length === 1, 'Account screen opened twice', 'still one button');

  await page.waitForFunction(() => !!localStorage.getItem('lg_en_zone'), null, { timeout: 15000 });
  const tz = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  row(db.zoneWrites.length === 1 && JSON.stringify(db.zoneWrites[0]) === JSON.stringify({ user_id: BUYER.id, time_zone: tz }), 'The time zone', 'saved once, with only the player\'s id and the device\'s zone: ' + JSON.stringify(db.zoneWrites[0]));
  await page.evaluate(() => enSaveZone()); await page.waitForTimeout(500);
  row(db.zoneWrites.length === 1, 'The time zone', 'not saved again while it is the same');
  // another device saved a different zone since; this device, on its next visit, puts its own zone back
  db.row = Object.assign({}, db.row, { time_zone: 'Europe/Oslo' });
  await page.evaluate(() => { enZoneSeen = ''; return enSaveZone(); }); await page.waitForTimeout(500);
  row(db.zoneWrites.length === 2 && db.zoneWrites[1].time_zone === tz, 'The time zone', 'another device changed it: this device reads the account\'s value and saves its own zone again');
  await page.evaluate(() => { enZoneSeen = ''; return enSaveZone(); }); await page.waitForTimeout(500);
  row(db.zoneWrites.length === 2, 'The time zone', 'a new visit with the account already right: read, not written');
  db.row = null; // back to a player with no saved switch, for the rows below

  // a new player: no settings row, so the switch shows on
  await tap(page, '#enOpenBtn');
  await page.waitForSelector('#enSw');
  const state = () => page.evaluate(() => ({ screen: document.getElementById('loginGate').dataset.screen, title: document.getElementById('siTitle').textContent, on: document.getElementById('enSw') && document.getElementById('enSw').getAttribute('aria-checked'), label: document.getElementById('enLbl') && document.getElementById('enLbl').textContent, text: document.getElementById('siBody').innerText }));
  let s = await state();
  row(s.screen === 'encourage' && s.title === 'Encouragement emails' && s.on === 'true', 'Encouragement emails (button)', 'opens the screen; with no saved setting the switch is on');
  row(/At most 1 of these a day and 2 a week/.test(s.text) && /Practice reminders have their own switch/.test(s.text) && s.text.includes('Sent to ' + BUYER.email), 'The screen', 'says what the emails are, the limit, that reminders are separate, and the address they go to');
  const sw = await page.evaluate(() => { const e = document.getElementById('enSw'), r = e.getBoundingClientRect(); return { role: e.getAttribute('role'), named: !!document.getElementById(e.getAttribute('aria-labelledby')), w: r.width, h: r.height }; });
  row(sw.role === 'switch' && sw.named, 'The switch', 'a real switch with a name for screen readers (' + Math.round(sw.w) + ' by ' + Math.round(sw.h) + ' px)');

  await tap(page, '#enSw'); s = await state();
  row(s.on === 'false' && db.writes.length === 0, 'The switch, tapped', 'turns off on screen; nothing is saved until Save');
  await tap(page, '#enSaveBtn');
  await page.waitForFunction(() => document.getElementById('toast').classList.contains('show'));
  let w = db.writes[0] || {};
  row(db.writes.length === 1 && w.method === 'POST' && w.on_conflict === 'user_id' && /merge-duplicates/.test(w.prefer) && JSON.stringify(w.body) === JSON.stringify({ user_id: BUYER.id, encouragement_emails: false }), 'Save (off)', 'one save of only the player\'s own id and the switch: ' + JSON.stringify(w.body));
  row((await toast()) === 'Saved. Encouragement emails are off' && !(await gateUp()), 'Save (off)', 'says "Saved. Encouragement emails are off" and goes back to the app');

  // reopened: the saved setting shows
  await acct(); await tap(page, '#enOpenBtn'); await page.waitForSelector('#enSw'); s = await state();
  row(s.on === 'false', 'Reopened', 'the switch shows off, as saved');
  await tap(page, '#enSw'); await tap(page, '#enSaveBtn');
  await page.waitForFunction(() => document.getElementById('toast').textContent === 'Saved. Encouragement emails are on');
  w = db.writes[1] || {};
  row(db.writes.length === 2 && w.body.encouragement_emails === true && db.row.weekly_goal_min === 70, 'Save (on)', 'saves the switch back on and says so');

  // the keyboard
  await acct(); await tap(page, '#enOpenBtn'); await page.waitForSelector('#enSw');
  await page.focus('#enSw'); await page.keyboard.press('Space'); s = await state();
  row(s.on === 'false', 'The switch, by keyboard', 'Space turns it off');
  await page.keyboard.press('Enter'); s = await state();
  row(s.on === 'true' && await page.evaluate(() => document.activeElement && document.activeElement.id === 'enSw'), 'The switch, by keyboard', 'Enter turns it back on, and the keyboard stays on the switch');

  // Back to the app leaves the saved setting alone
  await tap(page, '#enSw');
  await page.locator('#siBody button', { hasText: 'Back to the app' }).click();
  row(!(await gateUp()) && db.writes.length === 2, 'Back to the app', 'closes the screen without saving the change');
  { // a stale screen: the emails were switched off somewhere else (the unsubscribe link in an email) while this screen showed on
    const keep = db.row, n0 = db.writes.length;
    db.row = Object.assign({ show_points: false, weekly_goal_min: 70 }, db.row || {}, { encouragement_emails: true });
    await acct(); await tap(page, '#enOpenBtn'); await page.waitForSelector('#enSw');
    db.row = Object.assign({}, db.row, { encouragement_emails: false });
    await tap(page, '#enSaveBtn'); await page.waitForTimeout(800);
    const st = await state();
    row(db.writes.length === n0 && st.on === 'false' && st.screen === 'encourage', 'A stale screen', 'switched off elsewhere while it showed on: Save writes nothing, the switch now shows off, and the player is asked to check it');
    await tap(page, '#enSaveBtn'); await page.waitForTimeout(800);
    row(!(await gateUp()) && db.writes.length === n0, 'Save with the switch untouched', 'closes the screen and writes nothing');
    db.row = keep;
  }

  // the save is refused
  db.failWrite = true;
  await acct(); await tap(page, '#enOpenBtn'); await page.waitForSelector('#enSw'); await tap(page, '#enSw'); await tap(page, '#enSaveBtn');
  await page.waitForFunction(() => /Couldn't save/.test(document.getElementById('toast').textContent));
  s = await state();
  row(s.screen === 'encourage' && s.on === 'false' && (await gateUp()) && !(await page.evaluate(() => document.getElementById('enSaveBtn').disabled)), 'Save, when the save fails', 'says "Couldn\'t save. Please try again", stays on the screen with the choice kept and Save ready again');
  db.failWrite = false;
  await tap(page, '#enSaveBtn');
  await page.waitForFunction(() => /Saved\. Encouragement emails are off/.test(document.getElementById('toast').textContent));
  row(db.row.encouragement_emails === false, 'Save, tried again', 'saves');

  // the loading screen has a way out
  await ctx.route(/rest\/v1\/player_settings\?select=encouragement_emails/, async route => { await new Promise(r => setTimeout(r, 3000)); route.fallback(); });
  await acct(); await tap(page, '#enOpenBtn');
  await page.waitForFunction(() => /Loading your setting/.test(document.getElementById('siBody').textContent));
  l = await labels();
  await page.locator('#siBody button', { hasText: 'Back to the app' }).click();
  const closed = !(await gateUp());
  await page.waitForTimeout(3500);
  row(JSON.stringify(l) === JSON.stringify(['Back to the app']) && closed && !(await gateUp()), 'While the setting loads', 'Back to the app closes the screen, and the late answer does not bring it back');
  await ctx.unroute(/rest\/v1\/player_settings\?select=encouragement_emails/);

  // the setting cannot be read
  db.failRead = true;
  await acct(); await tap(page, '#enOpenBtn');
  await page.waitForFunction(() => /couldn't load this setting/.test(document.getElementById('siBody').textContent));
  l = await labels();
  row(JSON.stringify(l) === JSON.stringify(['Try again', 'Back to the app']), 'When the setting cannot be loaded', 'says so and offers Try again and Back to the app (no switch that could save a wrong value)');
  db.failRead = false;
  await page.locator('#siBody button', { hasText: 'Try again' }).click(); await page.waitForSelector('#enSw'); s = await state();
  row(s.on === 'false', 'Try again', 'loads the saved setting (off)');

  // the rest of the account screen still works
  await acct(); await page.locator('#siBody button', { hasText: 'Practice reminder by email' }).click();
  await page.waitForFunction(() => document.getElementById('loginGate').dataset.screen !== 'account');
  row(await page.evaluate(() => !document.getElementById('enOpenBtn')), 'Practice reminder by email', 'still opens its own screen, with no encouragement button on it');
  // nothing wider than the phone
  await acct(); await tap(page, '#enOpenBtn'); await page.waitForSelector('#enSw');
  const wide = await page.evaluate(() => [...document.querySelectorAll('#siBody *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1).length);
  row(wide === 0, 'The screen at 375 px wide', 'nothing runs off the side');
  row(errs.length === 0, 'Script errors, at switch-on', errs.length ? errs.join(' | ') : 'none');
  await ctx.close();
}

clearTimeout(stop); await browser.close(); server.close();
for (const r of rows) console.log(r[0] + '  ' + r[1] + ': ' + r[2]);
console.log(failed ? failed + ' FAILED' : 'all pass (' + rows.length + ' rows)');
process.exit(failed ? 1 : 0);
