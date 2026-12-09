// FD real sign-in check (not part of CI): serves this branch on this Mac and signs in the real test accounts
// (as=founder, as=granted, as=buyer, club) against the live database through the app test link.
// The session from the link's redirect is handed to the local copy; it stays on this machine.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, normalize, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = normalize(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const shots = process.argv[2] || '.';
const key = readFileSync(process.env.HOME + '/.adzup_lea112_test_link_key', 'utf8').trim();
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = createServer(async (req, res) => { let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html'; const f = normalize(join(ROOT, p)); if (!f.startsWith(ROOT) || /node_modules|\/\.git/.test(f)) { res.writeHead(404); return res.end(); } try { const b = await readFile(f); res.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(b); } catch { res.writeHead(404); res.end(); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const out = []; const row = (ok, what, d = '') => out.push((ok ? 'PASS ' : 'FAIL ') + what + (d ? '  ' + d : ''));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch();
async function signIn(as) {
  const r = await fetch('https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=' + encodeURIComponent(key) + '&to=' + encodeURIComponent('https://leanguitar.netlify.app') + (as === 'club' ? '' : '&as=' + as), { redirect: 'manual' });
  const loc = r.headers.get('location') || ''; const hash = loc.slice(loc.indexOf('#'));
  if (r.status !== 302 || !hash) throw new Error(as + ': test link ' + r.status);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e.message)));
  await p.goto(base + hash);
  await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && typeof accessOk !== 'undefined' && accessOk, null, { timeout: 60000 });
  await p.evaluate(async () => { await LGClub.refresh(); await LGLessons.load(true); }); await sleep(1500);
  /* past the Day 1 welcome, which every new account sees first with no club card (local flag only) */
  await p.evaluate(() => { localStorage.setItem('lg_ob_started:' + sbUser.id, '1'); });
  return { p, ctx, errs };
}
const txt = (p, s) => p.evaluate(s => (document.querySelector(s) || {}).innerText || '', s);
async function lessonsTab(p) { await p.evaluate(() => { switchTab('lessons'); try { flShelf('course'); flLevel(0); flSkill(''); } catch (e) {} }); await sleep(800); return txt(p, '#t-lessons'); }
async function openClubLesson(p) { const id = await p.evaluate(() => { const l = LGLessons.list().find(l => !l.free); return l ? l.id : null; }); if (id) { await p.evaluate(id => flOpen(id), id); await sleep(2500); } return id; }

// founder
{ const { p, ctx, errs } = await signIn('founder');
  const st = await p.evaluate(() => ({ e: sbUser.email, f: LGClub.isFounder(), g: LGClub.isGranted(), m: LGClub.isMember(), lib: LGClub.hasLibrary() }));
  row(st.f && !st.g && !st.m && !st.lib, 'Founder signed in (live database): founder, not granted, not a club member, no library', JSON.stringify(st));
  await p.evaluate(() => switchTab('home')); await sleep(500);
  const fh = await txt(p, '#t-home .fc-card');
  row(/Founding member/i.test(fh) && /Your app stays free/.test(fh) && /\$1 for 7 days, then \$19 a month/.test(fh) && /info@leanguitarist\.com/.test(fh) && !/Join the Lean Guitarist Club/.test(fh), "Founder: Home shows the founders' card", fh.replace(/\s+/g, ' ').slice(0, 160));
  await p.screenshot({ path: shots + '/fd-founder-home.png', fullPage: true });
  const n = await p.evaluate(() => LGLessons.list().filter(l => !(typeof flHidden === 'function' && flHidden(l))).length);
  const t = await lessonsTab(p); await p.screenshot({ path: shots + '/fd-founder-lessons.png', fullPage: true });
  const titles = await p.$$eval('#t-lessons .fl-row, #t-lessons [data-lesson], #t-lessons .fl-card', e => e.length);
  row(/Founding member/i.test(t) && !/Join the Lean Guitarist Club/.test(t), "Founder: Lessons tab shows the founders' card", `${titles} lesson rows; ${t.replace(/\s+/g, ' ').slice(0, 140)}`);
  const id = await openClubLesson(p); const lt = await txt(p, '#t-lesson');
  row(id && !(await p.$('#flFrame')) && /Founding member/i.test(lt), "Founder: a club lesson opened directly shows the founders' card and no player", `lesson ${id}; ${lt.replace(/\s+/g, ' ').slice(0, 100)}`);
  const play = await p.evaluate(async id => { const r = await sb.rpc('lesson_play', { p_lesson: id }); return r.error ? 'refused: ' + r.error.message : JSON.stringify(r.data).slice(0, 80); }, id);
  row(!/"url"|token=/.test(play), 'Founder: the live database refuses to play a club lesson', play);
  await p.evaluate(() => showSignin('account')); await sleep(600); const fa = await p.evaluate(() => (document.getElementById('fcAcct') || {}).innerText || '');
  row(/founding member/i.test(fa) && /See the upgrade/.test(fa), 'Founder: account screen says founding member and offers the upgrade', fa.replace(/\s+/g, ' ').slice(0, 120));
  row(errs.length === 0, 'Founder: no script errors', errs.join(' | ').slice(0, 200)); await ctx.close(); }
