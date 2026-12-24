// S2, what the other preview tests leave open (not part of CI; asked for by the fresh reader, 19 Dec 2026).
// Two separate browsers sign in the test account and say Yes. It checks, on the preview:
//   1. every event from both, PostHog's own included, carries one person's id (the account number);
//   2. a recorded visit (the recorder is started by hand: 1 visit in 5 is recorded) holds none of the marker
//      words put in text, in a typed box, in attributes and in an own song on the Songbook, in memory only;
//   3. the signed-in player's own key is refused by the player_stats view.
// The account's answer is emptied again at the end. Nothing typed is saved.
// Key read from ~/.adzup_lea112_test_link_key.   node s2-privacy.mjs <preview address>
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const base = process.argv[2], key = readFileSync(process.env.HOME + '/.adzup_lea112_test_link_key', 'utf8').trim();
const MARK = 'Zqmarker'; let fails = 0;
const row = (ok, what, d = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + what + (d ? '  ' + d : '')); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch();
const errs = [];
// recordings are compressed inside the request as well: every compressed string is opened
function open(v) {
  if (typeof v === 'string') { if (v.charCodeAt(0) === 0x1f && v.charCodeAt(1) === 0x8b) { try { return open(JSON.parse(gunzipSync(Buffer.from(v, 'latin1')).toString('utf8'))); } catch (e) { return 'UNREADABLE ' + e.message; } } return v; }
  if (Array.isArray(v)) return v.map(open);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, open(x)]));
  return v;
}
async function device(name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' });
  await ctx.route(/app\.netlify\.com|netlify-cdp|netlify-rum/, r => r.abort());
  // PostHog drops events from automated browsers unless its own end-to-end setting is on (this browser only)
  await ctx.addInitScript(() => { let ph; const w = v => { if (v && typeof v.init === 'function' && !v.__t) { const i = v.init; v.init = function (k, c, n) { return i.call(this, k, Object.assign({}, c, { opt_out_useragent_filter: true }), n); }; v.__t = 1; } return v; }; Object.defineProperty(window, 'posthog', { configurable: true, get: () => w(ph), set: v => { ph = v; } }); });
  await ctx.addInitScript(() => { const s = () => { const st = document.createElement('style'); st.textContent = '[data-netlify-deploy-id],iframe[title="Netlify Drawer"]{display:none!important}'; document.head.appendChild(st); }; if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', s); else s(); });
  const p = await ctx.newPage(); const d = { name, ctx, p, events: [], unread: 0 };
  p.on('pageerror', e => errs.push(name + ': ' + e.message));
  p.on('request', q => {
    if (!/\.i\.posthog\.com\//.test(q.url()) || q.method() !== 'POST') return;
    let b = q.postDataBuffer(); if (!b) return; try { b = gunzipSync(b); } catch {}
    try { const j = JSON.parse(b.toString('utf8')); d.events.push(...[].concat(j.batch || j).map(open)); } catch { d.unread++; }
  });
  await p.goto('https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=' + encodeURIComponent(key) + '&to=' + encodeURIComponent(base));
  await p.waitForFunction(() => window.LGActivity && typeof sbUser !== 'undefined' && sbUser && (LGActivity._state().ask || LGActivity._state().ready), null, { timeout: 60000 });
  if (await p.$('#udYes')) await p.click('#udYes');
  await p.waitForFunction(() => window.posthog && posthog.__loaded, null, { timeout: 30000 });
  d.uid = await p.evaluate(() => sbUser.id);
  return d;
}
const tabs = async d => { for (const t of ['practice', 'home', 'lessons', 'home']) { await d.p.click('#nav-' + t, { timeout: 8000 }); await sleep(700); } };

const A = await device('device A');
try {
  await A.p.evaluate(() => posthog.startSessionRecording()); await sleep(2500);
  await A.p.evaluate(M => {
    mySongs = [{ id: 's1', title: M + 'Song', author: 'My song', key: 'G', body: M + 'Words [G]' }]; renderSongbook();   // in memory only
    const b = document.createElement('div'); b.id = 'probe'; b.className = 'probe-seen'; b.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;opacity:.5';
    b.innerHTML = `<button data-k="${M}" aria-label="${M}" title="${M}" onclick="void '${M}'">${M}</button><a href="https://example.com/?q=${M}">x</a><img alt="${M}"><input value="${M}"><p>${M}</p>`;
    document.body.appendChild(b);
  }, MARK);
  await sleep(500);
  await A.p.evaluate(M => { const q = document.querySelector('#probe button'); q.setAttribute('data-k', M + '2'); q.setAttribute('aria-label', M + '3'); }, MARK);
  // the player's own song is opened, and the marked button and link are tapped
  const drawn = await A.p.evaluate(M => { openMy(0); const seen = document.getElementById('sbSheet').innerHTML.includes(M);
    const l = document.querySelector('#probe a'); l.addEventListener('click', e => e.preventDefault()); document.querySelector('#probe button').click(); l.click(); return seen; }, MARK);
  row(drawn, 'The own song with the marker word is on the page');
  await sleep(1500); await A.p.evaluate(() => sbBack());
  await tabs(A); await sleep(3500);
  const B = await device('device B'); await tabs(B);
  for (const d of [A, B]) await d.p.evaluate(() => posthog.flush && posthog.flush()).catch(() => {});
  await sleep(6000);

  row(A.uid === B.uid, 'Two browsers, one account', A.uid.slice(0, 8) + '…');
  for (const d of [A, B]) {
    const ids = {}; d.events.forEach(e => { const id = (e.properties || {}).distinct_id || e.distinct_id; (ids[id] = ids[id] || []).push(e.event); });
    const strangers = Object.keys(ids).filter(i => i !== d.uid);
    row(d.events.length && d.events.every(e => (e.properties || {}).$geoip_disable === true), `${d.name}: every event tells PostHog not to work out a location`, `${d.events.length} events`);
    // before identify PostHog gives a visit a random id; $identify joins that id to the account number
    const joined = d.events.filter(e => e.event === '$identify').map(e => e.properties.$anon_distinct_id);
    row(ids[d.uid] && strangers.every(i => joined.includes(i)) && !d.unread, `${d.name}: every event, PostHog's own included, belongs to the account number`, `${(ids[d.uid] || []).length} under it: ${[...new Set(ids[d.uid])].join(', ')}; ${strangers.length ? strangers.map(i => i.slice(0, 8) + '… (joined to it by $identify): ' + [...new Set(ids[i])].join(', ')).join('; ') : 'no other id'}`);
  }
  const snaps = A.events.filter(e => e.event === '$snapshot'), raw = JSON.stringify(snaps);
  row(snaps.length > 0 && raw.includes('probe-seen') && !raw.includes('UNREADABLE'), 'A visit was recorded and could be read: the test\'s own element is in it', `${snaps.length} recording events, ${raw.length} characters`);
  const at = raw.indexOf(MARK);
  row(at < 0, 'Recording: no marker word anywhere (text, typed box, attributes, own song)', at < 0 ? '' : raw.slice(Math.max(0, at - 120), at + 40));
  const rest = JSON.stringify(A.events.filter(e => e.event !== '$snapshot'));
  row(!rest.includes(MARK), 'Other events: no marker word');
  const taps = [...A.events, ...B.events].filter(e => e.event === '$autocapture');
  row(taps.length > 4 && !/"\$el_text"|"\$?text":/.test(JSON.stringify(taps)), 'Button taps are sent, without the words on the button', `${taps.length} taps`);
  const jar = (await A.ctx.cookies()).filter(c => /^ph_/.test(c.name));
  row(jar.length > 0 && jar.every(c => c.name === 'ph_lg_app' && !c.domain.startsWith('.')), "PostHog's cookie has the app's own name and stays on the app's address", jar.map(c => c.name + ' ' + c.domain).join(', '));
  const email = await A.p.evaluate(() => sbUser.email), all = JSON.stringify([A.events, B.events]);
  row(!all.includes(email) && !/eyJ[A-Za-z0-9_-]{20,}\./.test(all), 'No email and no sign-in token in anything sent, recordings included');
  const st = await A.p.evaluate(async () => { const r = await sb.from('player_stats').select('*').limit(1); return { status: r.status, code: r.error && r.error.code, msg: r.error && r.error.message, rows: r.data && r.data.length }; });
  row(st.status === 403 && st.code === '42501' && !st.rows, 'player_stats: the signed-in player\'s own key is refused', JSON.stringify(st));
  row(!errs.length, 'No script errors', errs.join(' | '));
} catch (e) { row(false, 'The test ran to its end', String(e.message).replace(/\s+/g, ' ').slice(0, 900)); }
const back = await A.p.evaluate(async () => { const r = await sb.from('player_settings').update({ usage_data: null }).eq('user_id', sbUser.id); return r.error ? r.error.message : 'ok'; }).catch(e => e.message);
console.log('test account left as never asked: ' + back);
await browser.close(); console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
