// F11 end to end, on this machine only (not part of CI): the done-means test in docs/005-f11-video-teacher-check.md.
// The real app and teacher page in Chrome, the real SQL in an in-memory Postgres, and the n8n jobs' own code.
// Mux, GoHighLevel, Resend and the sign-in are stand-ins here; the stand-in Mux really stores and converts the
// video. Nothing leaves this machine except public page files (fonts, hls.js, supabase-js).
//   (cd tests/sql && npm i) && node tests/click/f11-real.mjs [folder for screenshots]      needs Google Chrome and ffmpeg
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

/* ---------- stand-ins: GoHighLevel, Mux, Resend ---------- */
const PRODUCT = '6af3ee89315d976d476ca4c6', PRICE = '6af4c7a829bb57c15298d12b', orders = []; let ghlDown = false, muxDown = false;
const order = (who, id, o = {}) => orders.push({ id, who, live: false, back: 0, status: 'succeeded', product: PRODUCT, price: PRICE, ...o });
const keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), HOOK = 'test-secret', jobs = JSON.parse(readFileSync(join(ROOT, 'tools/n8n/f11-teacher-check.json'), 'utf8'));
const mux = { ups: {}, assets: {}, gone: [], cancelled: [], asked: [], cut: 0 }, mails = [], faults = []; let seq = 0;
async function net(q) {
  const u = new URL(q.url), h = u.host;
  if (h.endsWith('supabase.co')) {
    if (u.pathname === '/auth/v1/user') { const p = people[String(q.headers.authorization).replace('Bearer ', '').split('.')[2]]; return p ? { status: 200, body: { id: p.id, email: p.email } } : { status: 401, body: {} }; }
    return call(job, u.pathname.split('/').pop(), q.body);
  }
  if (h === 'services.leadconnectorhq.com') {
    if (ghlDown) return { status: 502, body: 'bad gateway' }; const c = e => 'c-' + e;
    if (u.pathname === '/contacts/search') return { status: 200, body: { contacts: [{ id: 'c-someone', email: 'x' + q.body.filters[0].value }, { id: c(q.body.filters[0].value), email: q.body.filters[0].value }] } };
    if (u.pathname === '/payments/transactions') return { status: 200, body: { data: orders.filter(o => c(o.who) === u.searchParams.get('contactId') && (o.live ? 'live' : 'test') === u.searchParams.get('paymentMode')).map(o => ({ contactId: c(o.who), status: o.status, liveMode: o.live, amount: 47, amountRefunded: o.back, entityType: 'order', entityId: o.id })) } };
    const o = orders.find(x => u.pathname.endsWith('/' + x.id)); return o ? { status: 200, body: { _id: o.id, items: [{ product: { _id: o.product }, price: { _id: o.price, amount: 47 } }] } } : { status: 404, body: {} };
  }
  if (h === 'api.mux.com') {
    if (muxDown) return new Error('timeout'); if (q.cred !== 'LEA112 | Mux | teacher check videos') return { status: 401, body: {} };
    if (q.method === 'POST') { const id = 'up' + (++seq) + 'x'.repeat(8); mux.asked.push(q.body); mux.ups[id] = { id, got: Buffer.alloc(0), pass: q.body.new_asset_settings.passthrough, origin: q.body.cors_origin }; return { status: 201, body: { data: { id, url: `${UP}/up/${id}`, status: 'waiting' } } }; }
    const id = u.pathname.split('/')[4]; if (q.method === 'DELETE') { if (!mux.assets[id]) return { status: 404, body: '' }; delete mux.assets[id]; mux.gone.push(id); return { status: 204, body: '' }; }
    if (q.method === 'PUT') { const x = mux.ups[id]; if (!x) return { status: 404, body: '' }; if (x.asset) return { status: 403, body: '' }; mux.cancelled.push(id); return { status: 200, body: '{}' }; } return { status: 200, body: '{}' };
  }
  if (h === 'api.resend.com') { const had = mails.find(m => m.idem === q.headers['idempotency-key']); if (!had) mails.push({ idem: q.headers['idempotency-key'], ...q.body }); return { status: 200, body: { id: 'm' } }; }
  throw new Error('a request nobody expected: ' + q.url);
}
const run = async (j, start, item = { json: {} }) => { const r = await runJob(jobs[j], start, item, { net, hookSecret: HOOK, playKey: keys.privateKey }); faults.push(...r.faults); return r; };
const api = async (who, body, origin) => (await run(0, 'Request from the app', { json: { headers: { authorization: who && 'Bearer a.b.' + who, origin }, body } })).reply;
const tell = async (type, data, { secret = HOOK, t = Math.floor(Date.now() / 1000) } = {}) => { const raw = Buffer.from(JSON.stringify({ type, data })), v1 = crypto.createHmac('sha256', secret).update(t + '.' + raw).digest('hex'); return (await run(0, 'Message from Mux', { json: { headers: { 'mux-signature': `t=${t},v1=${v1}` } }, raw })).reply; };
const probe = (f, e) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', e, '-of', 'csv=p=0', f]).toString().trim();
async function convert(x) { /* what Mux does once a video has arrived */
  const f = join(TMP, x.id + '.bin'), as = 'as' + x.id, pb = 'pb' + x.id, dir = join(TMP, pb); mkdirSync(dir); writeFileSync(f, x.got); x.asset = as;
  try { execFileSync('ffmpeg', ['-v', 'quiet', '-i', f, '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'hls', '-hls_time', '2', '-hls_playlist_type', 'vod', '-hls_segment_filename', join(dir, pb + '-%d.ts'), join(dir, 'i.m3u8')]); }
  catch (e) { mux.assets[as] = 1; return tell('video.asset.errored', { id: as, upload_id: x.id }); }
  mux.assets[as] = pb; const secs = readFileSync(join(dir, 'i.m3u8'), 'utf8').match(/#EXTINF:([\d.]+)/g).reduce((a, s) => a + Number(s.slice(8)), 0);
  const [w, h] = probe(join(dir, pb + '-0.ts'), 'stream=width,height').split(/[\n,]/).filter(Boolean).map(Number), d = { id: as, upload_id: x.id, duration: x.secs || secs, aspect_ratio: `${w}:${h}`, tracks: [{ type: 'video' }, { type: 'audio' }], playback_ids: [{ id: pb, policy: 'signed' }] };
  await tell('video.asset.ready', d); await tell('video.asset.ready', d); /* Mux can send the same message twice */
}
const upServer = createServer((q, r) => {
  const x = mux.ups[q.url.split('/')[2]], cors = { 'access-control-allow-origin': x ? x.origin : 'null', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'PUT', ...(x && /reply/.test(x.pass) ? {} : { 'access-control-expose-headers': 'Range' }) };
  if (q.method === 'OPTIONS') { r.writeHead(200, cors); return r.end(); } if (!x) { r.writeHead(404, cors); return r.end(); }
  const parts = []; q.on('data', d => parts.push(d)); q.on('end', () => {
    const body = Buffer.concat(parts), m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(q.headers['content-range'] || '');
    if (m) { if (Number(m[1]) !== x.got.length) { r.writeHead(503, cors); return r.end(); } x.pieces = (x.pieces || 0) + 1;
      if (mux.cut && x.pieces === 2) { mux.cut--; x.got = Buffer.concat([x.got, body.subarray(0, 9000)]); return q.socket.destroy(); } /* the signal drops part way through a piece */
      x.got = Buffer.concat([x.got, body]); if (x.got.length === Number(m[3])) { r.writeHead(200, cors); r.end(); x.done = convert(x); return; } }
    r.writeHead(308, { ...cors, ...(x.got.length ? { range: 'bytes=0-' + (x.got.length - 1) } : {}) }); r.end();
  });
}); await new Promise(r => upServer.listen(0, '127.0.0.1', r)); const UP = 'http://127.0.0.1:' + upServer.address().port;

/* ---------- the app, with both switches on in this copy only ---------- */
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' }; let switched = true;
const web = createServer(async (q, r) => { let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html'; const f = normalize(join(ROOT, p)); if (!f.startsWith(ROOT)) return r.end();
  try { let b = await readFile(f); if (switched && p === '/js/teacher-check.js') b = String(b).replace('const TC_ON=false;', 'const TC_ON=true;').replace('checkout:""', 'checkout:"https://pay.example.com/teacher-check"'); if (p === '/js/tc-video.js') b = String(b).replace('piece:8*1024*1024', 'piece:32*1024');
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
    if (u.host.startsWith('127.0.0.1')) return route.continue(); if (q.method() === 'OPTIONS') return J(200, {});
    if (u.host.endsWith('supabase.co')) {
      const bearer = (q.headers().authorization || '').split('.').pop(), me = people[bearer], table = u.pathname.split('/').pop(), one = /pgrst\.object/.test(q.headers().accept || '');
      if (u.pathname.endsWith('/verify')) { const b = q.postDataJSON(), n = Object.keys(people).find(k => people[k].email === b.email); return n && b.token === '123456' ? J(200, session(n)) : J(400, { error_code: 'otp_expired', msg: 'wrong' }); }
      if (u.pathname.startsWith('/auth/')) return J(200, me ? session(bearer).user : {});
      if (/^tc_/.test(table)) { const a = await call(me ? app(me) : { role: 'anon' }, table, q.postDataJSON()); return J(a.status, a.body); }
      if (u.pathname.endsWith('/rpc/my_products')) return J(200, []); if (table === 'access') return one ? J(200, { email: me && me.email, first_name: 'Sam' }) : J(200, [{ email: me && me.email, first_name: 'Sam' }]); if (table === 'player_settings') return one ? J(200, { usage_data: false }) : J(200, [{ usage_data: false }]);
      if (one && table === 'progress' && q.method() !== 'GET') return J(201, { user_id: me && me.id }); return one ? J(406, { code: 'PGRST116', details: 'The result contains 0 rows', message: 'none' }) : J(q.method() === 'GET' ? 200 : 201, table === 'progress' && q.method() !== 'GET' ? [{ user_id: me && me.id }] : []);
    }
    if (u.host.includes('srv895579') && u.pathname.includes('teacher-check')) { jobCalls++; const h = await q.allHeaders(), a = (await run(0, 'Request from the app', { json: { headers: h, body: q.postDataJSON() } })).reply; return J(a.status, a.body); }
    if (u.host === 'stream.mux.com') { const f = u.pathname.slice(1);
      if (f.endsWith('.ts')) return route.fulfill({ status: 200, headers: cors, contentType: 'video/mp2t', body: readFileSync(join(TMP, f.split('-')[0], f)) });
      const pb = f.replace('.m3u8', ''), [a, b, s] = (u.searchParams.get('token') || '..').split('.'), c = JSON.parse(Buffer.from(b, 'base64url') || '{}'), good = crypto.verify('RSA-SHA256', Buffer.from(a + '.' + b), keys.publicKey, Buffer.from(s, 'base64url')) && c.sub === pb && c.aud === 'v' && c.exp > Date.now() / 1000 && c.kid;
      return good && Object.values(mux.assets).includes(pb) ? route.fulfill({ status: 200, headers: cors, contentType: 'application/vnd.apple.mpegurl', body: readFileSync(join(TMP, pb, 'i.m3u8')) }) : J(403, {}); }
    if (['GET', 'HEAD'].includes(q.method()) && /jsdelivr|fonts\.g/.test(u.host)) return route.continue(); return J(200, {});
  });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(name + ': ' + e.message)); p.on('console', m => { if (/^\[LG ops\] error/.test(m.text())) errs.push(name + ' log: ' + m.text().slice(0, 220)); });
  p.shot = n => p.screenshot({ path: join(SHOTS, n + '.png'), fullPage: true }); p.fit = async n => ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), n + ' fits the screen', await p.evaluate(() => document.documentElement.scrollWidth + '>' + innerWidth)); return p;
}
const plays = (p, s) => until(() => p.evaluate(async s => { const v = document.querySelector(s); if (!v || v.readyState < 2) return false; const a = v.currentTime; await v.play(); await new Promise(r => setTimeout(r, 700)); v.pause(); return v.currentTime > a && v.videoWidth > 0; }, s));

try {
/* ---------- 1. switched off ---------- */
switched = false; let s = await person('sam'); await s.goto(BASE + '#teacher-check'); await s.waitForSelector('[aria-label="Your account"]'); await sleep(2500);
ok(await s.evaluate(() => !LGTeacherCheck.on() && !TABS.some(t => t.id === 'tcheck') && !document.querySelector('#t-tcheck.active') && LGTeacherCheck.homeHtml() === '' && LGTeacherCheck.button() === '') && jobCalls === 0, 'switched off: no tab, no card, no call to the job'); await s.context().close(); switched = true;

/* ---------- 2. the student ---------- */
s = await person('sam'); const T = x => s.locator(x), txt = async (p, x) => (await p.locator(x).innerText()).replace(/\s+/g, ' ');
await s.goto(BASE + '#teacher-check'); await s.waitForSelector('#t-tcheck.active #tcBox .card', { timeout: 20000 }); await until(async () => /Not open yet/.test(await txt(s, '#tcBox')));
ok(/Not open yet/.test(await txt(s, '#tcBox')) && await T('[data-tc=film]').count() === 0, 'the email\'s address opens the tab; the database switch is off, so nothing is for sale');
ok((await api('sam', { action: 'start', adult: true, send: true })).body.error === 'not_paid', 'the job refuses a video with no payment');
order(people.sam.email, 'ord-early'); let a = await api('sam', { action: 'start', adult: true, send: true }); ok(a.status === 403 && a.body.error === 'closed', 'and refuses one while the sale is off, even with a payment', a); orders.pop();
await sql('update public.tc_settings set on_sale = true'); await s.reload(); await s.waitForSelector('[data-tc=film]', { timeout: 20000 }).catch(async () => { await s.evaluate(() => switchTab('tcheck')); await s.waitForSelector('[data-tc=film]'); });
ok(/\$47 for one check\. Charged in US dollars/.test(await txt(s, '#tcBox')), 'on sale: the price and currency show'); await s.fit('home'); await s.shot('1-home');
const long = join(TMP, 'long.mp4'), text = join(TMP, 'a.txt'); execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x48:r=2', '-t', '330', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', long]); writeFileSync(text, 'hello');
await T('#tcFile').setInputFiles(long); await until(() => T('.tc-msg.bad').count()); ok(/5 minutes|5:00/.test(await txt(s, '.tc-msg.bad')), 'a video over 5 minutes is refused on the phone', await txt(s, '#tcBox')); await T('#tcFile').setInputFiles(text); await until(async () => /isn't a video/.test(await txt(s, '#tcBox'))); ok(/isn't a video/.test(await txt(s, '#tcBox')), 'and so is a file that isn\'t a video');
await T('[data-tc=film]').click(); await until(async () => !(await T('[data-tc=rec]').isDisabled())); await s.fit('camera'); await T('[data-tc=rec]').click(); ok(await until(async () => /[1-4]/.test(await txt(s, '#tcCount'))), 'filming: it counts in'); await until(async () => (await T('[data-tc=rec]').innerText()) === 'Stop'); await sleep(4200); await s.shot('2-film'); await T('[data-tc=rec]').click();
await s.waitForSelector('#tcPrev'); ok(await plays(s, '#tcPrev'), 'the recording plays back'); await s.fit('check'); ok(await until(() => T('[data-tc=pay]').isDisabled()), 'paying waits for the name and both boxes');
await T('#tcName').fill('Sam'); await T('#tcNote').fill('My G to C change'); await T('#tcAdult').check(); ok(await T('[data-tc=pay]').isDisabled(), 'one box is not enough'); await T('#tcYes').check(); await until(async () => !(await T('[data-tc=pay]').isDisabled())); await s.shot('3-check');
await T('[data-tc=pay]').click(); ok((await s.evaluate(() => window.__open[0])) === 'https://pay.example.com/teacher-check?email=sam%40example.com', 'pay opens the checkout with the student\'s own email', await s.evaluate(() => window.__open));
order(people.sam.email, 'ord-other', { product: 'x' }); order(people.sam.email, 'ord-19', { price: 'y' }); order(people.sam.email, 'ord-back', { back: 47 }); order(people.sam.email, 'ord-live', { live: true }); order(people.sam.email, 'ord-fail', { status: 'failed' }); order(people.eve.email, 'ord-eve');
await T('[data-tc=paid]').click(); ok(await until(async () => /haven't seen your payment/.test(await txt(s, '#tcPay'))), 'another product, another price, a refund, a failed payment, a live one, or someone else\'s: none of them count', await txt(s, '#tcPay'));
ghlDown = true; const f0 = faults.length; await T('[data-tc=paid]').click(); ok(await until(async () => /couldn't check that just now/.test(await txt(s, '#tcPay'))) && faults.length > f0, 'GoHighLevel down: it says to try again, not "no payment", and we are told', await txt(s, '#tcPay')); ghlDown = false; const planned = faults.splice(0).length;
ok(Object.keys(mux.ups).length === 0, 'nothing has been uploaded before the payment');
await s.reload(); await s.waitForSelector('[aria-label="Your account"]'); await sleep(1500); await s.evaluate(() => switchTab('tcheck')); await s.waitForSelector('#tcPrev'); ok(await T('#tcName').inputValue() === 'Sam' && await plays(s, '#tcPrev'), 'closing the app keeps the video, the name and the note');
order(people.sam.email, 'ord-1'); if (await T('[data-tc=paid]').count()) await T('[data-tc=paid]').click(); await until(async () => await T('[data-tc=send]').count() && !(await T('[data-tc=send]').isDisabled())); ok(await T('[data-tc=send]').count() === 1, 'paid: the button becomes Send my video'); mux.cut = 1;
await T('[data-tc=send]').click(); await s.waitForSelector('#tcBar'); await s.shot('4-send'); ok(await until(async () => /Your teacher has your video/.test(await txt(s, '#tcBox')), 60000), 'sent, through a dropped signal', await txt(s, '#tcBox'));
const up1 = Object.values(mux.ups)[0]; ok(up1.pieces > 2 && mux.cut === 0, 'in pieces, carrying on from where it stopped', { pieces: up1.pieces, cut: mux.cut }); ok(mux.asked[0].test === true && mux.asked[0].cors_origin === BASE.slice(0, -1) && mux.asked[0].new_asset_settings.playback_policies.join() === 'signed', 'as a private test video', mux.asked[0]);
ok((await sql('select secs, ratio, status, name, first_name, note from public.tc_checks').catch(() => sql('select secs, ratio, status, first_name, note from public.tc_checks')))[0].status === 'waiting', 'the database has it, ready for the teacher'); await s.shot('5-sent'); await s.fit('sent');
ok(await until(() => s.evaluate(async () => !(await LGTCVideo.kept(sbUser.id)))), 'and the copy on the phone is gone'); a = await api('sam', { action: 'status' }); ok(a.body.paid === 0, 'the payment is used up', a); a = await api('sam', { action: 'start', adult: true, send: true }); ok(a.body.error === 'not_paid', 'and can\'t start a second check', a);

/* ---------- 3. who can do what ---------- */
const id = (await sql('select id from public.tc_checks'))[0].id;
for (const [w, b, e] of [[null, { action: 'status' }, 'signed_out'], ['nobody', { action: 'play', check: id }, 'signed_out'], ['eve', { action: 'play', check: id }, 'not_yours'], ['eve', { action: 'reply', check: id }, 'not_yours'], ['eve', { action: 'again', check: id }, 'has_video'], ['sam', { action: 'reply', check: id }, 'not_yours'], ['sam', { action: 'play', check: id, which: 'reply' }, 'not_yours'], ['sam', { action: 'play', check: "x' or 1=1" }, 'bad_check'], ['sam', { action: 'nope' }, 'bad_action'], ['eve', { action: 'start', adult: false, send: true }, 'no_consent']]) { a = await api(w, b); ok(a.body.ok === false && a.body.error === e, `${w || 'signed out'}: ${b.action}${b.which ? ' ' + b.which : ''} is refused (${e})`, a); }
let two = await Promise.all([api('eve', { action: 'start', name: 'Eve', adult: true, send: true }, 'https://evil.example'), api('eve', { action: 'start', name: 'Eve', adult: true, send: true })]); ok(two.every(x => x.body.ok) && two[0].body.id === two[1].body.id, 'two taps at once: one check, one payment', two); ok(mux.asked.slice(-2).every(x => x.cors_origin === 'https://app.leanguitarist.com'), 'an upload address only works from our own pages');
const eid = two[0].body.id, eu = () => Object.values(mux.ups).filter(x => x.pass === eid + ':video').pop(); muxDown = true; a = await api('eve', { action: 'again', check: eid }); ok(a.status === 503 && a.body.error === 'try_later', 'Mux down: try again later', a); muxDown = false; ok(faults.splice(0).length === 1, 'and we are told once');
a = await tell('video.asset.ready', { id: 'asevil', upload_id: eu().id, duration: 9, playback_ids: [{ id: 'pbevil', policy: 'signed' }], tracks: [{ type: 'video' }] }, { secret: 'wrong' }); ok(a.status === 401, 'a forged message from "Mux" is refused', a); a = await tell('video.asset.ready', { id: 'asevil', upload_id: eu().id }, { t: Math.floor(Date.now() / 1000) - 900 }); ok(a.status === 401, 'and so is an old one', a);
let x = eu(); x.got = readFileSync(text); await convert(x); a = (await call(app(people.eve), 'tc_mine', {})).body[0]; ok(a.status === 'uploading' && a.error, 'a file Mux can\'t read: the student is asked for another', a); a = await api('eve', { action: 'again', check: eid }); ok(a.body.ok, 'without paying again', a);
x = eu(); x.got = up1.got; x.secs = 331; await convert(x); a = (await call(app(people.eve), 'tc_mine', {})).body[0]; ok(a.error === 'too_long', 'a video that turns out longer than 5 minutes is sent back', a); await api('eve', { action: 'again', check: eid }); x = eu(); x.got = up1.got; await convert(x); ok((await call(app(people.eve), 'tc_mine', {})).body[0].status === 'waiting', 'the next one goes through');

/* ---------- 4. emails ---------- */
await run(2, 'Every 10 minutes'); await run(2, 'Every 10 minutes'); ok(mails.length === 2 && mails.every(m => /A new video to review/.test(m.subject) && m.to.join() === 'delivered+teacher-check@resend.dev' && /^\[TEST\]/.test(m.subject)), 'the teacher\'s email goes once per video, and only to the test inbox', mails.map(m => [m.subject, m.to])); ok(!/sam@|eve@/.test(JSON.stringify(mails)), 'with no student address in it');

/* ---------- 5. the teacher ---------- */
let t = await person('eve', { w: 1280, h: 900, signedIn: false, hls: true }); const Q = (z, o) => t.locator(z, o), sign = async (m, c) => { await Q('#ttMail').fill(m); await Q('form .btn').first().click(); await t.waitForSelector('#ttCode'); await Q('#ttCode').fill(c); await Q('form .btn').first().click(); };
await t.goto(BASE + 'teacher.html'); await t.waitForSelector('#ttMail'); await sign('eve@example.com', '123456'); ok(await until(async () => /This page is for teachers/.test(await txt(t, '#ttBox'))), 'a student who finds the teacher\'s page sees nothing'); await Q('[data-tt=out]').click(); await t.waitForSelector('#ttMail');
await sign('jo@example.com', '111111'); ok(await until(async () => /wrong or too old/.test(await txt(t, '#toast'))), 'a wrong code says so'); errs.length = 0; await Q('#ttCode').fill('123 456'); await Q('form .btn').first().click(); ok(await until(async () => /2 videos to review/.test(await txt(t, '#ttBox'))), 'the teacher signs in and sees both videos', await txt(t, '#ttBox')); await t.shot('6-queue'); ok(!/@example/.test(await txt(t, '#ttBox')), 'first names only');
await Q('.tt-q', { hasText: 'Sam' }).locator('[data-tt=open]').click(); await t.waitForSelector('#ttRev video, #ttRev .tcr-play', { timeout: 20000 }); ok(await plays(t, '#ttRev video') && await t.evaluate(() => !!window.Hls), 'the student\'s video plays, through hls.js'); await t.fit('review');
await Q('[data-do=f5]').click(); await Q('.tcr-new textarea').fill('Keep this finger down'); await Q('[data-do=save]').click(); ok(await until(async () => await Q('.tcr-c').count() === 1), 'a comment at a moment');
await Q('[data-do=section]').click(); await Q('.tcr-new textarea').fill('Loop this change'); await Q('[data-do=save]').click(); await until(async () => await Q('.tcr-c').count() === 2);
await Q('[data-do=draw]').click(); await Q('.tcr-ink').scrollIntoViewIfNeeded(); const box = await Q('.tcr-ink').boundingBox(); await t.mouse.move(box.x + box.width * .3, box.y + box.height * .3); await t.mouse.down(); await t.mouse.move(box.x + box.width * .5, box.y + box.height * .6, { steps: 6 }); await t.mouse.up(); await Q('[data-do=drawend]').click(); await Q('.tcr-new textarea').fill('Drop this thumb'); await Q('[data-do=save]').click(); await until(async () => await Q('.tcr-c').count() === 3);
await Q('[data-do=whole]').click(); await Q('.tcr-new textarea').fill('Lovely tone <b>x</b>'); await Q('[data-do=save]').click(); await until(async () => await Q('.tcr-c').count() === 4); a = await sql(`select a, b, shapes from public.tc_notes order by created_at`); ok(a.length === 4 && a[1].b > a[1].a && a[2].shapes.length === 1 && a[3].a === null, 'a moment, a section, a drawing and the whole video, all saved', a); await t.shot('7-review');
await t.reload(); await until(async () => /1 video|videos to review/.test(await txt(t, '#ttBox'))); await Q('.tt-q', { hasText: 'Sam' }).locator('[data-tt=open]').click(); ok(await until(async () => await Q('.tcr-c').count() === 4), 'after a reload the comments are still there');
await Q('[data-tt=finish]').click(); await t.waitForSelector('#ttMsg'); await Q('[data-tt=send]').click(); ok(/Write a message first/.test(await txt(t, '#ttSay')), 'sending asks for a message'); await Q('#ttMsg').fill('Hi Sam, nice steady hand.'); ok(await until(async () => /Saved/.test(await txt(t, '#ttSaved'))), 'the message saves as it is written');
await Q('[data-tt=rec]').click(); await until(async () => !(await Q('[data-tt=shoot]').isDisabled())); await Q('[data-tt=shoot]').click(); await until(async () => (await Q('[data-tt=shoot]').innerText()) === 'Stop'); await sleep(2500); await Q('[data-tt=shoot]').click(); await t.waitForSelector('[data-tt=use]'); await Q('[data-tt=send]').click(); ok(/Use this video/.test(await txt(t, '#ttSay')), 'and won\'t leave an unused recording behind');
await Q('[data-tt=use]').click(); ok(await until(async () => /Ready, 0:0/.test(await txt(t, '#ttVid')), 40000), 'the reply video uploads and is ready', await txt(t, '#ttVid')); await Q('[data-tt=playreply]').click(); ok(await plays(t, '#ttPlay video'), 'and plays'); await t.shot('8-finish'); await t.fit('reply and send');
ok((await call(app(people.sam), 'tc_mine', {})).body[0].notes === undefined, 'the student sees nothing yet'); await Q('[data-tt=send]').click(); ok(await until(async () => /Sent to Sam/.test(await txt(t, '#ttBox'))), 'sent', await txt(t, '#ttBox')); await Q('[data-tt=queue]').click(); await until(async () => /Sent/.test(await txt(t, '#ttBox'))); ok(/1 video to review/.test(await txt(t, '#ttBox')), 'the list has one left');
await Q('.tt-q', { hasText: 'Eve' }).locator('[data-tt=open]').click(); await t.waitForSelector('[data-tt=report]'); await Q('[data-tt=report]').click(); await Q('#ttWhy').fill('Test'); await Q('[data-f=report] .btn').click(); ok(await until(async () => /Nothing to review/.test(await txt(t, '#ttBox'))), 'a reported video leaves the list'); ok((await api('eve', { action: 'play', check: eid })).body.error === 'not_yours', 'and nobody can play it');

/* ---------- 6. the feedback ---------- */
await run(2, 'Every 10 minutes'); a = mails.filter(m => /is ready/.test(m.subject)); ok(a.length === 1 && /nice steady hand/.test(a[0].text) && /4 comments on your video and a video reply/.test(a[0].text) && /#teacher-check/.test(a[0].text), 'the student\'s email has the message and the link', a);
await s.goto(BASE); await s.waitForSelector('[aria-label="Your account"]'); ok(await until(async () => /Your teacher check is ready/.test(await txt(s, '#t-home'))), 'Home says the feedback is ready'); await s.shot('9-home-card'); await T('.tc-home').first().click(); await s.waitForSelector('[data-tc=open]'); await T('[data-tc=open]').click(); ok(await until(async () => await T('.tcr-c').count() === 4), 'the student sees all four comments'); ok(await plays(s, '#tcRev video'), 'on their own video'); await s.fit('feedback'); await s.shot('10-feedback'); ok((await txt(s, '.tcr-list')).includes('<b>x</b>'), 'and text is only ever text'); ok(!/\bJo\b/.test(await txt(s, '#tcBox')) && /From your teacher/.test(await txt(s, '#tcBox')), 'with no teacher\'s name anywhere'); ok(await T('.tcr-new').count() === 0, 'they can\'t write on it');
await T('[data-dn]').first().click(); ok(await until(async () => (await sql('select count(*)::int n from public.tc_notes where done_at is not null'))[0].n === 1), 'ticking "practiced" is saved'); await T('[data-tc=reply]').click(); ok(await plays(s, '#tcReply video'), 'the teacher\'s video plays');
ok(await T('.tcr-re, [data-re]').count() === 0, 'replying is off until a teacher agrees');
await T('[data-tc=del]').click(); await until(async () => /Yes, delete/.test(await txt(s, '#tcBox'))); await T('[data-tc=del]').click(); ok(await until(async () => /The videos have been deleted/.test(await txt(s, '#tcBox'))) && /Keep this finger down/.test(await txt(s, '#tcBox')), 'deleting: the videos go, the words stay', await txt(s, '#tcBox')); await s.shot('11-deleted'); ok((await api('sam', { action: 'play', check: id })).body.error === 'not_yours', 'no play link from that moment');

/* ---------- 7. the clean-up ---------- */
ok(faults.length === 0, 'no faults raised so far', faults); muxDown = true; await run(1, 'Every hour'); ok(faults.splice(0).length === 1 && (await call(job, 'tc_to_delete', {})).body.checks.length === 1, 'Mux down: we are told, and it stays on the list'); muxDown = false;
await run(1, 'Every hour'); const mine = Object.keys(mux.assets).filter(k => (Object.values(mux.ups).find(z => z.asset === k) || {}).pass.startsWith(id)); ok(mine.length === 0 && mux.gone.length >= 4, 'both videos and the rejected ones are deleted at Mux', { mine, gone: mux.gone }); a = (await call(job, 'tc_to_delete', {})).body; ok(a.checks.length === 0 && a.trash.length === 0, 'and the list is empty', a); await run(1, 'Every hour');
await sql(`update public.tc_checks set delete_after = now() - interval '1 minute' where id = '${eid}'`); await run(1, 'Every hour'); ok(Object.keys(mux.assets).length === 0, 'the reported video goes too: nothing is left at Mux', mux.assets); await run(2, 'Every 10 minutes'); ok(mails.length === 3, 'no emails about videos that are gone', mails.map(m => m.subject)); ok(faults.length === 0, 'no faults', faults);
ok(!errs.length, 'no script errors or error-log entries', errs);
} catch (e) { fails++; console.log('STOPPED: ' + e.stack.split('\n').slice(0, 6).join('\n')); console.log('faults', faults, 'errs', errs); for (const c of browser.contexts()) for (const p of c.pages()) { await p.screenshot({ path: join(SHOTS, 'stopped-' + Math.random().toString(36).slice(2, 6) + '.png') }).catch(() => {}); console.log((await p.evaluate(() => (document.querySelector('#tcBox,#ttBox') || document.body).innerText).catch(() => '')).slice(0, 500)); } }
await browser.close(); web.close(); upServer.close(); console.log(fails ? `\n${fails} FAILED` : '\nALL PASS', ' screenshots: ' + SHOTS); process.exit(fails ? 1 : 0);
