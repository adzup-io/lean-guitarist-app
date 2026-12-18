// S2, the four events s2-real.mjs leaves to the unit test (not part of CI): lesson_paused, lesson_left,
// exercise_retried and chord_check_done, each triggered on a preview through the app's own controls by the
// signed-in test account that answered "Yes", and read back from the requests the app sends to PostHog.
// It runs in the installed Google Chrome (the lesson video needs H.264) with a made-up microphone: a sound
// file of six plucked notes, the strings of a G chord from the thickest to the thinnest, so the chord check
// hears a guitar. Nothing calls ccSave, fmNotYet or LGActivity: every event comes from a click on a control.
// One line per event: PASS, FAIL, or NOTE when an automated browser honestly could not do it.
// The test account's answer is emptied again at the end. Watching a few seconds of a lesson moves that
// account's place in the lesson; a chord check adds one measurement on this browser's own storage.
// Key read from ~/.adzup_lea112_test_link_key.   node s2-four.mjs <preview address> [evidence folder]
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const base = process.argv[2];
const shots = process.argv[3] || '.';
mkdirSync(shots, { recursive: true });
const key = readFileSync(process.env.HOME + '/.adzup_lea112_test_link_key', 'utf8').trim();
const out = []; let fails = 0;
const say = (tag, what, d = '') => { out.push(tag + ' ' + what + (d ? '  ' + d : '')); console.log(out[out.length - 1]); if (tag === 'FAIL') fails++; };
const row = (ok, what, d = '') => say(ok ? 'PASS' : 'FAIL', what, d);
const note = (what, d = '') => say('NOTE', what, d);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- the made-up guitar: G chord, strings low E to high E (frets 3 2 0 0 0 3), one pick every 1.6 s ----
const CHORD = 'G', FRETS = [3, 2, 0, 0, 0, 3], OPEN = [40, 45, 50, 55, 59, 64];
const LEAD = 3, GAP = 1.6, TAIL = 14;   // seconds: quiet first, between picks, and quiet after (Chrome plays the file round and round)
function makeWav(path) {
  const sr = 48000, n = Math.round((LEAD + GAP * 6 + TAIL) * sr), x = new Float64Array(n);
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x3fffffff - 1; };
  FRETS.forEach((f, s) => {
    const f0 = 440 * Math.pow(2, (OPEN[s] + f - 69) / 12), at = Math.round((LEAD + GAP * s) * sr), len = Math.round(1.2 * sr);
    for (let i = 0; i < len; i++) {
      const t = i / sr; let v = 0;
      for (let h = 1; h <= 6; h++) v += (1 / h) * Math.exp(-t * (0.6 + 0.35 * h)) * Math.sin(2 * Math.PI * f0 * h * t);
      if (t < 0.006) v += 0.8 * rnd() * (1 - t / 0.006);                       // the pick itself
      const env = Math.min(1, t / 0.002) * Math.min(1, (len - i) / (0.08 * sr));   // a fast start, the hand stops the string at the end
      x[at + i] += 0.3 * v * env;
    }
  });
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  writeFileSync(path, b);
}
const wav = (await import('node:path')).resolve(shots, 'g-chord-picks.wav');   /* Chrome needs the full path */
makeWav(wav);

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-audio-capture=' + wav, '--autoplay-policy=no-user-gesture-required'] });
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
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['microphone'],
    // PostHog drops events from a "HeadlessChrome" user agent as a bot; a phone's own agent is used
    userAgent: process.env.S2_UA || 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });
  // Netlify's preview toolbar sits over the tab bar: keep it out of the test
  await ctx.route(/app\.netlify\.com|netlify-cdp|netlify-rum/, r => r.abort());
  // ...and it also checks other automation signals: switch on PostHog's own setting for end-to-end
  // tests, in this test browser only (the app and real players are unchanged)
  await ctx.addInitScript(() => {
    if (window.top !== window) return;
    let ph; const wrapInit = v => { if (v && typeof v.init === 'function' && !v.__f13) { const i = v.init; v.init = function (k, c, n) { return i.call(this, k, Object.assign({}, c, { opt_out_useragent_filter: true }), n); }; v.__f13 = 1; } return v; };
    Object.defineProperty(window, 'posthog', { configurable: true, get: () => wrapInit(ph), set: v => { ph = v; } });
    const t = setInterval(() => { if (ph && ph.__loaded && ph.set_config) { ph.set_config({ opt_out_useragent_filter: true }); clearInterval(t); } }, 20);
    // read only: what the lesson video frame tells the page (play, pause, the time), for the test to wait on
    window.__pj = [];
    window.addEventListener('message', e => { try { const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; if (d && d.context === 'player.js' && d.event) window.__pj.push({ e: d.event, s: d.value && d.value.seconds, at: Date.now() }); } catch (_) {} });
  });
  await ctx.addInitScript(() => { if (window.top !== window) return; const s = () => { const st = document.createElement('style'); st.textContent = '[data-netlify-deploy-id],iframe[title="Netlify Drawer"]{display:none!important}'; (document.head || document.documentElement).appendChild(st); }; if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', s); else s(); });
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
  await p.goto('https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=' + encodeURIComponent(key) + '&to=' + encodeURIComponent(base));
  await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && typeof accessOk !== 'undefined' && accessOk, null, { timeout: 90000 });
  await p.waitForFunction(() => window.LGActivity && (LGActivity._state().ask || LGActivity._state().ready || LGActivity.usageOn() === false), null, { timeout: 30000 });
  await sleep(2500);
  return { ctx, p, sent, all, name };
}
const evs = d => d.sent.flatMap(s => s.events);
const flush = async d => { await d.p.evaluate(() => window.posthog && posthog.flush && posthog.flush()).catch(() => {}); await sleep(3000); };
const clearAnswer = d => d.p.evaluate(async () => { const r = await sb.from('player_settings').update({ usage_data: null }).eq('user_id', sbUser.id); return r.error ? r.error.message : 'ok'; });
const tap = async (d, sel, t = 5000) => { const l = d.p.locator(sel).first(); if (!(await l.count())) return false; try { await l.click({ timeout: t }); return true; } catch { return false; } };

