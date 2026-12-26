// F11 against the real Mux: our own test pictures only, as Mux test videos (watermarked, 10 seconds at most, free).
// The real app and teacher page at phone size, the real SQL in memory and the n8n jobs' own code. The sign-in,
// GoHighLevel and Resend are stand-ins. Mux is reached through a temporary n8n relay that holds the logins, so no
// key is ever on this machine; make it, run this, delete it (docs/005-f11-video-teacher-check.md).
//   F11_RELAY=<relay address> node tests/click/f11-mux.mjs [folder for screenshots]      never prints a link or a token
import { chromium } from 'playwright'; import { createRequire } from 'node:module'; import { createServer } from 'node:http'; import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises'; import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, existsSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os'; import { join, extname, normalize, dirname } from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { runJob } from './f11-n8n.mjs';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), TMP = mkdtempSync(join(tmpdir(), 'f11-')), SHOTS = process.argv[2] || TMP; mkdirSync(SHOTS, { recursive: true });
const { PGlite } = await import(pathToFileURL(join(ROOT, 'tests/sql/node_modules/@electric-sql/pglite/dist/index.js')));
let fails = 0; const ok = (c, m, x) => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : '  got ' + (typeof x === 'string' ? x : JSON.stringify(x)))); if (!c) fails++; }, sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 20000) => { for (const end = Date.now() + ms; ;) { try { const v = await f(); if (v) return v; } catch (_) {} if (Date.now() > end) return null; await sleep(150); } };

