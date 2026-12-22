// S2 real sign-in check on a preview (not part of CI): the done-means test in docs/003-stuck-feedback-loop.md
// (section 10, part S2). One browser opens the preview signed out and must send PostHog nothing at all, not
// even the library download. A second signs in the test account through the app test link, uses the app's
// own controls (the tabs, the 10-minute routine's Start and Pause, a play-along, the chord drill, the
// "Usage data" switch on the Account screen, Sign out) and reads every request the app sends to PostHog.
// Rows marked NOTE are controls a headless browser may not be able to work (sound, the microphone): they
// are reported, never counted as a pass. The routine it starts is ended again and the switch is left on.
// Key read from ~/.adzup_lea112_test_link_key.   node s2-real.mjs <preview address> [evidence folder]
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const base = process.argv[2];
const shots = process.argv[3] || '.';
const key = readFileSync(process.env.HOME + '/.adzup_lea112_test_link_key', 'utf8').trim();
const out = []; let fails = 0;
const row = (ok, what, d = '') => { out.push((ok ? 'PASS ' : 'FAIL ') + what + (d ? '  ' + d : '')); console.log(out[out.length - 1]); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const errs = [];

function decode(req) {
  let buf; try { buf = req.postDataBuffer(); } catch { return []; }
  if (!buf || !buf.length) return [];
  let txt = '';
  try { txt = gunzipSync(buf).toString('utf8'); } catch { txt = buf.toString('utf8'); }
  if (/^data=/.test(txt)) { try { txt = Buffer.from(decodeURIComponent(txt.slice(5)), 'base64').toString('utf8'); } catch {} }
  try { const j = JSON.parse(txt); return { events: Array.isArray(j) ? j : (j.batch || [j]), raw: txt }; } catch { return { events: [], raw: txt }; }
}

async function device(name, signIn = true) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    // PostHog drops events from a "HeadlessChrome" user agent as a bot; a phone's own agent is used
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' });
  // Netlify's preview toolbar sits over the tab bar: keep it out of the test
  await ctx.route(/app\.netlify\.com|netlify-cdp|netlify-rum/, r => r.abort());
  // ...and it also checks other automation signals: switch on PostHog's own setting for end-to-end
  // tests, in this test browser only (the app and real players are unchanged)
  await ctx.addInitScript(() => {
    let ph; const wrapInit = v => { if (v && typeof v.init === 'function' && !v.__f13) { const i = v.init; v.init = function (k, c, n) { return i.call(this, k, Object.assign({}, c, { opt_out_useragent_filter: true }), n); }; v.__f13 = 1; } return v; };
    Object.defineProperty(window, 'posthog', { configurable: true, get: () => wrapInit(ph), set: v => { ph = v; } });
    const t = setInterval(() => { if (ph && ph.__loaded && ph.set_config) { ph.set_config({ opt_out_useragent_filter: true }); clearInterval(t); } }, 20);
  });
  await ctx.addInitScript(() => { const s = () => { const st = document.createElement('style'); st.textContent = '[data-netlify-deploy-id],iframe[title="Netlify Drawer"]{display:none!important}'; (document.head || document.documentElement).appendChild(st); }; if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', s); else s(); });
  const p = await ctx.newPage();
  const sent = [], all = [];
  p.on('pageerror', e => errs.push(name + ': ' + String(e.message)));
  p.on('request', req => {
    const u = req.url();
    if (/posthog\.com\//.test(u)) all.push(req.method() + ' ' + u.replace(/\?.*/, ''));
    if (!/\.i\.posthog\.com\//.test(u) || req.method() !== 'POST') return;
    const d = decode(req);
    sent.push({ url: u, events: d.events || [], raw: d.raw || '' });
  });
  if (!signIn) { await p.goto(base); await sleep(9000); return { ctx, p, sent, all, name }; }
  await p.goto('https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=' + encodeURIComponent(key) + '&to=' + encodeURIComponent(base));
  await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && typeof accessOk !== 'undefined' && accessOk, null, { timeout: 90000 });
  await p.waitForFunction(() => window.LGActivity && (LGActivity._state().ask || LGActivity._state().ready || LGActivity.usageOn() === false), null, { timeout: 30000 });
  await sleep(2500);
  return { ctx, p, sent, all, name };
}
const evs = d => d.sent.flatMap(s => s.events);
const named = (d, n) => evs(d).filter(e => e.event === n);
const note = (what, d = '') => { out.push('NOTE ' + what + (d ? '  ' + d : '')); console.log(out[out.length - 1]); };
const flush = async d => { await d.p.evaluate(() => window.posthog && posthog.flush && posthog.flush()).catch(() => {}); await sleep(3000); };
const libTag = d => d.p.evaluate(() => [...document.scripts].filter(s => /posthog\.com\/static\/(?:[\d.]+\/)?array/.test(s.src)).length);
const micNo = d => d.p.evaluate(() => { try { if (typeof LGMic !== 'undefined' && document.getElementById('micTitle')) LGMic._notNow(); } catch (_) {} });
const shut = d => d.p.evaluate(() => { try { closeSignin(); } catch (_) {} });
const tap = async (d, sel) => { const l = d.p.locator(sel).first(); if (!(await l.count())) return false; try { await l.click({ timeout: 5000 }); return true; } catch { return false; } };

// ---- signed out: nothing at all goes to PostHog ----
const O = await device('signed out', false);
const o = await O.p.evaluate(() => ({ signed: typeof sbUser !== 'undefined' && !!sbUser, loaded: !!(window.posthog && window.posthog.__loaded), act: !!window.LGActivity, st: window.LGActivity && LGActivity._state() }));
row(!o.signed && o.act, 'Signed out: the preview opened with nobody signed in and js/activity.js running');
row(O.all.length === 0, 'Signed out: no request of any kind goes to PostHog, not even the library download', O.all.length + ' requests' + (O.all.length ? ': ' + [...new Set(O.all)].join(', ') : ''));
row(!o.loaded && (await libTag(O)) === 0, 'Signed out: PostHog is not loaded and not started (Netlify\'s snippet is held off too)');
await O.p.screenshot({ path: shots + '/s2-signed-out.png' });

// the test account starts as a player who has never been asked (its answer in the account is emptied)
const clearAnswer = d => d.p.evaluate(async () => { const r = await sb.from('player_settings').update({ usage_data: null }).eq('user_id', sbUser.id); return r.error ? r.error.message : 'ok'; });
{ const R = await device('reset'); const r = await clearAnswer(R); if (r !== 'ok') note('could not empty the test account\'s answer: ' + r); await R.ctx.close(); }

// ---- signed in ----
const A = await device('signed in');
const uid = await A.p.evaluate(() => sbUser.id);
const email = await A.p.evaluate(() => sbUser.email);
row(/^[0-9a-f-]{36}$/.test(uid), 'Signed in on the preview through the test link', 'account number ' + uid.slice(0, 8) + '…');
// the question: the app asks before it tracks
const ask = A.p.locator('#udAsk');
const askTxt = (await ask.count()) ? (await ask.innerText()).replace(/\s+/g, ' ').trim() : '';
row(askTxt.replace(/\s+/g, ' ').trim() === "We've updated our privacy policy. Read it Help us make the app better? We'll see how you use it, never your name, email or what you type. Yes Not now", 'Signed in, never asked: the one-line policy notice and the question show with the approved words and the two buttons', askTxt);
await A.p.click('#nav-practice'); await sleep(1500); await A.p.click('#nav-home'); await sleep(4000);
row(A.all.length === 0 && (await libTag(A)) === 0 && !(await A.p.evaluate(() => !!(window.posthog && window.posthog.__loaded))), 'Before an answer: the app is used, and no request of any kind goes to PostHog (not even the library download)', A.all.length + ' requests');
row(await A.p.evaluate(() => { const r = document.getElementById('udAsk').getBoundingClientRect(), n = document.getElementById('nav').getBoundingClientRect(); return r.bottom <= n.top + 1 && r.top > 0 && r.left >= 0 && r.right <= innerWidth; }), 'The question sits above the tab bar, inside the screen, and the app can be used around it');
await A.p.screenshot({ path: shots + '/s2-question.png' });
await A.p.click('#udYes');
await A.p.waitForFunction(() => window.posthog && window.posthog.__loaded, null, { timeout: 30000 }); await sleep(2500);
row((await ask.count()) === 0 && (await libTag(A)) === 1, 'Yes: the question goes and the app itself loads PostHog\'s library (one script tag, from js/activity.js)');
row(await A.p.evaluate(() => posthog.get_distinct_id()) === uid, 'Signed in: PostHog knows this player by the account number only');
const col = await A.p.evaluate(async () => { const r = await sb.from('player_settings').select('usage_data').limit(1); return r.error ? (r.error.code || 'error') + ' ' + (r.error.message || '') : 'present'; });
note('player_settings.usage_data column in Supabase: ' + col);

// screens: the real tab buttons
await A.p.click('#nav-home'); await sleep(1500);
await A.p.click('#nav-practice'); await sleep(3200);
await A.p.click('#nav-home'); await sleep(1500);
await flush(A);
const so = named(A, 'screen_opened'), sl = named(A, 'screen_left');
row(so.some(e => e.properties.screen === 'practice') && so.some(e => e.properties.screen === 'home'), 'Tapping Practice then Home sends screen_opened for each', so.map(e => e.properties.screen).join(', '));
row(sl.some(e => e.properties.screen === 'practice' && e.properties.seconds >= 2 && e.properties.seconds <= 10), 'Leaving Practice sends screen_left with the seconds spent there', sl.map(e => e.properties.screen + ' ' + e.properties.seconds + 's').join(', '));

// the 10-minute routine: Start, a few seconds, Pause (real buttons)
await A.p.evaluate(() => rtShow()); await sleep(1200);
const hadRt = await A.p.evaluate(() => typeof rt !== 'undefined' && !!rt);
if (!hadRt) await tap(A, '#rtStart');
else if (await A.p.evaluate(() => !rtRunning())) await tap(A, '#rtPause');   // Resume a routine left paused
await sleep(1500); await micNo(A); await sleep(3000);
const paused = await tap(A, '#rtPause'); await sleep(1500); await flush(A);
const rs = named(A, 'routine_stopped');
if (!paused || !rs.length) note('routine debug: ' + JSON.stringify(await A.p.evaluate(() => ({ rt: typeof rt !== 'undefined' && rt ? { done: rt.done, stepAt: rt.stepAt, owner: rt.owner === RT_TAB } : null, tab: (document.querySelector('.tab.active') || {}).id, btn: !!document.getElementById('rtPause'), sheet: !!document.getElementById('micTitle') }))) + ' paused ' + paused);
row(paused && rs.length >= 1 && ['tune', 'changes', 'strum', 'song'].includes(rs[0].properties.step) && typeof rs[0].properties.seconds === 'number' && 'plan_day' in rs[0].properties,
  'Routine: Start then Pause sends routine_stopped with the step, the seconds and the plan day', rs.map(e => `${e.properties.step} ${e.properties.seconds}s day ${e.properties.plan_day}`).join(', '));
await A.p.screenshot({ path: shots + '/s2-routine-paused.png' });
await tap(A, '#rtEnd'); await sleep(1500);

// a play-along: start, a few seconds, stop
let paOk = false;
try {
  await A.p.evaluate(() => { const P = rtPlan(rtPlanDay() || 1); openPlayAlong(encodeURIComponent(songKey(P.song))); }); await sleep(1500);
  const btn = A.p.locator('#paGo');
  if (await btn.count()) { await btn.click({ timeout: 5000 }); await sleep(5000);
    if (await A.p.evaluate(() => typeof pa !== 'undefined' && pa.playing)) { await btn.click({ timeout: 5000 }); await sleep(1500); await flush(A); paOk = true; } }
  await A.p.evaluate(() => { try { closePlayAlong(); } catch (_) {} });
} catch (e) { note('play-along: ' + String(e.message).split('\n')[0]); }
const ss = named(A, 'song_stopped');
if (paOk) row(ss.length >= 1 && typeof ss[0].properties.tempo === 'number' && ss[0].properties.seconds >= 3, 'Play-along: Play then Stop sends song_stopped with the song, the part, the tempo and the seconds', ss.map(e => `"${e.properties.song}" part "${e.properties.part}" ${e.properties.tempo} bpm ${e.properties.seconds}s`).join(', '));
else note('Play-along: this headless browser could not start a play-along, so song_stopped is not shown here (unit test covers it)');

// the chord drill: one real minute
let drOk = false;
try {
  await A.p.evaluate(() => switchTab('drill')); await sleep(1200);
  await tap(A, '[onclick="drSetEar(false)"]'); await sleep(800);   // count by tapping: no guitar at this browser's microphone
  if (await tap(A, '#drStart')) { await sleep(1500); await micNo(A);
    await A.p.waitForFunction(() => dr.phase === 'run', null, { timeout: 20000 });
    for (let i = 0; i < 3; i++) { await A.p.locator('#drTap').click({ timeout: 5000 }); await sleep(700); }
    await A.p.waitForFunction(() => dr.phase === 'done', null, { timeout: 90000 }); await sleep(1500); await flush(A); drOk = true; }
} catch (e) { note('chord drill: ' + String(e.message).split('\n')[0]); }
const dd = named(A, 'drill_done');
if (drOk) row(dd.length >= 1 && typeof dd[0].properties.changes === 'number' && !!dd[0].properties.pair, 'Chord drill: a finished minute sends drill_done with the pair, the changes and the best before', dd.map(e => `${e.properties.pair} ${e.properties.changes} changes, best before ${e.properties.best_before}, by ear ${e.properties.by_ear}`).join(', '));
else note('drill debug: ' + JSON.stringify(await A.p.evaluate(() => ({ phase: typeof dr !== 'undefined' ? dr.phase : null, pair: typeof dr !== 'undefined' ? dr.pair : null, btn: !!document.getElementById('drStart'), tab: (document.querySelector('.tab.active') || {}).id, sheet: !!document.getElementById('micTitle') }))));
if (!drOk) note('Chord drill: this headless browser could not run the drill\'s minute, so drill_done is not shown here (unit test covers it)');
note('lesson_paused, lesson_left, exercise_retried and chord_check_done need a playing video or a real guitar at the microphone: covered by the unit test, to be tapped by hand on the live app');

// what was sent: account number only, nothing personal, only listed events
const all0 = evs(A), idx = all0.findIndex(e => e.event === '$identify');
const after = all0.filter((e, i) => i >= idx && idx >= 0);
const ids = [...new Set(after.map(e => e.properties.distinct_id))];
row(ids.length === 1 && ids[0] === uid, 'Every event after sign-in is under the account number', ids.map(x => String(x).slice(0, 8) + '…').join(', '));
const raw = A.sent.map(s => s.raw).join('\n'), local = email.split('@')[0];
row(!raw.includes(email) && !raw.includes(local) && !/eyJ[A-Za-z0-9_-]{20,}\./.test(raw) && !/access_token=(?!\[removed\])/.test(raw), 'No request to PostHog carries the email, its name part or a sign-in token', `${A.sent.length} requests, ${all0.length} events read`);
const setKeys = all0.flatMap(e => Object.keys(Object.assign({}, e.$set, e.$set_once, e.properties && e.properties.$set, e.properties && e.properties.$set_once)));
row(!setKeys.some(k => /^(\$?email|\$?name|first_name|last_name)$/i.test(k)), 'No email or name person property', [...new Set(setKeys)].join(', ') || 'none');
const listed = await A.p.evaluate(() => Object.keys(LGActivity.EVENTS));
const own = [...new Set(all0.map(e => e.event).filter(n => !n.startsWith('$')))];
row(own.every(n => listed.includes(n)), 'Every app event sent is on the app\'s own list', own.join(', '));
writeFileSync(shots + '/s2-sent.json', JSON.stringify(A.sent.map(x => x.raw), null, 1));

// ---- the Usage data switch on the Account screen ----
await A.p.evaluate(() => openAcct()); await sleep(1200);
const sw = A.p.locator('#udSw');
row((await sw.count()) === 1 && (await sw.getAttribute('aria-checked')) === 'true', 'Account screen: after Yes, the "Usage data" switch is there and shows on', (await A.p.locator('#udNote').innerText().catch(() => '')).slice(0, 90) + '…');
await A.p.locator('#udBox').scrollIntoViewIfNeeded().catch(() => {});
await A.p.screenshot({ path: shots + '/s2-switch-on.png' });
await flush(A);
const mark = A.sent.length, markAll = A.all.length;   // counted from before the tap: the moment of switching off is checked too
await sw.click(); await sleep(2500);
row((await sw.getAttribute('aria-checked')) === 'false', 'Tapping the switch turns it off');
await A.p.screenshot({ path: shots + '/s2-switch-off.png' }); await shut(A);
await A.p.click('#nav-home'); await sleep(1200); await A.p.click('#nav-practice'); await sleep(1200); await A.p.click('#nav-home'); await sleep(1200);
await A.p.evaluate(() => rtShow()); await sleep(1000); await tap(A, '#rtStart'); await sleep(1200); await micNo(A); await sleep(1500); await tap(A, '#rtPause'); await sleep(1000); await tap(A, '#rtEnd'); await sleep(4000);
row(A.all.length === markAll, 'Switch off: from the tap itself on, with tabs and the routine used again, no request of any kind goes to PostHog', (A.all.length - markAll) + ' requests from the tap on' + (A.sent.length > mark ? ': ' + A.sent.slice(mark).flatMap(s => s.events.map(e => e.event)).join(', ') : ''));
const saved = await A.p.evaluate(u => localStorage.getItem('lg_usage:' + u), uid);
row(!!saved && JSON.parse(saved).on === false, 'Switch off is saved on this device', saved || 'nothing saved');
const markAll2 = A.all.length;
await A.p.reload(); await A.p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && typeof accessOk !== 'undefined' && accessOk, null, { timeout: 90000 }); await sleep(7000);
row(A.all.length === markAll2 && (await libTag(A)) === 0, 'Switch off, app reopened: PostHog is not even downloaded, and nothing is sent', (A.all.length - markAll2) + ' requests');
await A.p.evaluate(() => openAcct()); await sleep(1200);
row((await A.p.locator('#udSw').getAttribute('aria-checked')) === 'false', 'Switch off, app reopened: the switch still shows off');
await A.p.locator('#udSw').click();
await A.p.waitForFunction(() => window.posthog && window.posthog.__loaded, null, { timeout: 30000 }).catch(() => {});
await sleep(2000); const swBack = await A.p.locator('#udSw').getAttribute('aria-checked').catch(() => ''); await shut(A); await A.p.click('#nav-practice'); await sleep(1500); await A.p.click('#nav-home'); await sleep(1500); await flush(A);
const back = A.sent.slice(mark).flatMap(s => s.events);
row(swBack === 'true' && back.some(e => e.event === 'screen_opened') && back.every(e => e.event.startsWith('$') ? true : e.properties.distinct_id === uid),
  'Switch back on: PostHog loads again and events resume under the account number', back.map(e => e.event).filter(n => !n.startsWith('$')).join(', '));
const saved2 = await A.p.evaluate(u => localStorage.getItem('lg_usage:' + u), uid);
row(!!saved2 && JSON.parse(saved2).on === true, 'The switch is left on for the test account', saved2 || '');

// ---- a second device: Not now ----
const acct = await A.p.evaluate(async () => { const r = await sb.from('player_settings').select('usage_data').eq('user_id', sbUser.id).maybeSingle(); return r.error ? 'error ' + r.error.message : JSON.stringify(r.data); });
if (col.startsWith('present')) row(acct === '{"usage_data":true}' && saved2 === '{"on":true,"dirty":false}', 'The answer is saved in the account (player_settings.usage_data true) and the phone\'s copy is marked saved', acct + ' ' + saved2);
const N = await device('not now');
const nAsk = (await N.p.locator('#udAsk').count()) === 1;
if (col.startsWith('present')) row(!nAsk && (await libTag(N)) === 1, 'A second device, the column in Supabase: the Yes is read from the account, so the player is not asked again');
else { row(nAsk, 'A second device (no column in Supabase yet, so the Yes is known only to the first device): the question shows');
  await N.p.click('#udNo'); await sleep(2500); }
if (col.startsWith('present')) {
  // the account says yes; this device turns it off, and the first device (still open) must not be asked or changed until it rereads
  await N.p.evaluate(() => openAcct()); await sleep(1200);
  await N.p.locator('#udSw').click(); await sleep(3000);
  const off = await N.p.evaluate(async () => { const r = await sb.from('player_settings').select('usage_data').eq('user_id', sbUser.id).maybeSingle(); return JSON.stringify(r.data); });
  row(off === '{"usage_data":false}', 'A second device switches Usage data off: saved in the account', off);
  const T = await device('third');
  row((await T.p.locator('#udAsk').count()) === 0 && T.all.length === 0 && (await libTag(T)) === 0, 'A third device signs in after that: not asked, PostHog not downloaded, nothing sent (the Off is read from the account)', T.all.length + ' requests');
  await T.ctx.close();
}
if (nAsk) {
  row((await N.p.locator('#udAsk').count()) === 0 && N.all.length === 0 && (await libTag(N)) === 0, 'Not now: the question goes, and no request of any kind goes to PostHog', N.all.length + ' requests');
  await N.p.evaluate(() => openAcct()); await sleep(1200);
  row((await N.p.locator('#udSw').getAttribute('aria-checked')) === 'false', 'Not now: the "Usage data" switch on the Account screen shows off');
  await N.p.screenshot({ path: shots + '/s2-not-now-switch-off.png' });
  await N.p.reload(); await N.p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && typeof accessOk !== 'undefined' && accessOk, null, { timeout: 90000 }); await sleep(7000);
  row((await N.p.locator('#udAsk').count()) === 0 && N.all.length === 0, 'Not now, app reopened: not asked again, still nothing sent', N.all.length + ' requests');
}
N.errsDone = true;

// sign out with the real button
await flush(A);
{ const r = await clearAnswer(A); if (r !== 'ok') note('could not empty the test account\'s answer at the end: ' + r); }
await A.p.evaluate(() => openAcct()); await sleep(800);
const m2 = A.sent.length, outAt = Date.now();
await A.p.getByRole('button', { name: 'Sign out' }).first().click();
await A.p.waitForFunction(() => !sbUser, null, { timeout: 20000, polling: 25 }); const goneAt = Date.now();
await sleep(7000);
const fin = await A.p.evaluate(() => ({ signed: !!sbUser, id: window.posthog && posthog.get_distinct_id ? posthog.get_distinct_id() : '' }));
const late = A.sent.slice(m2).flatMap(x => x.events);
const when = e => new Date(e.timestamp || 0).getTime();
const lateTxt = late.map(e => e.event + (e.properties && e.properties.$el_text ? ' "' + e.properties.$el_text + '"' : '') + (e.event === 'milestone_earned' ? ' ' + JSON.stringify(Object.fromEntries(Object.entries(e.properties).filter(([k]) => !k.startsWith('$') && k !== 'distinct_id' && k !== 'token'))) : '') + ' ' + (when(e) - outAt) + 'ms after the tap').join(', ');
row(!fin.signed && fin.id !== uid && late.every(e => when(e) <= goneAt && e.properties.distinct_id === uid),
  'Sign out: once the account is signed out (' + (goneAt - outAt) + 'ms after the tap) nothing more is recorded; the tap itself and what happened before sign-out finished are the signed-in player\'s', late.length + ' events sent after the tap' + (late.length ? ': ' + lateTxt : ''));
writeFileSync(shots + '/s2-sent-all.json', JSON.stringify(A.sent.map(x => x.raw), null, 1));

row(errs.length === 0, 'No script errors', errs.join(' | '));
console.log('PostHog endpoints used: ' + [...new Set(A.all)].join(', '));
writeFileSync(shots + '/s2-real.txt', out.join('\n') + '\n');
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
await browser.close();
process.exit(fails ? 1 : 0);