// the test account starts as a player who has never been asked (its answer in the account is emptied)
{ const R = await device('reset'); const r = await clearAnswer(R); if (r !== 'ok') note('could not empty the test account\'s answer: ' + r); await R.ctx.close(); }

const A = await device('signed in');
const uid = await A.p.evaluate(() => sbUser.id);
const email = await A.p.evaluate(() => sbUser.email);
const local = email.split('@')[0];
const idOk = /^[0-9a-f-]{36}$/.test(uid);
let yes = false;
try {
  await A.p.click('#udYes', { timeout: 15000 });
  await A.p.waitForFunction(() => window.posthog && window.posthog.__loaded, null, { timeout: 30000 }); await sleep(2500);
  yes = (await A.p.evaluate(() => posthog.get_distinct_id())) === uid;
} catch (e) { note('the question card: ' + String(e.message).split('\n')[0]); }
if (!idOk || !yes) row(false, 'Signed in through the test link and tapped Yes on the question card', 'account number ' + String(uid).slice(0, 8) + '…, PostHog started under it: ' + yes);
else console.log('signed in, account number ' + uid.slice(0, 8) + '…, tapped Yes, PostHog loaded');

// One event: found among what was sent since `from`, under the account number, nothing personal in it
const own = e => Object.fromEntries(Object.entries(e.properties || {}).filter(([k]) => !k.startsWith('$') && k !== 'distinct_id' && k !== 'token'));
async function sentEvent(name, from, did) {
  let got = [];
  for (let i = 0; i < 4 && !got.length; i++) { await flush(A); got = evs(A).slice(from).filter(e => e.event === name); }
  if (!got.length) return false;
  const e = got[got.length - 1], props = own(e), txt = JSON.stringify(e);
  const keys = Object.keys(Object.assign({}, props, e.$set, e.$set_once, e.properties.$set, e.properties.$set_once));
  const idRight = e.properties.distinct_id === uid && idOk;
  const clean = !txt.includes(email) && !txt.includes(local) && !/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/.test(JSON.stringify(props)) && !keys.some(k => /^(\$?email|\$?name|first_name|last_name)$/i.test(k));
  row(idRight && clean, `${name}: ${did}`, `sent ${got.length}x, distinct_id ${idRight ? 'is the account number ' + uid.slice(0, 8) + '…' : 'WRONG ' + String(e.properties.distinct_id).slice(0, 12)}, ${clean ? 'no email or name in it' : 'PERSONAL DETAIL FOUND'}, at ${e.timestamp || ''}  properties ${JSON.stringify(props).slice(0, 200)}`);
  return true;
}
const mark = () => evs(A).length;

