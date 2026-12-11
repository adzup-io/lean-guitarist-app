// F13 real sign-in check on a preview (not part of CI): the done-means test in docs/001-app-next-version-prd.md
// (row F13). Signs in the test account through the app test link on two separate browsers (two devices),
// uses the app's own controls (the practice timer on Home, a 21-day plan day on Practice, Sign out), and
// reads every request the app sends to PostHog: both devices send their events under the same person (the
// account number), no request carries an email, a name or a sign-in token, signing out starts a new
// anonymous person, and recordings follow the 1-in-5 rule. The plan day it ticks is unticked again.
// Key read from ~/.adzup_lea112_test_link_key.   node f13-real.mjs <preview address> [evidence folder]
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const base = process.argv[2];
const shots = process.argv[3] || '.';
const key = readFileSync(process.env.HOME + '/.adzup_lea112_test_link_key', 'utf8').trim();
const out = []; let fails = 0;
const row = (ok, what, d = '') => { out.push((ok ? 'PASS ' : 'FAIL ') + what + (d ? '  ' + d : '')); console.log(out[out.length - 1]); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch();
const errs = [];

function decode(req) {
  let buf; try { buf = req.postDataBuffer(); } catch { return []; }
  if (!buf || !buf.length) return [];
  let txt = '';
  try { txt = gunzipSync(buf).toString('utf8'); } catch { txt = buf.toString('utf8'); }
  if (/^data=/.test(txt)) { try { txt = Buffer.from(decodeURIComponent(txt.slice(5)), 'base64').toString('utf8'); } catch {} }
  try { const j = JSON.parse(txt); return { events: Array.isArray(j) ? j : (j.batch || [j]), raw: txt }; } catch { return { events: [], raw: txt }; }
}

async function device(name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  const sent = [];
  p.on('pageerror', e => errs.push(name + ': ' + String(e.message)));
  p.on('request', req => {
    const u = req.url();
    if (!/\.i\.posthog\.com\//.test(u) || req.method() !== 'POST') return;
    const d = decode(req);
    sent.push({ url: u, events: d.events || [], raw: d.raw || '' });
  });
  await p.goto('https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=' + encodeURIComponent(key) + '&to=' + encodeURIComponent(base));
  await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && typeof accessOk !== 'undefined' && accessOk, null, { timeout: 90000 });
  await p.waitForFunction(() => window.posthog && window.posthog.__loaded, null, { timeout: 30000 });
  await sleep(2500);
  return { ctx, p, sent, name };
}
const evs = d => d.sent.flatMap(s => s.events);
const named = (d, n) => evs(d).filter(e => e.event === n);

const A = await device('device A');
const uid = await A.p.evaluate(() => sbUser.id);
const email = await A.p.evaluate(() => sbUser.email);
row(/^[0-9a-f-]{36}$/.test(uid), 'Device A: signed in on the preview through the test link', 'account number ' + uid.slice(0, 8) + '…');
const snip = await A.p.evaluate(() => ({ has: !!window.posthog, loaded: !!(window.posthog && window.posthog.__loaded), act: !!window.LGActivity }));
row(snip.has && snip.loaded && snip.act, 'Device A: PostHog (Netlify snippet) and js/activity.js are both running on the preview');
row(await A.p.evaluate(() => posthog.get_distinct_id()) === uid, 'Device A: PostHog knows this player by the account number only (distinct id = account number)');

// the practice timer on Home, run for just over a minute with the real buttons
await A.p.click('#nav-home'); await sleep(800);
await A.p.click('#hmTimerBtn'); await sleep(64000); await A.p.click('#hmTimerBtn'); await sleep(4000);
await A.p.evaluate(() => posthog.flush && posthog.flush()); await sleep(3000);
const pl = named(A, 'practice_logged');
row(pl.length >= 1 && pl.some(e => e.properties.kind === 'timer' && e.properties.seconds >= 60), 'Device A: Start and Pause on the Home timer send practice_logged with kind and seconds', pl.map(e => `${e.properties.kind} ${e.properties.seconds}s`).join(', '));

const B = await device('device B');
row(await B.p.evaluate(() => posthog.get_distinct_id()) === uid, 'Device B (a second browser, its own storage): the same person, by the same account number');
// a 21-day plan day, ticked with the real row on the Practice screen, then unticked
await B.p.click('#nav-practice'); await sleep(800);
const dayN = await B.p.evaluate(() => { for (let d = 21; d >= 1; d--) if (!practiceDone[d]) return d; return 0; });
await B.p.locator(`.day:has(.num:text-is("${dayN}"))`).first().click(); await sleep(1500);
await B.p.locator(`.day:has(.num:text-is("${dayN}"))`).first().click(); await sleep(1500);
await B.p.evaluate(() => posthog.flush && posthog.flush()); await sleep(3000);
const tk = named(B, 'plan_day_ticked');
row(tk.length >= 1 && tk.some(e => e.properties.day === dayN), `Device B: ticking plan day ${dayN} sends plan_day_ticked (unticked again after)`, tk.map(e => 'day ' + e.properties.day).join(', ') || 'none (already ticked today?)');

for (const d of [A, B]) {
  const opened = named(d, 'app_opened');
  row(opened.length >= 1, `${d.name}: app_opened sent on opening`, opened.map(e => 'signed_in ' + e.properties.signed_in).join(', '));
  const mine = evs(d).filter(e => ['practice_logged', 'plan_day_ticked', '$identify', '$pageview'].includes(e.event) || e.event === 'app_opened');
  const ids = [...new Set(mine.filter(e => e.event !== 'app_opened').map(e => e.properties.distinct_id))];
  row(ids.length === 1 && ids[0] === uid, `${d.name}: every app event after sign-in is under the account number`, ids.map(x => x.slice(0, 8) + '…').join(', '));
  const all = d.sent.map(s => s.raw).join('\n');
  const local = email.split('@')[0];
  row(!all.includes(email) && !all.includes(local) && !/eyJ[A-Za-z0-9_-]{20,}\./.test(all) && !/access_token=(?!\[removed\])/.test(all),
    `${d.name}: no request to PostHog carries the email, its name part or a sign-in token`, `${d.sent.length} requests, ${evs(d).length} events read`);
  const setKeys = evs(d).flatMap(e => Object.keys(Object.assign({}, e.$set, e.$set_once, e.properties && e.properties.$set, e.properties && e.properties.$set_once)));
  row(!setKeys.some(k => /^(\$?email|\$?name|first_name|last_name)$/i.test(k)), `${d.name}: no email or name person property`, [...new Set(setKeys)].join(', ') || 'none');
  const rec = await d.p.evaluate(() => ({ sid: posthog.get_session_id(), on: !!(posthog.sessionRecordingStarted && posthog.sessionRecordingStarted()), want: LGActivity._oneIn(posthog.get_session_id(), 5), cfg: posthog.config.session_recording }));
  row(rec.want || !rec.on, `${d.name}: recording follows the 1-in-5 rule for this session (${rec.want ? 'chosen' : 'not chosen'}, recording ${rec.on ? 'on' : 'off'})`, 'mask ' + (rec.cfg && rec.cfg.maskTextSelector));
}

// sign out on device B with the real button: a new anonymous person
await B.p.evaluate(() => openAcct()); await sleep(800);
await B.p.getByRole('button', { name: 'Sign out' }).first().click(); await sleep(3000);
const after = await B.p.evaluate(() => ({ id: posthog.get_distinct_id(), signed: !!sbUser }));
row(!after.signed && after.id !== uid, 'Device B: Sign out resets PostHog (a new anonymous id, not the account number)', after.id.slice(0, 8) + '…');

await A.p.screenshot({ path: shots + '/f13-deviceA.png' }); await B.p.screenshot({ path: shots + '/f13-deviceB-signed-out.png' });
const resp = [...A.sent, ...B.sent].map(s => s.url.replace(/\?.*/, '')).filter((v, i, a) => a.indexOf(v) === i);
row(errs.length === 0, 'No script errors on either device', errs.join(' | '));
console.log('PostHog endpoints used: ' + resp.join(', '));
writeFileSync(shots + '/f13-real.txt', out.join('\n') + '\n');
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
await browser.close();
process.exit(fails ? 1 : 0);
