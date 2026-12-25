// F9 on a preview or the live app with the real n8n job, Supabase and AI service (not part of CI; about US$0.01 a run).
// Signs in the club test account through the app test link (docs/app-test-link.md) in a fresh browser at phone width.
//   node f9-live.mjs https://deploy-preview-27--leanguitar.netlify.app [folder for screenshots]
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const base = (process.argv[2] || 'https://app.leanguitarist.com').replace(/\/+$/, ''), shots = process.argv[3] || '';
const key = (process.env.LEA112_TEST_LINK_KEY || readFileSync(process.env.HOME + '/.adzup_lea112_test_link_key', 'utf8')).trim();
const out = []; const row = (ok, what, d = '') => { out.push((ok ? 'PASS ' : 'FAIL ') + what + (d ? '  | ' + d : '')); console.log(out[out.length - 1]); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e.message)));
const sent = []; p.on('request', r => { if (/lea112-coach-note/.test(r.url()) && r.method() === 'POST') sent.push({ body: r.postData() || '', at: Date.now() }); });
const back = []; p.on('response', async r => { if (/lea112-coach-note/.test(r.url()) && r.request().method() === 'POST') { const at = Date.now(); back.push({ status: r.status(), body: await r.text().catch(() => ''), at }); } });
await p.goto('https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=' + encodeURIComponent(key) + '&to=' + encodeURIComponent(base));
await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && typeof accessOk !== 'undefined' && accessOk, null, { timeout: 60000 });
await sleep(3000);
await p.evaluate(async () => { try { await LGClub.refresh(); } catch (_) {} try { closeSignin(); } catch (_) {} });
row(await p.evaluate(() => typeof LGCoach === 'object' && !!window.msAdd.f9), 'Signed in as the test buyer; coach notes are loaded', base);
const txt = s => p.evaluate(s => (document.querySelector(s) || {}).innerText || '', s);
const shot = n => shots ? p.screenshot({ path: shots + '/live-' + n + '.png' }) : null;
const facts = b => { const j = JSON.parse(b), ok = Object.keys(j).sort().join() === 'f,id,k,l,v' && Object.values(j.f).every(Number.isInteger); return ok; };
await p.evaluate(() => { switchTab('drill'); }); await sleep(500);
if (await p.locator('#drTapMode').count()) { await p.locator('#drTapMode').tap(); await sleep(200); }
async function minute(taps, btn) {
  await p.locator(btn).tap(); await p.waitForSelector('#drTap:not([disabled])', { timeout: 15000 });
  for (let i = 0; i < taps; i++) { await p.locator('#drTap').tap(); await sleep(150); }
  await p.waitForSelector('#drResult .f9-note', { timeout: 75000 }); return Date.now();
}
await minute(12, '#drStart'); await sleep(300);
if (await p.locator('#udNo').count()) { await p.locator('#udNo').tap(); await sleep(300); await p.evaluate(() => renderDrill()); await sleep(300); }
row(/changes? between/.test(await txt('#drResult .f9-text')) && sent.length === 0, 'A real drill minute: the note the app writes shows at once and nothing was sent', await txt('#drResult .f9-text'));
row(/Want AI to write your coach notes/.test(await txt('#drResult .f9-ask')), 'The question shows under it');
await p.evaluate(() => document.querySelector('#drResult').scrollIntoView()); await shot('question');
await p.locator('#drResult .f9-ask button', { hasText: 'Yes' }).tap(); await sleep(300);
const t0 = await minute(14, '#drAgain'), atOnce = await p.evaluate(() => { const c = document.querySelector('#drResult .f9-note'); return c.dataset.src + ': ' + c.innerText.replace(/\s+/g, ' '); });
row(/^wait: .*14 changes.*AI is writing your note/.test(atOnce), 'After a yes, the note the app writes still shows at once, with "AI is writing your note..."', atOnce); await p.evaluate(() => document.querySelector('#drResult').scrollIntoView()); await shot('writing');
await p.waitForFunction(() => { const c = document.querySelector('#drResult .f9-note'); return c && c.dataset.src !== 'wait'; }, null, { timeout: 18000 });
const took = ((Date.now() - t0) / 1000).toFixed(1);
let src = await p.evaluate(() => document.querySelector('#drResult .f9-note').dataset.src);
row(src === 'ai' && Number(took) <= 15.5, 'and the note written by AI takes its place', took + ' s: ' + await txt('#drResult .f9-note'));
row(sent.length === 1 && facts(sent[0].body), 'What the app sent: whole numbers, the chord pair and a random id only', (sent[0] || {}).body);
await p.evaluate(() => document.querySelector('#drResult').scrollIntoView()); await shot('ai-note');
// the chord check on its own screen: a finished check is drawn and saved by the app's own steps (no microphone here, so no picking)
const cc = (l, bad) => p.evaluate(([l, bad]) => { ccStop(true); ccOpen(l); const sh = ccShape(); cc.res = {}; sh.frets.forEach((f, s) => { if (f != null) cc.res[s] = { string: s, result: bad.includes(ccStringName(s)) ? 'muted' : 'rings' }; }); cc.phase = 'done'; cc.doneAt = Date.now(); ccSave(); ccRender(); return LGCoach.notes()[0].id; }, [l, bad]);
const card = () => p.evaluate(() => { const c = document.querySelector('#ccResult .f9-note'); return c ? { src: c.dataset.src, id: c.dataset.id, text: c.innerText.replace(/\s+/g, ' ') } : { src: 'none', text: '' }; });
// G: the A string is pressed, the D string rings open; G7 has a number in its name; C in full
for (const [l, bad, name] of [['G', ['A'], 'a pressed string'], ['G', ['D'], 'an open string'], ['G7', ['B'], 'a chord with a number in its name'], ['C', [], 'every string rings']]) {
  const s = Date.now(), n = sent.length, id = await cc(l, bad); await sleep(150); const first = await card();
  row(first.src === 'wait' && first.id === id && (!bad.length || !/press/i.test(first.text)), `Chord check, ${l}, ${bad.join() || 'none'} muted (${name}): the note the app writes shows on the result`, first.text);
  await p.waitForFunction(id => { const c = document.querySelector('#ccResult .f9-note'); return c && c.dataset.id === id && c.dataset.src !== 'wait'; }, id, { timeout: 18000 }); const x = await card();
  row(x.src === 'ai' && !/press/i.test(x.text), 'and the note written by AI takes its place', `${((Date.now() - s) / 1000).toFixed(1)} s: ${x.text}`);
  row(sent.length === n + 1 && facts(sent[n].body), 'What the app sent for it', (sent[n] || {}).body);
  if (l === 'G' && bad[0] === 'D') { await p.evaluate(() => document.querySelector('#ccResult').scrollIntoView()); await shot('check'); }
}
const settled = async id => { await p.waitForFunction(id => LGCoach.notes().some(n => n.id === id), id, { timeout: 17000 }).catch(() => {}); return p.evaluate(id => LGCoach.notes().find(n => n.id === id), id); };
// the same exercise asked again: the saved note, not a second paid one
const post = (b, tok) => p.evaluate(async ([b, tok]) => { const s = (await sb.auth.getSession()).data.session; const r = await fetch(LGCoach.cfg.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (tok || s.access_token) }, body: b }); return { s: r.status, j: await r.json().catch(() => null) }; }, [b, tok || '']);
const again = await post(sent[0].body); let first = null; try { first = JSON.parse(back[0].body).note; } catch (_) {}
row(!!first && again.j && again.j.note === first, 'The same exercise asked again: the same saved note', JSON.stringify(again));
const bad = await post(JSON.stringify({ ...JSON.parse(sent[0].body), f: { v: 5, n: 0, name: 'typed text' } }));
row(bad.s === 400 && !bad.j.note, 'Typed text in the numbers: refused', JSON.stringify(bad));
const nob = await post(sent[0].body, 'x'.repeat(30) + '.' + 'y'.repeat(30) + '.z');
row(!nob.j.note && /not signed in/.test(nob.j.why), 'A made-up sign-in: no note', JSON.stringify(nob));
const mine = await p.evaluate(async () => { const { data, error } = await sb.from('coach_notes').select('id,user_id,source,note'); return { n: (data || []).length, own: (data || []).every(r => r.user_id === sbUser.id), e: error && error.message }; });
row(mine.n > 0 && mine.own && !mine.e, 'The player reads their own saved notes only', JSON.stringify(mine));
// the job not answering: the app's own note
await ctx.route('**/lea112-coach-note-*', r => r.abort());
const down = await settled(await cc('G', ['A', 'D'])); await sleep(1000); row(down.src === 'rules' && /4 of 6 strings/.test(down.text), 'The job unreachable: the app writes the note itself', down.text);
await ctx.unroute('**/lea112-coach-note-*');
// the card and the switch, by the app's own screen
await p.evaluate(() => switchTab('ready')); await sleep(500);
row(await p.locator('#f9AiSw').getAttribute('aria-checked') === 'true', '"What your coach has seen improve" shows, with the AI coach notes switch on', (await txt('#f9Improve')).replace(/\s+/g, ' ').slice(0, 160));
await p.locator('#f9AiSw').scrollIntoViewIfNeeded(); await shot('switch');
await p.locator('#f9AiSw').tap(); await sleep(200); const before = sent.length;
const off = await settled(await cc('G', ['A'])); row(off.src === 'rules' && sent.length === before, 'Switched off: nothing is sent and the app writes the note', off.text);
row(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No sideways scroll at 375 wide');
row(errs.length === 0, 'No script error', errs.join(' | '));
await browser.close(); process.exitCode = out.some(x => x.startsWith('FAIL')) ? 1 : 0;