// ---- a lesson with a video: open it from the Lessons tab ----
let lesson = null, opened = '';
try {
  await A.p.evaluate(async () => { try { await LGClub.refresh(); await LGLessons.load(true); await LGExercises.load(true); await LGLadder.load(true); } catch (_) {} });
  await tap(A, '#nav-lessons'); await sleep(2000);
  const L = await A.p.evaluate(() => LGLessons.list().map(l => ({ id: l.id, title: l.title, shelf: l.shelf, free: !!l.free, seconds: Number(l.seconds) || 0, can: LGLessons.canPlay ? LGLessons.canPlay(l) : null,
    ex: typeof LGExercises !== 'undefined' ? LGExercises.expand(l.exercises) : [], bpm: typeof LGLadder !== 'undefined' ? LGLadder.target(l) : null,
    row: [...document.querySelectorAll('.fl-row')].some(b => b.offsetParent && b.getAttribute('onclick') === 'flOpen(' + Number(l.id) + ')' && !b.querySelector('.fl-lockico')) })));
  const vis = L.filter(l => l.row && l.shelf !== 'product' && l.seconds > 60);
  lesson = vis.find(l => l.bpm && l.ex.length) || vis[0] || L.find(l => l.bpm && l.ex.length && l.seconds > 60) || null;
  if (!lesson) note('Lessons: no lesson this account can open was found', `${L.length} lessons, ${vis.length} open rows on the Lessons tab`);
  else if (lesson.row) { await A.p.locator(`.fl-row[onclick="flOpen(${lesson.id})"]`).first().click({ timeout: 8000 }); opened = 'its row on the Lessons tab was tapped'; }
  else { await A.p.evaluate(id => flOpen(id), lesson.id); opened = 'opened with flOpen() as fm-real.mjs does (its row was not on the first Lessons screen): a shortcut for the opening only'; }
  await sleep(2500);
} catch (e) { note('Lessons: ' + String(e.message).split('\n')[0]); }

// ---- exercise_retried: the tempo ladder's "Not yet" ----
if (lesson) try {
  const m0 = mark();
  let les = lesson;
  if (!(await A.p.locator('#fmBox .fm-go').count())) note(`"${lesson.title}" shows no tempo ladder card`);
  const go = A.p.locator('#fmBox .fm-go').first();
  const exN = await go.getAttribute('data-x');
  await go.scrollIntoViewIfNeeded(); await go.click({ timeout: 8000 }); await sleep(900);
  const strip = await A.p.locator('#fmStrip').count();
  await A.p.locator('#fmNot').click({ timeout: 8000 }); await sleep(1200);
  const msg = (await A.p.locator('#fmStrip').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 90);
  await A.p.screenshot({ path: shots + '/four-ladder-not-yet.png' });
  if (!(await sentEvent('exercise_retried', m0, `"${les.title}": tapped "Tempo ladder" on exercise ${exN}, then "Not yet" (strip: "${msg}")`)))
    row(false, 'exercise_retried: "Not yet" was tapped on the tempo ladder but no event was sent', `ladder strip shown ${!!strip}`);
  if (!(await tap(A, '[aria-label="Close the metronome"]'))) await A.p.evaluate(() => { try { closeMetronome(); } catch (_) {} });
  await sleep(800);
} catch (e) { row(false, 'exercise_retried: the tempo ladder could not be worked', String(e.message).split('\n')[0]); }
else note('exercise_retried: not tried, no lesson could be opened');

