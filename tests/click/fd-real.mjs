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
const base = process.env.BASE || `http://127.0.0.1:${server.address().port}/`;
/* BASE=<address>/ runs it on a Netlify preview or the live app. Only our own addresses are accepted, checked before any
   session is made, because the session travels in the address's #fragment */
if (!/^(http:\/\/127\.0\.0\.1:\d+|https:\/\/deploy-preview-\d+--leanguitar\.netlify\.app|https:\/\/app\.leanguitarist\.com)\/$/.test(base)) { console.error('BASE is not one of our app addresses: ' + base); process.exit(2); }
const out = []; const row = (ok, what, d = '') => out.push((ok ? 'PASS ' : 'FAIL ') + what + (d ? '  ' + d : ''));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch();
async function signIn(as) {
  const r = await fetch('https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=' + encodeURIComponent(key) + '&to=' + encodeURIComponent('https://leanguitar.netlify.app') + (as === 'club' ? '' : '&as=' + as), { redirect: 'manual' });
  const loc = r.headers.get('location') || ''; const hash = loc.slice(loc.indexOf('#'));
  if (r.status !== 302 || !hash) throw new Error(as + ': test link ' + r.status);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  /* the session is in the #fragment: no top-level page load (a redirect included) may leave our origin, checked before it loads */
  const home = new URL(base).origin;
  await ctx.route('**/*', route => { const r = route.request(); if (r.isNavigationRequest() && r.frame() === r.frame().page().mainFrame() && new URL(r.url()).origin !== home) return route.abort('blockedbyclient'); return route.continue(); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e.message)));
  try { await p.goto(base + hash); } catch (e) { throw new Error(as + ': could not open the app (' + String(e.message || e).replace(/#[^\s'"]*/g, '#<hidden>').split('\n')[0] + ')'); }
  if (new URL(p.url()).origin !== home) throw new Error(as + ': page left ' + home);
  await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && typeof accessOk !== 'undefined' && accessOk, null, { timeout: 60000 });
  await p.evaluate(async () => { await LGClub.refresh(); await LGLessons.load(true); }); await sleep(1500);
  /* past the Day 1 welcome, which every new account sees first with no club card (local flag only) */
  await p.evaluate(() => { localStorage.setItem('lg_ob_started:' + sbUser.id, '1'); });
  return { p, ctx, errs };
}
const txt = (p, s) => p.evaluate(s => (document.querySelector(s) || {}).innerText || '', s);
async function lessonsTab(p) { await p.evaluate(() => { switchTab('lessons'); try { flShelf('course'); flLevel(0); flSkill(''); } catch (e) {} }); await sleep(800); return txt(p, '#t-lessons'); }
async function db(p) { return p.evaluate(async () => {
  const L = LGLessons.list(); const free = L.filter(l => l.free).map(l => l.id); const club = L.filter(l => !l.free).map(l => l.id);
  const play = async id => { const r = await sb.rpc('lesson_play', { p_lesson: id }); if (r.error) return 'error ' + r.error.code; return r.data && (r.data.url || r.data.embed) ? 'ok' : (r.data && r.data.ok === false ? 'no' : 'other'); };
  const open = async id => { const r = await sb.rpc('lesson_open', { p_lesson: id }); if (r.error) throw new Error('lesson_open error ' + r.error.code); return r.data === true; };
  const pr = async n => { const r = await sb.rpc('printable_allowed', { p_name: n }); if (r.error) throw new Error('printable_allowed error ' + r.error.code); return r.data === true; };
  const opens = []; for (const id of club) opens.push(await open(id));
  const plays = []; for (const id of club) plays.push(await play(id));
  return { n: L.length, free, clubN: club.length, freePlay: free.length ? await play(free[0]) : 'none', freeOpen: free.length ? await open(free[0]) : null,
    clubOpens: opens.filter(Boolean).length, clubPlay: club.length ? await play(club[0]) : 'none', clubPlayLast: club.length ? await play(club[club.length - 1]) : 'none',
    playsOk: plays.filter(x => x === 'ok').length, playsNo: plays.filter(x => x === 'no').length, printBook: await pr('g4-s1/p17.pdf'), printStage: await pr('stages/stage-1.pdf') };
}); }
async function openClubLesson(p) { const id = await p.evaluate(() => { const l = LGLessons.list().find(l => !l.free); return l ? l.id : null; }); if (id) { await p.evaluate(id => flOpen(id), id); await sleep(2500); } return id; }

// founder
{ const { p, ctx, errs } = await signIn('founder');
  const st = await p.evaluate(() => ({ e: sbUser.email, f: LGClub.isFounder(), g: LGClub.isGranted(), m: LGClub.isMember(), lib: LGClub.hasLibrary() }));
  row(st.f && !st.g && !st.m && !st.lib, 'Founder signed in (live database): founder, not granted, not a club member, no library', JSON.stringify(st));
  await p.evaluate(() => switchTab('home')); await sleep(500);
  const fh = await txt(p, '#t-home .fc-card');
  row(/Founding member/i.test(fh) && /Your app stays free/.test(fh) && /\$1 for 7 days, then \$19 a month/.test(fh) && /info@leanguitarist\.com/.test(fh) && !/Join the Lean Guitarist Club/.test(fh), "Founder: Home shows the founders' card", fh.replace(/\s+/g, ' ').slice(0, 160));
  await p.screenshot({ path: shots + '/fd-founder-home.png', fullPage: true });
  const t = await lessonsTab(p); await p.screenshot({ path: shots + '/fd-founder-lessons.png', fullPage: true });
  const titles = await p.$$eval('#t-lessons .fl-row, #t-lessons [data-lesson], #t-lessons .fl-card', e => e.length);
  const fdb = await db(p);
  row(titles === fdb.free.length && /Founding member/i.test(t) && !/Join the Lean Guitarist Club/.test(t), "Founder: Lessons tab lists only the free lesson(s), with the founders' card", `${titles} rows shown, ${fdb.free.length} free of ${fdb.n}`);
  await p.evaluate(id => flOpen(id), fdb.free[0]); await sleep(3000);
  const fp = await p.evaluate(() => { const f = document.getElementById('flFrame'); return f ? (f.getAttribute('src') || '').replace(/[?#].*$/, '') : ''; });
  row(fdb.freePlay === 'ok' && fdb.freeOpen === true && !!fp, 'Founder: the free lesson opens in the player on the preview, and the live database plays it and lets them tick it', JSON.stringify({ play: fdb.freePlay, open: fdb.freeOpen, player: fp.slice(0, 60) }));
  row(fdb.clubOpens === 0 && fdb.playsNo === fdb.clubN && fdb.clubPlay === 'no' && fdb.clubPlayLast === 'no' && !fdb.printBook && !fdb.printStage, 'Founder: the live database refuses every club lesson (tick), club videos and club printables', JSON.stringify({ clubOpens: fdb.clubOpens + ' of ' + fdb.clubN, videosRefused: fdb.playsNo + ' of ' + fdb.clubN, play: fdb.clubPlay, playLast: fdb.clubPlayLast, book: fdb.printBook, stage: fdb.printStage }));
  const id = await openClubLesson(p); const lt = await txt(p, '#t-lesson');
  const ttl = await p.evaluate(id => String((LGLessons.list().find(l => l.id === id) || {}).title || ''), id);
  row(id && !(await p.$('#flFrame')) && /Founding member/i.test(lt) && ttl && !lt.includes(ttl), "Founder: a club lesson opened directly shows the founders' card, no player and not the lesson's title", `lesson ${id}; ${lt.replace(/\s+/g, ' ').slice(0, 100)}`);
  const play = await p.evaluate(async id => { const r = await sb.rpc('lesson_play', { p_lesson: id }); return r.error ? 'error ' + r.error.code : JSON.stringify(r.data).slice(0, 80); }, id);
  row(play === JSON.stringify({ ok: false, reason: 'club' }), 'Founder: the live database refuses to play a club lesson', play);
  await p.evaluate(() => showSignin('account')); await sleep(600); const fa = await p.evaluate(() => (document.getElementById('fcAcct') || {}).innerText || '');
  row(/founding member/i.test(fa) && /See the upgrade/.test(fa), 'Founder: account screen says founding member and offers the upgrade', fa.replace(/\s+/g, ' ').slice(0, 120));
  await p.evaluate(() => closeSignin()); await p.evaluate(() => switchTab('home')); await sleep(500);
  await p.locator('#t-home .fc-card button, #t-home .fc-card a').filter({ hasText: 'See the upgrade' }).first().tap(); await sleep(800);
  const sh = await p.evaluate(() => ({ open: getComputedStyle(document.getElementById('loginGate')).display !== 'none', t: (document.getElementById('siBody') || {}).innerText || '', join: !!document.getElementById('fcJoin') }));
  row(sh.open && /Join the Lean Guitarist Club/.test(sh.t) && /\$19/.test(sh.t) && sh.join, "Founder: tapping See the upgrade on Home opens the club sheet with its price and Join button (not pressed)", sh.t.replace(/\s+/g, ' ').slice(0, 140));
  await p.evaluate(() => closeSignin());
  row(errs.length === 0, 'Founder: no script errors', errs.join(' | ').slice(0, 200)); await ctx.close(); }
// granted
{ const { p, ctx, errs } = await signIn('granted');
  const st = await p.evaluate(() => ({ f: LGClub.isFounder(), g: LGClub.isGranted(), m: LGClub.isMember(), lib: LGClub.hasLibrary(), n: LGLessons.list().length }));
  row(st.f && st.g && !st.m && st.lib, 'Library granted signed in: founder, granted, library open, still not a club member', JSON.stringify(st));
  await p.evaluate(() => switchTab('home')); await sleep(500); const fh = await txt(p, '#t-home');
  row(/library is open for you/.test(fh) && /Your app stays free/.test(fh) && /See the upgrade/.test(fh) && !/paid upgrade/.test(fh), "Library granted: Home keeps the founders' card, with the library open", fh.replace(/\s+/g, ' ').slice(0, 140));
  await p.evaluate(() => showSignin('account')); await sleep(600); const ga = await p.evaluate(() => (document.getElementById('fcAcct') || {}).innerText || '');
  row(/founding member/.test(ga) && /library is open for you/.test(ga) && /See the upgrade/.test(ga) && !/Join the Lean Guitarist Club/.test(ga), 'Library granted: account says founding member with the library open, offers the upgrade', ga.replace(/\s+/g, ' ').slice(0, 120));
  await p.evaluate(() => closeSignin());
  const t = await lessonsTab(p); await p.screenshot({ path: shots + '/fd-granted-lessons.png', fullPage: true });
  const gRows = await p.$$eval('#t-lessons .fl-row, #t-lessons [data-lesson], #t-lessons .fl-card', e => e.length);
  row(!/Founding member/i.test(t) && !/Join the Lean Guitarist Club/.test(t) && gRows === st.n, 'Library granted: Lessons tab has no lock card and lists every lesson', `${gRows} of ${st.n} listed`);
  const id = await openClubLesson(p); const gdb = await db(p);
  row(!!(await p.$('#flFrame')) && gdb.playsOk === gdb.clubN && gdb.clubN > 0, 'Library granted: every club lesson plays (live database gives the video for each one)', `lesson ${id} open in the player; videos ${gdb.playsOk} of ${gdb.clubN}`);
  const ui = await p.evaluate(async () => { const club = LGLessons.list().filter(l => !l.free).map(l => l.id); let ok = 0; const bad = [];
    for (const id of club) { flOpen(id); let f = null; for (let i = 0; i < 40 && !f; i++) { await new Promise(r => setTimeout(r, 150)); f = document.getElementById('flFrame'); }
      const t = (document.getElementById('t-lesson') || {}).innerText || ''; if (f && (f.getAttribute('src') || '') && !/Founding member|Join the Lean Guitarist Club/i.test(t)) ok++; else bad.push(id); }
    return { ok, n: club.length, bad: bad.slice(0, 10) }; });
  row(ui.ok === ui.n && ui.n > 0, 'Library granted: every club lesson opens in the player on the preview, no lock', JSON.stringify(ui));
  row(gdb.clubOpens === gdb.clubN && gdb.clubN > 0 && gdb.printBook && gdb.printStage, 'Library granted: the live database lets them tick every club lesson and opens club printables', JSON.stringify({ opens: gdb.clubOpens + ' of ' + gdb.clubN, book: gdb.printBook, stage: gdb.printStage }));
  row(errs.length === 0, 'Library granted: no script errors', errs.join(' | ').slice(0, 200)); await ctx.close(); }
// buyer
{ const { p, ctx, errs } = await signIn('buyer');
  const st = await p.evaluate(() => ({ f: LGClub.isFounder(), m: LGClub.isMember(), lib: LGClub.hasLibrary() }));
  const t = await lessonsTab(p);
  const bdb = await db(p); const titles = await p.$$eval('#t-lessons .fl-row, #t-lessons [data-lesson], #t-lessons .fl-card', e => e.length);
  await p.evaluate(() => switchTab('home')); await sleep(500); const bh = await txt(p, '#t-home .fc-card');
  await p.evaluate(() => showSignin('account')); await sleep(600); const ba = await p.evaluate(() => (document.getElementById('fcAcct') || {}).innerText || '');
  row(!st.f && !st.m && !st.lib && /Join the Lean Guitarist Club/.test(t) && !/Founding member/i.test(t + bh + ba) && /Lean Guitarist Club/.test(bh) && /Lean Guitarist Club/.test(ba) && /Join the Lean Guitarist Club/.test(ba) && !/founding/i.test(ba), "Buyer, not a founder: Home, Lessons and account keep today's club card; no founders' card", JSON.stringify(st) + ' home: ' + bh.replace(/\s+/g, ' ').slice(0, 60));
  row(titles > bdb.free.length && bdb.clubOpens === 0 && bdb.clubPlay === 'no' && !bdb.printBook, 'Buyer: sees every lesson title; the live database refuses club lessons and club printables as before', JSON.stringify({ rows: titles, opens: bdb.clubOpens, play: bdb.clubPlay, book: bdb.printBook }));
  row(errs.length === 0, 'Buyer: no script errors', errs.join(' | ').slice(0, 200)); await ctx.close(); }
// club
{ const { p, ctx, errs } = await signIn('club');
  const st = await p.evaluate(() => ({ f: LGClub.isFounder(), m: LGClub.isMember(), lib: LGClub.hasLibrary() }));
  const id = await openClubLesson(p);
  const cdb = await db(p);
  row(!st.f && st.m && st.lib && !!(await p.$('#flFrame')) && cdb.clubOpens === cdb.clubN && cdb.clubPlay === 'ok' && cdb.printBook, 'Club member: unchanged, every club lesson opens, videos and printables allowed', JSON.stringify({ ...st, opens: cdb.clubOpens + ' of ' + cdb.clubN }));
  await p.evaluate(() => switchTab('home')); await sleep(500); const ch = await txt(p, '#t-home');
  await p.evaluate(() => showSignin('account')); await sleep(600); const ca = await p.evaluate(() => (document.getElementById('fcAcct') || {}).innerText || '');
  await p.evaluate(() => asManage()); await sleep(800); const cm = await p.evaluate(() => (document.getElementById('siBody') || {}).innerText || '');
  row(!/Founding member|See the upgrade|Join the Lean Guitarist Club/i.test(ch + ca) && /Manage my membership/.test(ca) && cm.trim().length > 0 && !/Manage my membership/.test(cm), 'Club member: Home and account keep the member view; Manage my membership opens its steps (nothing submitted)', ca.replace(/\s+/g, ' ').slice(0, 80) + ' | ' + cm.replace(/\s+/g, ' ').slice(0, 80));
  await p.evaluate(() => closeSignin());
  row(errs.length === 0, 'Club member: no script errors', errs.join(' | ').slice(0, 200)); await ctx.close(); }
await browser.close(); server.close();
console.log(out.join('\n')); const failed = out.some(l => l.startsWith('FAIL')); console.log(failed ? '\nSome rows failed.' : '\nEvery row passed.'); process.exitCode = failed ? 1 : 0;