/* ---------- the database ---------- */
const db = new PGlite(), U = n => '00000000-0000-4000-8000-00000000000' + n;
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key, email text);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role; grant execute on all functions in schema auth to anon, authenticated, service_role;`);
await db.exec(readFileSync(join(ROOT, 'docs/sql/012-f11-teacher-check.sql'), 'utf8'));
const people = { sam: { id: U(1), email: 'sam@example.com' }, eve: { id: U(2), email: 'eve@example.com' }, jo: { id: U(3), email: 'jo@example.com' } };
for (const p of Object.values(people)) await db.query('insert into auth.users values ($1,$2)', [p.id, p.email]);
await db.query(`insert into public.tc_teachers values ('jo@example.com','Jo',true)`);
let lock = Promise.resolve(); const turn = f => { const r = lock.then(f, f); lock = r.catch(() => {}); return r; };
const call = (who, fn, args) => turn(async () => {
  if (!/^tc_[a-z_]+$/.test(fn)) return { status: 404, body: { message: 'no such function ' + fn } };
  const k = Object.keys(args || {}); await db.exec('set role ' + who.role); await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(who)]);
  try { const v = (await db.query(`select public.${fn}(${k.map((n, i) => `${n} => $${i + 1}`).join(',')}) as v`, k.map(n => args[n]))).rows[0].v; return v === '' ? { status: 204, body: '' } : { status: 200, body: v }; }
  catch (e) { return { status: 400, body: { code: e.code, message: e.message } }; } finally { await db.exec('reset role'); } });
const app = p => ({ role: 'authenticated', sub: p.id, email: p.email }), job = { role: 'service_role' }, sql = async s => (await turn(() => db.query(s))).rows;

/* ---------- the real Mux, through the relay; stand-in payments and emails ---------- */
const RELAY = process.env.F11_RELAY; if (!RELAY) { console.log('F11_RELAY is not set'); process.exit(1); }
const ask = async b => { for (let i = 0; ; i++) { try { return await (await fetch(RELAY, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) })).json(); } catch (e) { if (i > 3) throw new Error('relay not answering'); await sleep(1500); } } };
const muxApi = async (method, path, body) => { const r = await ask({ op: 'mux', method, path, body }); let b = r.body; try { b = JSON.parse(b); } catch (_) {} return { status: r.status, body: b }; };
const orders = [], mails = [], faults = [], made = [], told = [], seen = {}, jobs = JSON.parse(readFileSync(join(ROOT, 'tools/n8n/f11-teacher-check.json'), 'utf8'));
const PRODUCT = '6af3ee89315d976d476ca4c6', PRICE = '6af4c7a829bb57c15298d12b', order = (who, id) => orders.push({ id, who });
async function net(q) {
  const u = new URL(q.url), h = u.host, c = e => 'c-' + e;
  if (h.endsWith('supabase.co')) { if (u.pathname === '/auth/v1/user') { const p = people[String(q.headers.authorization).replace('Bearer ', '').split('.')[2]]; return p ? { status: 200, body: { id: p.id, email: p.email } } : { status: 401, body: {} }; } return call(job, u.pathname.split('/').pop(), q.body); }
  if (h === 'services.leadconnectorhq.com') { if (u.pathname === '/contacts/search') return { status: 200, body: { contacts: [{ id: c(q.body.filters[0].value), email: q.body.filters[0].value }] } };
    if (u.pathname === '/payments/transactions') return { status: 200, body: { data: orders.filter(o => c(o.who) === u.searchParams.get('contactId') && u.searchParams.get('paymentMode') === 'test').map(o => ({ contactId: c(o.who), status: 'succeeded', liveMode: false, amount: 47, amountRefunded: 0, entityType: 'order', entityId: o.id })) } };
    const o = orders.find(x => u.pathname.endsWith('/' + x.id)); return o ? { status: 200, body: { _id: o.id, items: [{ product: { _id: PRODUCT }, price: { _id: PRICE, amount: 47 } }] } } : { status: 404, body: {} }; }
  if (h === 'api.mux.com') { const a = await muxApi(q.method, u.pathname, q.body); if (q.method === 'POST' && a.body && a.body.data) made.push(a.body.data.id); return a; }
  if (h === 'api.resend.com') { mails.push(q.body); return { status: 200, body: { id: 'm' } }; } throw new Error('a request nobody expected: ' + h);
}
const run = async (j, start, item = { json: {} }, o = {}) => { const r = await runJob(jobs[j], start, item, { net, sign: p => ask({ op: 'sign', playback: p }), ...o }); faults.push(...r.faults); return r; };
const api = async (who, body, origin) => (await run(0, 'Request from the app', { json: { headers: { authorization: 'Bearer a.b.' + who, origin }, body } })).reply;
/* Mux's own messages, with the signature n8n worked out from its login: given to the job's code as they come */
let reading = true; const had = new Set(((await ask({ op: 'inbox' })).inbox || []).map(m => m.h)), post = (async () => { while (reading) { await sleep(5000); for (const m of (await ask({ op: 'inbox' })).inbox || []) if (!had.has(m.h)) { had.add(m.h); const r = await run(0, 'Message from Mux', { json: { headers: { 'mux-signature': m.h } }, raw: Buffer.from(m.raw) }, { mac: m.mac }), e = JSON.parse(m.raw); told.push({ type: e.type, status: r.reply && r.reply.status, secs: e.data.duration, ratio: e.data.aspect_ratio }); } } })().catch(e => faults.push('inbox: ' + e.message));

/* ---------- the app, with both switches on in this copy only ---------- */
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' }; let switched = true;
const web = createServer(async (q, r) => { let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html'; const f = normalize(join(ROOT, p)); if (!f.startsWith(ROOT)) return r.end();
  try { let b = await readFile(f); if (switched && p === '/js/teacher-check.js') b = String(b).replace('const TC_ON=false;', 'const TC_ON=true;').replace('checkout:""', 'checkout:"https://pay.example.com/teacher-check"');
    r.writeHead(200, { 'content-type': types[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise(r => web.listen(0, '127.0.0.1', r)); const BASE = `http://127.0.0.1:${web.address().port}/`;
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const errs = [], KEY = 'sb-xoyatbnihfnbovnstewu-auth-token', token = n => { const b = o => Buffer.from(JSON.stringify(o)).toString('base64url'), p = people[n]; return b({ alg: 'HS256', typ: 'JWT' }) + '.' + b({ sub: p.id, email: p.email, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 86400 }) + '.' + n; };
const session = n => ({ access_token: token(n), token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: 'r', user: { id: people[n].id, aud: 'authenticated', role: 'authenticated', email: people[n].email, app_metadata: {}, user_metadata: {}, created_at: '2026-11-01T00:00:00Z' } });
let jobCalls = 0;
async function person(name, { w = 375, h = 812, signedIn = true, hls = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: w < 500, serviceWorkers: 'block', permissions: ['camera', 'microphone'] });
  await ctx.addInitScript(({ s, KEY, hls }) => { if (s && !localStorage.getItem('f11')) { localStorage.setItem(KEY, JSON.stringify(s)); localStorage.setItem('f11', '1'); } window.__open = []; window.open = u => { window.__open.push(String(u)); return null; }; if (hls) { const c = HTMLMediaElement.prototype.canPlayType; HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? '' : c.call(this, t); }; } }, { s: signedIn ? session(name) : null, KEY, hls });
  await ctx.route('**/*', async route => {
    const q = route.request(), u = new URL(q.url()), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, J = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: status === 204 ? '' : JSON.stringify(body) });
    if (u.host.startsWith('127.0.0.1')) return route.continue(); if (/(^|\.)mux\.com$|storage\.googleapis\.com$/.test(u.host)) { seen[u.host] = (seen[u.host] || 0) + 1; return route.continue(); } if (q.method() === 'OPTIONS') return J(200, {});
    if (u.host.endsWith('supabase.co')) {
      const bearer = (q.headers().authorization || '').split('.').pop(), me = people[bearer], table = u.pathname.split('/').pop(), one = /pgrst\.object/.test(q.headers().accept || '');
      if (u.pathname.endsWith('/verify')) { const b = q.postDataJSON(), n = Object.keys(people).find(k => people[k].email === b.email); return n && b.token === '123456' ? J(200, session(n)) : J(400, { error_code: 'otp_expired', msg: 'wrong' }); }
      if (u.pathname.startsWith('/auth/')) return J(200, me ? session(bearer).user : {});
      if (/^tc_/.test(table)) { const a = await call(me ? app(me) : { role: 'anon' }, table, q.postDataJSON()); return J(a.status, a.body); }
      if (u.pathname.endsWith('/rpc/my_products')) return J(200, []); if (table === 'access') return one ? J(200, { email: me && me.email, first_name: 'Sam' }) : J(200, [{ email: me && me.email, first_name: 'Sam' }]); if (table === 'player_settings') return one ? J(200, { usage_data: false }) : J(200, [{ usage_data: false }]);
      if (one && table === 'progress' && q.method() !== 'GET') return J(201, { user_id: me && me.id }); return one ? J(406, { code: 'PGRST116', details: 'The result contains 0 rows', message: 'none' }) : J(q.method() === 'GET' ? 200 : 201, table === 'progress' && q.method() !== 'GET' ? [{ user_id: me && me.id }] : []);
    }
    if (u.host.includes('srv895579') && u.pathname.includes('teacher-check')) { jobCalls++; const h = await q.allHeaders(), a = (await run(0, 'Request from the app', { json: { headers: h, body: q.postDataJSON() } })).reply; return J(a.status, a.body); }
    if (['GET', 'HEAD'].includes(q.method()) && /jsdelivr|fonts\.g/.test(u.host)) return route.continue(); return J(200, {});
  });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(name + ': ' + e.message)); p.on('console', m => { if (/^\[LG ops\] error/.test(m.text())) errs.push(name + ' log: ' + m.text().slice(0, 220)); });
  p.shot = n => p.screenshot({ path: join(SHOTS, n + '.png'), fullPage: true }); p.fit = async n => ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), n + ' fits the screen', await p.evaluate(() => document.documentElement.scrollWidth + '>' + innerWidth)); return p;
}
const plays = (p, s) => until(() => p.evaluate(async s => { const v = document.querySelector(s); if (!v || v.readyState < 2) return false; const a = v.currentTime; await v.play(); await new Promise(r => setTimeout(r, 700)); v.pause(); return v.currentTime > a && v.videoWidth > 0; }, s));