// ---- lesson_paused and lesson_left: play the lesson video, pause it, go back to All lessons ----
if (lesson) try {
  const stillOpen = await A.p.evaluate(() => (document.querySelector('.tab.active') || {}).id === 't-lesson');
  if (!stillOpen) { await A.p.evaluate(id => flOpen(id), lesson.id); await sleep(2500); }
  await A.p.waitForFunction(() => document.getElementById('flFrame') || document.querySelector('#flPlayer .fl-lock, #flPlayer .card'), null, { timeout: 30000 }).catch(() => {});
  const hasFrame = await A.p.locator('#flFrame').count();
  if (!hasFrame) {
    const lock = (await A.p.locator('#flPlayer').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
    note(`lesson_paused and lesson_left: "${lesson.title}" did not open a player for the test account`, 'the screen says: ' + lock);
  } else {
    const frame = A.p.locator('#flFrame');
    const centre = async () => { await frame.evaluate(f => f.scrollIntoView({ block: 'center' })); await sleep(400); const b = await frame.boundingBox(); await A.p.mouse.move(b.x + b.width / 2, b.y + b.height / 2 - 20); await sleep(300); return b; };   // the video in the middle of the screen, clear of the app's header, its controls showing
    await centre();
    await A.p.waitForFunction(() => window.__pj.some(m => m.e === 'ready'), null, { timeout: 45000 }).catch(() => {});
    await sleep(2500);
    const pj = () => A.p.evaluate(() => window.__pj.slice(-400));
    const inner = A.p.frameLocator('#flFrame');
    const playing = async ms => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const m = await pj(); const li = m.map(x => x.e).lastIndexOf('play'); if (li >= 0) { const tu = m.slice(li).filter(x => x.e === 'timeupdate' && typeof x.s === 'number'); if (tu.length > 4 && tu[tu.length - 1].s - tu[0].s >= 4) return true; } await sleep(500); } return false; };
    const m0 = mark();
    // start: the player's own big play button, else its control bar button, else a click on the middle of the video
    let how = '';
    for (const [sel, nm] of [['button.plyr__control--overlaid', 'the big play button on the video'], ['button[data-plyr="play"]', 'the play button on the video'], [null, 'a click on the middle of the video']]) {
      try { await centre(); if (sel) await inner.locator(sel).first().click({ timeout: 6000 }); else { const b = await centre(); await A.p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); } } catch { continue; }
      if (await playing(sel ? 20000 : 25000)) { how = nm; break; }
      if ((await pj()).some(x => x.e === 'play')) { if (await playing(15000)) { how = nm; break; } }
    }
    await A.p.screenshot({ path: shots + '/four-lesson-playing.png' });
    if (!how) {
      const m = await pj();
      note('lesson_paused: the lesson video did not start playing in this browser', 'the video frame reported: ' + ([...new Set(m.map(x => x.e))].join(', ') || 'nothing'));
    } else {
      const before = (await pj()).filter(x => x.e === 'pause').length;
      let pausedBy = '';
      for (const [sel, nm] of [['.plyr__controls button[data-plyr="play"]', 'the pause button on the video'], [null, 'a click on the middle of the video'], ['button[data-plyr="play"]', 'the pause button on the video']]) {
        try { await centre(); if (sel) await inner.locator(sel).first().click({ timeout: 5000 }); else { const b = await centre(); await A.p.mouse.click(b.x + b.width / 2, b.y + b.height / 2); } } catch { continue; }
        await sleep(2000);
        if ((await pj()).filter(x => x.e === 'pause').length > before) { pausedBy = nm; break; }
      }
      const tu = (await pj()).filter(x => x.e === 'timeupdate'); const at = tu.length ? Math.round(tu[tu.length - 1].s) : '?';
      await A.p.screenshot({ path: shots + '/four-lesson-paused.png' });
      if (process.env.S2_DEBUG) { console.log('pj tail', JSON.stringify((await pj()).filter(x => x.e !== 'timeupdate').slice(-12)), 'last tu', JSON.stringify(tu.slice(-2)), 'now', Date.now());
        console.log('buttons', JSON.stringify(await inner.locator('button').evaluateAll(bs => bs.map(b => [b.className, b.getAttribute('data-plyr'), b.getAttribute('aria-label'), !!b.offsetParent])).catch(e => String(e.message))));
        console.log('lesson_paused events', evs(A).filter(e => e.event === 'lesson_paused').length); }
      if (!pausedBy) note('lesson_paused: the video played but the pause control could not be worked');
      else if (!(await sentEvent('lesson_paused', m0, `"${lesson.title}" (${opened}): started with ${how}, played to about ${at}s, paused with ${pausedBy}`)))
        row(false, 'lesson_paused: the video was played and paused but no event was sent');
    }
    const m1 = mark();
    const back = await tap(A, '#t-lesson .fl-back', 8000); await sleep(1500);
    const tab = await A.p.evaluate(() => (document.querySelector('.tab.active') || {}).id);
    if (!back || tab !== 't-lessons') row(false, 'lesson_left: the "All lessons" back link could not be tapped', 'tab ' + tab);
    else if (!(await sentEvent('lesson_left', m1, `"${lesson.title}": tapped the "← All lessons" back link` + (how ? ' after the video had played' : ' (the video had not played)'))))
      row(false, 'lesson_left: the lesson was left with its back link but no event was sent');
  }
} catch (e) { row(false, 'lesson_paused / lesson_left: the lesson could not be worked', String(e.message).split('\n')[0]); }
else note('lesson_paused and lesson_left: not tried, no lesson could be opened');