// granted
{ const { p, ctx, errs } = await signIn('granted');
  const st = await p.evaluate(() => ({ f: LGClub.isFounder(), g: LGClub.isGranted(), m: LGClub.isMember(), lib: LGClub.hasLibrary(), n: LGLessons.list().length }));
  row(st.f && st.g && !st.m && st.lib, 'Library granted signed in: founder, granted, library open, still not a club member', JSON.stringify(st));
  await p.evaluate(() => switchTab('home')); await sleep(500); const fh = await txt(p, '#t-home');
  row(/library is open for you/.test(fh), 'Library granted: Home says the library is open', '');
  const t = await lessonsTab(p); await p.screenshot({ path: shots + '/fd-granted-lessons.png', fullPage: true });
  row(!/Founding member/i.test(t) && !/Join the Lean Guitarist Club/.test(t), 'Library granted: Lessons tab has no lock card', t.replace(/\s+/g, ' ').slice(0, 120));
  const id = await openClubLesson(p);
  const play = await p.evaluate(async id => { const r = await sb.rpc('lesson_play', { p_lesson: id }); return r.error ? 'refused: ' + r.error.message : (r.data && (r.data.url || r.data.embed) ? 'url given' : JSON.stringify(r.data).slice(0, 80)); }, id);
  row(!!(await p.$('#flFrame')) && /url given/.test(play), 'Library granted: a club lesson plays (live database gives the video)', `lesson ${id}; ${play}`);
  row(errs.length === 0, 'Library granted: no script errors', errs.join(' | ').slice(0, 200)); await ctx.close(); }
// buyer
{ const { p, ctx, errs } = await signIn('buyer');
  const st = await p.evaluate(() => ({ f: LGClub.isFounder(), m: LGClub.isMember(), lib: LGClub.hasLibrary() }));
  const t = await lessonsTab(p);
  row(!st.f && !st.m && !st.lib && /Join the Lean Guitarist Club/.test(t) && !/Founding member/i.test(t), "Buyer, not a founder: keeps today's club card, no founders' card", JSON.stringify(st));
  row(errs.length === 0, 'Buyer: no script errors', errs.join(' | ').slice(0, 200)); await ctx.close(); }
// club
{ const { p, ctx, errs } = await signIn('club');
  const st = await p.evaluate(() => ({ f: LGClub.isFounder(), m: LGClub.isMember(), lib: LGClub.hasLibrary() }));
  const id = await openClubLesson(p);
  row(!st.f && st.m && st.lib && !!(await p.$('#flFrame')), 'Club member: unchanged, a club lesson plays', JSON.stringify(st));
  row(errs.length === 0, 'Club member: no script errors', errs.join(' | ').slice(0, 200)); await ctx.close(); }
await browser.close(); server.close();
console.log(out.join('\n')); console.log(out.some(l => l.startsWith('FAIL')) ? '\nSome rows failed.' : '\nEvery row passed.');