const txt = async (p, x) => (await p.locator(x).innerText()).replace(/\s+/g, ' '), SLOW = 150000, done = {};
try {
await sql('update public.tc_settings set on_sale = true');
const film = join(TMP, 'film.mp4'); execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=9', '-f', 'lavfi', '-i', 'sine=f=196:d=9', '-vf', 'noise=alls=60:allf=t', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '18M', '-pix_fmt', 'yuv420p', '-c:a', 'aac', film]);
const size = readFileSync(film).length; ok(size > 17e6, 'our test video is over two pieces long (' + (size / 1048576).toFixed(1) + ' MB)', size);

/* ---------- 1. the student sends a video filmed upright on a phone, and the signal drops on the way ---------- */
const s = await person('sam'), T = x => s.locator(x); let puts = []; s.on('response', r => { if (r.request().method() === 'PUT') puts.push(r.status()); });
await s.goto(BASE + '#teacher-check'); await s.waitForSelector('[data-tc=film]', { timeout: 20000 }); await T('#tcFile').setInputFiles(film); await s.waitForSelector('#tcPrev');
await T('#tcName').fill('Sam'); await T('#tcNote').fill('My G to C change'); await T('#tcAdult').check(); await T('#tcYes').check(); order(people.sam.email, 'ord-1'); if (await T('[data-tc=pay]').count()) await T('[data-tc=pay]').click(); if (await T('[data-tc=paid]').count()) await T('[data-tc=paid]').click();
ok(await until(async () => await T('[data-tc=send]').count() && !(await T('[data-tc=send]').isDisabled())), 'paid (a stand-in payment): it can be sent'); await T('[data-tc=send]').click(); await s.waitForSelector('#tcBar');
ok(await until(() => puts.length >= 1, SLOW), 'the first piece reached Mux'); await s.context().setOffline(true); await sleep(4000); await s.shot('1-no-signal'); await s.context().setOffline(false);
ok(await until(async () => /Your teacher has your video/.test(await txt(s, '#tcBox')), SLOW), 'the signal dropped and came back: Mux has the whole video', await txt(s, '#tcBox')); ok(puts.filter(x => x === 308).length >= 1 && puts.some(x => x === 200 || x === 201), 'sent in pieces', puts); await s.shot('2-sent');
const id = (await sql('select id from public.tc_checks'))[0].id, up = made[0], row = async () => (await sql('select status, secs, ratio from public.tc_checks'))[0];
ok(await until(async () => (await row()).status === 'waiting', SLOW), 'Mux\'s own message, with a signature our job accepts, puts it on the teacher\'s list', { row: await row(), told }); ok(Math.abs(Number((await row()).ratio) - .5625) < .01 && Number((await row()).secs) > 8, 'with its length and its upright shape', await row());
const asset = (await muxApi('GET', '/video/v1/uploads/' + up)).body.data.asset_id, info = (await muxApi('GET', '/video/v1/assets/' + asset)).body.data; ok(info.test === true && info.playback_ids.every(p => p.policy === 'signed'), 'a test video, private links only', { test: info.test, n: info.playback_ids.length });

/* ---------- 2. the teacher: a computer for hls.js, then a phone ---------- */
const t = await person('jo', { w: 1280, h: 900, hls: true }), Q = (x, o) => t.locator(x, o); await t.goto(BASE + 'teacher.html'); await Q('[data-tt=open]').first().click({ timeout: 20000 });
ok(await plays(t, '#ttRev video') && await t.evaluate(() => !!window.Hls), 'computer: the video plays from Mux through hls.js'); const shape = await t.evaluate(() => { const v = document.querySelector('#ttRev video'); return [v.videoWidth, v.videoHeight, v.duration]; }); ok(shape[0] < shape[1], 'upright', shape);
await t.evaluate(() => { document.querySelector('#ttRev video').currentTime = 6; }); ok(await until(() => t.evaluate(() => { const v = document.querySelector('#ttRev video'); return Math.abs(v.currentTime - 6) < .3 && v.readyState >= 2 && !v.seeking; })), 'jumping to 0:06 works'); await t.locator('[data-do=f5]').click(); await Q('.tcr-new textarea').fill('Keep this finger down'); await Q('[data-do=save]').click(); await until(async () => await Q('.tcr-c').count() === 1);
await Q('[data-do=draw]').click(); await Q('.tcr-ink').scrollIntoViewIfNeeded(); const box = await Q('.tcr-ink').boundingBox(); await t.mouse.move(box.x + box.width * .3, box.y + box.height * .3); await t.mouse.down(); await t.mouse.move(box.x + box.width * .6, box.y + box.height * .6, { steps: 6 }); await t.mouse.up(); await Q('[data-do=drawend]').click(); await Q('.tcr-new textarea').fill('This thumb'); await Q('[data-do=save]').click(); ok(await until(async () => await Q('.tcr-c').count() === 2), 'a comment and a drawing on it'); await t.shot('3-teacher');
await Q('[data-tt=finish]').click(); await Q('#ttMsg').fill('Hi Sam, nice steady hand.'); await until(async () => /Saved/.test(await txt(t, '#ttSaved')));
await Q('[data-tt=rec]').click(); await until(async () => !(await Q('[data-tt=shoot]').isDisabled())); await Q('[data-tt=shoot]').click(); await until(async () => (await Q('[data-tt=shoot]').innerText()) === 'Stop'); await sleep(5000); await Q('[data-tt=shoot]').click(); await Q('[data-tt=use]').click();
ok(await until(async () => /Ready, 0:0/.test(await txt(t, '#ttVid')), SLOW), 'a reply filmed in the browser: Mux can read it', await txt(t, '#ttVid')); await Q('[data-tt=playreply]').click(); ok(await plays(t, '#ttPlay video'), 'and it plays back from Mux'); await t.shot('4-reply');
const tp = await person('jo', { w: 375, h: 812 }); await tp.goto(BASE + 'teacher.html'); await tp.locator('[data-tt=open]').first().click({ timeout: 20000 }); ok(await plays(tp, '#ttRev video'), 'phone size: the teacher\'s page plays it too'); await tp.fit('teacher on a phone'); await tp.shot('5-teacher-phone'); await tp.context().close();
await Q('[data-tt=send]').click(); ok(await until(async () => /Sent to Sam/.test(await txt(t, '#ttBox'))), 'sent to the student', await txt(t, '#ttBox'));

/* ---------- 3. the feedback, on a phone ---------- */
await s.goto(BASE); await s.reload(); await T('.tc-home').first().click({ timeout: 20000 }); await T('[data-tc=open]').first().click({ timeout: 20000 }); ok(await until(async () => await T('.tcr-c').count() === 2), 'the student sees both comments'); ok(await plays(s, '#tcRev video'), 'on their own video, from Mux'); ok(!/\bJo\b/.test(await txt(s, '#tcBox')), 'with no teacher\'s name'); await s.fit('feedback'); await s.shot('6-feedback'); await T('[data-tc=reply]').click(); ok(await plays(s, '#tcReply video'), 'the teacher\'s reply plays'); await s.shot('7-reply');
const link = async () => { const a = await api('sam', { action: 'play', check: id }); return a.body.url || a.body.src || (a.body.playback ? `https://stream.mux.com/${a.body.playback}.m3u8?token=${a.body.token}` : JSON.stringify(Object.keys(a.body))); }, l = await link(), get = async u => (await fetch(u)).status;
ok(await get(l) === 200, 'the job\'s own link opens', l.startsWith('http') ? 'a refusal' : l); ok(await get(l.split('?')[0]) === 403, 'without its signature it is refused'); const other = (await muxApi('GET', '/video/v1/assets')).body.data.flatMap(a => a.playback_ids || []).map(p => p.id).find(p => !l.includes(p)); ok(await get(`https://stream.mux.com/${other}.m3u8?${l.split('?')[1]}`) === 403, 'one video\'s link doesn\'t open another video');

/* ---------- 4. a file that isn't a video, and one stopped before it is sent ---------- */
order(people.eve.email, 'ord-eve'); let e = await api('eve', { action: 'start', name: 'Eve', adult: true, send: true }, BASE.slice(0, -1)); ok(e.body.ok, 'a second student starts', { ok: e.body.ok, error: e.body.error }); const eu = made[made.length - 1], eurl = (await muxApi('GET', '/video/v1/uploads/' + eu)).body.data.url;
await fetch(eurl, { method: 'PUT', body: 'this is not a video' }); const mine = async () => (await call(app(people.eve), 'tc_mine', {})).body[0]; ok(await until(async () => (await mine()).error, SLOW), 'Mux can\'t read the file: the student is asked for another', await mine());
e = await api('eve', { action: 'again', check: (await mine()).id }, BASE.slice(0, -1)); ok(e.body.ok, 'a new address, without paying again'); const eu2 = made[made.length - 1];

/* ---------- 5. deleting ---------- */
await call(app(people.eve), 'tc_delete_video', { p_check: (await mine()).id }); await T('[data-tc=del]').click(); await until(async () => /Yes, delete/.test(await txt(s, '#tcBox'))); await T('[data-tc=del]').click(); ok(await until(async () => /The videos have been deleted/.test(await txt(s, '#tcBox'))), 'the student deletes'); await run(1, 'Every hour');
ok((await muxApi('GET', '/video/v1/assets/' + asset)).status === 404, 'the clean-up job deletes the video at Mux'); ok((await muxApi('GET', '/video/v1/uploads/' + eu2)).body.data.status === 'cancelled', 'and cancels the address that was never used', (await muxApi('GET', '/video/v1/uploads/' + eu2)).body.data.status); await run(1, 'Every hour');
const left = (await muxApi('GET', '/video/v1/assets')).body.data.filter(a => made.includes(a.upload_id)); ok(left.length === 0, 'nothing of ours is left at Mux', left.map(a => [a.status, a.passthrough])); const list = (await call(job, 'tc_to_delete', {})).body; ok(list.checks.length === 0 && list.trash.length === 0, 'and the to-delete list is empty', { c: list.checks.length, t: list.trash.length });
ok(await until(async () => await get(l) !== 200, 60000), 'the old link stops working'); ok(told.every(m => m.status === 200), 'every message from Mux was accepted', told); ok(!faults.length, 'no faults', faults); ok(!errs.length, 'no script errors', errs.map(x => x.replace(/https?:\S+|token=\S+/g, '[link]')));
} catch (e) { fails++; console.log('STOPPED: ' + String(e.stack).replace(/https?:\/\/\S+/g, '[link]').split('\n').slice(0, 6).join('\n')); console.log('faults', faults, 'told', told); for (const c of browser.contexts()) for (const p of c.pages()) { await p.screenshot({ path: join(SHOTS, 'stopped-' + Math.random().toString(36).slice(2, 6) + '.png') }).catch(() => {}); console.log((await p.evaluate(() => (document.querySelector('#tcBox,#ttBox') || document.body).innerText).catch(() => '')).slice(0, 400)); } }
reading = false; await post; for (const u of made) { const x = (await muxApi('GET', '/video/v1/uploads/' + u)).body.data || {}; if (x.asset_id) await muxApi('DELETE', '/video/v1/assets/' + x.asset_id); else if (x.status === 'waiting') await muxApi('PUT', '/video/v1/uploads/' + u + '/cancel'); }
await browser.close(); web.close(); console.log('hosts', Object.keys(seen).map(h => h.replace(/^[^.]*\./, '*.')).filter((h, i, a) => a.indexOf(h) === i).join(', ')); console.log(fails ? `\n${fails} FAILED` : '\nALL PASS', ' screenshots: ' + SHOTS); process.exit(fails ? 1 : 0);