// ---- chord_check_done: Tools, Chord check, G, Start, and the made-up guitar picks six strings ----
try {
  const m0 = mark();
  const shape = await A.p.evaluate(c => (typeof chordShape === 'function' && chordShape(c) || {}).frets, CHORD);
  if (JSON.stringify(shape) !== JSON.stringify(FRETS)) note(`the app's ${CHORD} shape is ${JSON.stringify(shape)}, the sound file plays ${JSON.stringify(FRETS)}`);
  let via = 'Tools tab, then the "Chord check" card';
  await tap(A, '#nav-tools'); await sleep(1200);
  let onTab = false;
  try { await A.p.getByText('Chord check', { exact: true }).first().click({ timeout: 6000 }); await sleep(1200); onTab = await A.p.evaluate(() => (document.querySelector('.tab.active') || {}).id === 't-check'); } catch {}
  if (!onTab) { via = 'switchTab("check") (the Tools card could not be tapped: a shortcut for the opening only)'; await A.p.evaluate(() => switchTab('check')); await sleep(1000); }
  await A.p.locator('#checkBox .f6-pairs .chip', { hasText: new RegExp('^' + CHORD + '$') }).first().click({ timeout: 6000 }); await sleep(500);
  let done = false, tries = 0, last = null;
  for (; tries < 3 && !done; tries++) {
    await A.p.locator('#ccStart, #ccTry').first().click({ timeout: 8000 }); await sleep(1200);
    if (await A.p.locator('#micAllow').isVisible().catch(() => false)) {   /* the microphone prompt shows once; on a retry the button is left hidden */
      await A.p.locator('#micAllow').click({ timeout: 5000 }); await sleep(1500); }
    await A.p.waitForFunction(() => cc.phase === 'listen' || cc.phase === 'nomic', null, { timeout: 20000 }).catch(() => {});
    const t0 = Date.now();
    while (Date.now() - t0 < 75000) { last = await A.p.evaluate(() => ({ phase: cc.phase, lvl: Math.round(cc.lvl), res: Object.fromEntries(Object.entries(cc.res).map(([k, v]) => [k, v.result])), next: cc.chk && cc.chk.next })); if (last.phase !== 'listen') break; await sleep(250); }
    done = last && last.phase === 'done';
    if (done) { await A.p.screenshot({ path: shots + '/four-chord-check-done.png' }); }
    await tap(A, '#ccStop', 3000); await sleep(800);
    if (!done && process.env.S2_DEBUG) console.log('chord check try', tries + 1, JSON.stringify(last));
  }
  const heard = last ? Object.values(last.res).join(', ') : '';
  if (!done) note('chord_check_done: the check did not finish from the made-up microphone', JSON.stringify(last));
  else if (!(await sentEvent('chord_check_done', m0, `${via}, chord ${CHORD}, "Start the check", "Allow microphone"; the made-up microphone (a sound file of six picked notes) was heard string by string: ${heard}`)))
    row(false, 'chord_check_done: the check finished on screen but no event was sent', heard);
} catch (e) { row(false, 'chord_check_done: the chord check could not be worked', String(e.message).split('\n')[0]); }

// ---- leave the test account "never asked" ----
await flush(A);
writeFileSync(shots + '/four-sent.json', JSON.stringify(A.sent.map(x => x.raw), null, 1));
{ const r = await clearAnswer(A); if (r !== 'ok') note('could not empty the test account\'s answer at the end: ' + r); else console.log('test account left as never asked'); }
if (errs.length) note('script errors on the page', errs.join(' | ').slice(0, 300));
writeFileSync(shots + '/s2-four.txt', out.join('\n') + '\n');
console.log('finished ' + new Date().toISOString() + (fails ? `  ${fails} FAILED` : ''));
await browser.close();
process.exit(fails ? 1 : 0);
