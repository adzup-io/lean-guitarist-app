// S2: a RECORDED visit switched off (1 visit in 5 is recorded, so s2-real.mjs meets this case only by chance).
// The recorder is started by hand, the app is used, and "Usage data" is switched off with events and recording
// pieces still waiting. From the tap itself on, the page may start no request to PostHog. Then On again must
// send again. The account's answer is emptied at the end. (not part of CI)
// Key read from ~/.adzup_lea112_test_link_key.   node s2-off.mjs <preview address> [a local activity.js to try instead]
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const base = process.argv[2], local = process.argv[3], key = readFileSync(process.env.HOME + '/.adzup_lea112_test_link_key', 'utf8').trim();
let fails = 0; const row = (ok, what, d = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + what + (d ? '  ' + d : '')); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1' });
await ctx.route(/app\.netlify\.com|netlify-cdp|netlify-rum/, r => r.abort());
if (local) await ctx.route(/\/js\/activity\.js/, r => r.fulfill({ contentType: 'text/javascript', body: readFileSync(local, 'utf8') }));
await ctx.addInitScript(() => {
  let ph; const w = v => { if (v && typeof v.init === 'function' && !v.__t) { const i = v.init; v.init = function (k, c, n) { return i.call(this, k, Object.assign({}, c, { opt_out_useragent_filter: true }), n); }; v.__t = 1; } return v; };
  Object.defineProperty(window, 'posthog', { configurable: true, get: () => w(ph), set: v => { ph = v; } });
  // every way a page can send, noted with whether the switch had been tapped
  window.__tap = 0; window.__late = [];
  addEventListener('click', e => { if (e.target.closest && e.target.closest('#udSw')) window.__tap++; }, true);
  const note = u => { if (/posthog\.com/.test(String(u)) && window.__tap === 1) window.__late.push(String(u).replace(/\?.*/, '')); };
  const f = window.fetch; window.fetch = function (u) { note(u && u.url || u); return f.apply(this, arguments); };
  const b = navigator.sendBeacon; navigator.sendBeacon = function (u) { note(u); return b.apply(navigator, arguments); };
  const o = XMLHttpRequest.prototype.open, s = XMLHttpRequest.prototype.send; XMLHttpRequest.prototype.open = function (m, u) { this.__u = u; return o.apply(this, arguments); }; XMLHttpRequest.prototype.send = function () { note(this.__u); return s.apply(this, arguments); };
});
await ctx.addInitScript(() => { const s = () => { const st = document.createElement('style'); st.textContent = '[data-netlify-deploy-id],iframe[title="Netlify Drawer"]{display:none!important}'; document.head.appendChild(st); }; if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', s); else s(); });
const p = await ctx.newPage(); const got = [], full = [];
p.on('request', q => { if (!/\.i\.posthog\.com\//.test(q.url()) || q.method() !== 'POST') return; let b = q.postDataBuffer(); if (!b) return; try { b = gunzipSync(b); } catch {} try { const j = JSON.parse(b.toString('utf8')); const es = [].concat(j.batch || j); full.push(...es); got.push(...es.map(e => e.event)); } catch { got.push('unread'); } });
const reset = () => p.evaluate(async () => { const r = await sb.from('player_settings').upsert({ user_id: sbUser.id, usage_data: null }, { onConflict: 'user_id' }); return r.error ? r.error.message : 'ok'; });
try {
  await p.goto('https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=' + encodeURIComponent(key) + '&to=' + encodeURIComponent(base));
  await p.waitForFunction(() => window.LGActivity && typeof sbUser !== 'undefined' && sbUser && (LGActivity._state().ask || LGActivity._state().ready), null, { timeout: 60000 });
  if (await p.$('#udYes')) await p.click('#udYes');
  await p.waitForFunction(() => window.posthog && posthog.__loaded && LGActivity._state().ready, null, { timeout: 30000 });
  await p.evaluate(() => posthog.startSessionRecording()); await sleep(1500);
  for (let i = 0; i < 12 && !got.includes('$snapshot'); i++) { await p.click(i % 2 ? '#nav-home' : '#nav-practice'); await sleep(1200); }
  row(got.includes('$snapshot'), 'The visit is being recorded', [...new Set(got)].join(', '));
  await p.evaluate(() => openAcct()); await p.locator('#udSw').waitFor();
  // things waiting to be sent: a changed screen for the recording, an app event for the queue
  await p.evaluate(() => { document.body.appendChild(document.createElement('i')).textContent = 'x'; LGActivity._track ? LGActivity._track('screen_opened', { screen: 'home' }) : posthog.capture('screen_opened', { screen: 'home' }); });
  await sleep(400);   // a person's tap comes after the event has gone out, and well inside the library's 3-second queue
  const n = got.length;
  await p.evaluate(() => document.querySelector('#udSw').click()); await sleep(9000);
  const late = await p.evaluate(() => window.__late);
  row(!late.length, 'Recorded visit switched off: from the tap on, nothing goes to PostHog', late.length ? late.join(', ') + ' holding ' + got.slice(n).join(', ') : '0 requests in 9 seconds');
  const n2 = got.length; await p.evaluate(() => document.querySelector('#udSw').click()); await sleep(1500);
  await p.evaluate(() => { document.querySelector('#nav-practice').click(); }); await sleep(5000);
  row(got.length > n2 && got.slice(n2).some(e => !e.startsWith('$')), 'Switched on again: events are sent again', [...new Set(got.slice(n2))].join(', '));
  // a weak connection: requests fail, the switch goes off, the connection comes back
  let down = true, failed = 0, hold = null; await ctx.route(/us\.i\.posthog\.com/, async r => { if (hold) { await hold; failed++; return r.abort().catch(() => {}); } if (down) { failed++; return r.abort(); } return r.continue(); });
  await p.evaluate(() => document.querySelector('#nav-home').click()); await sleep(1500);
  await p.evaluate(() => { window.__tap = 0; window.__late = []; document.querySelector('#udSw').click(); }); down = false;
  await sleep(40000); const late2 = await p.evaluate(() => window.__late);
  row(failed > 0 && !late2.length, 'Weak connection, then switched off, then back online: the failed events are not sent again', `${failed} failed before the tap, ${late2.length} requests in 40 seconds after it`);
  // the same, but switched on again at once: one failed event waits, another is still on its way when the switch goes off
  await p.evaluate(() => document.querySelector('#udSw').click()); await sleep(2500);
  const mark = s => p.evaluate(s => LGActivity.track('screen_opened', { screen: s }), s), marks = () => full.filter(e => /^zz-/.test((e.properties || {}).screen || '')).map(e => e.properties.screen);
  await mark('zz-ok'); await sleep(1500); const okBefore = marks().includes('zz-ok');
  failed = 0; down = true; await mark('zz-waiting'); await sleep(1200); let free; hold = new Promise(r => free = r); await mark('zz-on-its-way'); await sleep(500);
  const at = full.length; await p.evaluate(() => { document.querySelector('#udSw').click(); }); await sleep(200); hold && free(); await sleep(300);
  await p.evaluate(() => document.querySelector('#udSw').click()); hold = null; down = false; await sleep(1500); await mark('zz-new'); await sleep(30000);
  const after = full.slice(at).map(e => (e.properties || {}).screen).filter(x => /^zz-/.test(x || ''));
  row(okBefore && failed >= 2 && after.join() === 'zz-new', 'Failed events, then Off and On again at once: the old ones are never sent, new ones are', `${failed} failed, sent after: ${after.join(', ')}`);
  const place = full.filter(e => /\$(initial_)?(timezone|browser_language)/.test(JSON.stringify(e)));
  row(full.length > 5 && !place.length, 'No event carries the time zone or the language', `${full.length} events read, ${place.length} with one`);
} catch (e) { row(false, 'The test ran to its end', e.message.slice(0, 300)); }
finally { console.log('test account left as never asked: ' + await reset().catch(e => e.message)); await browser.close(); }
console.log(fails ? fails + ' FAILED' : 'ALL PASSED'); process.exit(fails ? 1 : 0);
