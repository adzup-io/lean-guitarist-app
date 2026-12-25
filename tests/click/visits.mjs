// How many requests one visit asks of the app's host, and that a phone always runs the version that is live.
// Each request uses Netlify credits (25 Dec 2026), so a change that brings the repeats back fails here.
//
//   node visits.mjs                 this repo, stamped as Netlify does (tools/stamp-build.js), served on this machine
//   OLD=<folder> node visits.mjs    also: a phone that installed the app from <folder> (such as main's files) moves to this repo
//   PW_CHANNEL=chrome               uses the computer's own Chrome
//
// The server sends the live host's caching headers (max-age=0, must-revalidate, an etag). Every other address is blocked
// in the browser, except the one the sign-in library comes from. "Host down" means the app's own host only. Playwright's route() is not used, because it switches the browser's cache off.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { readFile, mkdtemp, rm, cp, appendFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIRST_MAX = 85, REPEAT_MAX = 5; // measured 25 Dec 2026: 78 and 3 (151 and 73 before the stamp)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const work = await mkdtemp(join(tmpdir(), 'lg-visits-'));
let failed = 0;
const row = (ok, what, seen) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}: ${seen}`); };

const copy = async (name, { stamp = true, extra = '' } = {}) => {
  const to = join(work, name);
  for (const p of ['index.html', 'sw.js', 'manifest.webmanifest', 'css', 'js', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) await cp(join(REPO, p), join(to, p), { recursive: true });
  if (extra) await appendFile(join(to, 'js/ops.js'), extra);
  if (stamp) execFileSync('node', [join(REPO, 'tools/stamp-build.js'), to]);
  return to;
};

// one phone (a browser profile that keeps its cache and service worker) and one address whose files can be swapped
async function phone(name, root) {
  let n = { requests: 0, bytes: 0, sw: false };
  const site = { root, up: true };
  const server = createServer(async (req, res) => {
    if (!site.up) return req.socket.destroy();
    n.requests++;
    let p = new URL(req.url, 'http://x').pathname; if (p === '/sw.js') n.sw = true; if (p.endsWith('/')) p += 'index.html';
    let body; try { body = await readFile(join(site.root, p)); } catch { res.writeHead(404); return res.end(); }
    const etag = '"' + createHash('md5').update(body).digest('hex') + '"', h = { 'cache-control': 'public,max-age=0,must-revalidate', etag };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); return res.end(); }
    const png = extname(p) === '.png', out = png ? body : gzipSync(body); n.bytes += out.length;
    res.writeHead(200, { ...h, 'content-type': TYPES[extname(p)] || 'application/octet-stream', ...(png ? {} : { 'content-encoding': 'gzip' }) }); res.end(out);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  const visit = async () => {
    n = { requests: 0, bytes: 0, sw: false };
    const ctx = await chromium.launchPersistentContext(join(work, 'profile-' + name), {
      ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}), viewport: { width: 375, height: 812 },
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE cdn.jsdelivr.net'] });
    const page = await ctx.newPage(), errs = [];
    page.on('pageerror', e => errs.push(String(e.message).split('\n')[0]));
    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate(() => navigator.serviceWorker.ready);
    // done when Chrome has checked sw.js (it does so a moment after the page), no install is under way and nothing was asked for 1.5 seconds
    for (let last = -1, until = Date.now() + 30000; Date.now() < until;) {
      last = n.requests; await new Promise(r => setTimeout(r, 1500));
      const busy = await page.evaluate(async () => { const g = await navigator.serviceWorker.ready; return !!(g.installing || g.waiting) || g.active.state !== 'activated'; });
      if (last === n.requests && !busy && (n.sw || !site.up)) break;
    }
    const seen = await page.evaluate(async () => {
      const held = {};
      for (const k of (await caches.keys())) for (const r of await (await caches.open(k)).keys()) {
        const u = new URL(r.url); if (u.origin === location.origin) held[u.pathname] = await (await (await caches.open(k)).match(r)).text(); }
      return { caches: await caches.keys(), held, screens: document.querySelectorAll('section.tab').length, mark: window.__mark || 0, started: typeof switchTab === 'function' };
    });
    await ctx.close();
    return { ...n, ...seen, errs, works: seen.started && seen.screens > 10 && !errs.length };
  };
  return { site, visit, close: () => new Promise(r => { server.closeAllConnections(); server.close(r); }) };
}
const says = v => `${v.requests} requests, ${Math.round(v.bytes / 1024)} KB, ${v.works ? 'app starts' : 'APP DOES NOT START ' + v.errs.join(' | ')}`;
// every file the phone holds is, byte for byte, the file of this version, and nothing older is left
const holds = async (v, root) => {
  const bad = []; let count = 0;
  for (const [p, text] of Object.entries(v.held)) { if (extname(p) === '.png') continue; count++; if (text !== await readFile(join(root, p === '/' ? 'index.html' : p), 'utf8')) bad.push(p); }
  return { ok: v.caches.length === 1 && count > 60 && !bad.length, seen: `${v.caches.join(' + ')}, ${count} files checked${bad.length ? ', different: ' + bad.join(' ') : ', all this version'}` };
};

const v1 = await copy('v1'), v2 = await copy('v2', { extra: '\nwindow.__mark=2;\n' }), broken = await copy('broken', { extra: '\nwindow.__mark=3;\n' });
await appendFile(join(broken, 'js/ops.js'), '\n// changed after the stamp, in a file no phone holds a right copy of\n');
const plain1 = await copy('plain1', { stamp: false }), plain2 = await copy('plain2', { stamp: false, extra: '\nwindow.__mark=2;\n' });

async function stamped() {
  const p = await phone('stamped', v1); let v, h;
  v = await p.visit(); row(v.works && v.requests <= FIRST_MAX, `First visit, ${FIRST_MAX} requests at most`, says(v));
  h = await holds(v, v1); row(h.ok, 'First visit: the phone holds the whole app', h.seen);
  v = await p.visit(); row(v.works && v.requests <= REPEAT_MAX, `Next visit, ${REPEAT_MAX} requests at most`, says(v));
  p.site.root = v2;
  v = await p.visit(); row(v.works && v.mark === 2 && v.requests <= FIRST_MAX, 'An update runs on the very next visit', `${says(v)}, code of version ${v.mark}`);
  h = await holds(v, v2); row(h.ok, 'After the update: only the new version is held', h.seen);
  v = await p.visit(); row(v.works && v.mark === 2 && v.requests <= REPEAT_MAX, `The visit after an update, ${REPEAT_MAX} requests at most`, says(v));
  p.site.up = false;
  v = await p.visit(); row(v.works && v.mark === 2, 'Host down: the app still opens', says(v));
  p.site.up = true; p.site.root = broken;
  v = await p.visit(); row(v.works && v.mark === 3, 'A deploy whose files do not match its stamp: the live files still run', says(v));
  h = await holds(v, v2); row(h.ok, 'and none of them is kept', h.seen);
  await p.close();
}
async function unstamped() {
  const p = await phone('plain', plain1); let v;
  v = await p.visit(); row(v.works, 'Not stamped (a local copy): first visit', says(v));
  p.site.root = plain2;
  v = await p.visit(); row(v.works && v.mark === 2, 'Not stamped: a change runs on the next visit', `${says(v)}, code of version ${v.mark}`);
  p.site.up = false;
  v = await p.visit(); row(v.works && v.mark === 2, 'Not stamped: host down', says(v));
  await p.close();
}
async function upgrade() {
  if (!process.env.OLD) return;
  const p = await phone('old', resolve(process.env.OLD)); let v, h;
  v = await p.visit(); row(v.works, 'The version before: first visit', says(v));
  v = await p.visit(); row(v.works, 'The version before: next visit', says(v));
  p.site.root = v2;
  v = await p.visit(); row(v.works && v.mark === 2, 'Moving to this version: it runs on the very next visit', `${says(v)}, code of version ${v.mark}`);
  h = await holds(v, v2); row(h.ok, 'and only this version is held', h.seen);
  v = await p.visit(); row(v.works && v.requests <= REPEAT_MAX, 'The visit after that', says(v));
  await p.close();
}
try { await Promise.all([stamped(), unstamped(), upgrade()]); }
catch (e) { row(false, 'The test itself', String(e.stack || e)); }
await rm(work, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : '\nAll pass');
process.exit(failed ? 1 : 0);
