// F16 real sign-in check on a preview or the live app (not part of CI). Signs in as the test buyer
// through the app test link, on the real Supabase, and checks what a signed-in buyer gets:
//   while EN_CFG.live is false: no "Encouragement emails" button on the account screen (opened twice),
//     the account screen's own buttons still work, and the browser sends no request that reads or
//     writes encouragement_emails or writes time_zone;
//   once EN_CFG.live is true: the button shows, the switch loads, saves off and on and is put back
//     as it was, and the time zone is saved.
// Key read from ~/.adzup_lea112_test_link_key.   node f16-real.mjs <address> [screenshot folder]
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const base = (process.argv[2] || '').replace(/\/+$/, '');
const shots = process.argv[3] || '';
if (!/^https:\/\//.test(base)) { console.log('Give the full https:// address'); process.exit(2); }
const key = readFileSync(process.env.HOME + '/.adzup_lea112_test_link_key', 'utf8').trim();
const out = []; let fails = 0;
const row = (ok, what, d = '') => { out.push((ok ? 'PASS ' : 'FAIL ') + what + (d ? '  ' + d : '')); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const stop = setTimeout(async () => { console.log('FAIL the run took over 4 minutes and was stopped'); try { await browser.close(); } catch (_) {} process.exit(1); }, 240000);
process.on('unhandledRejection', async e => { console.log('FAIL the test itself stopped: ' + String((e && e.message) || e).split('\n')[0]); out.forEach(l => console.log(l)); try { await browser.close(); } catch (_) {} process.exit(1); });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(String(e.message).split('\n')[0]));
// every request to the settings table, with what it asked for or sent (never the token)
const reqs = [];
p.on('request', r => { const u = r.url(); if (/\/rest\/v1\/player_settings/.test(u)) { let b = ''; try { b = r.postData() || ''; } catch (_) {} reqs.push({ m: r.method(), select: new URL(u).searchParams.get('select') || '', body: b }); } });
await p.goto('https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=' + encodeURIComponent(key) + '&to=' + encodeURIComponent(base));
await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && typeof accessOk !== 'undefined' && accessOk, null, { timeout: 90000 });
const me = await p.evaluate(() => ({ email: sbUser.email, host: location.host, live: typeof EN_CFG !== 'undefined' ? EN_CFG.live : null, has: typeof enOpen === 'function' }));
row(me.host === new URL(base).host && me.has, 'Signed in on ' + me.host + ' through the test link as the test buyer; js/encourage.js is loaded', '…+' + me.email.replace(/^[^+]*\+/, '') + ', EN_CFG.live ' + me.live);
const labels = () => p.evaluate(() => [...document.querySelectorAll('#siBody button')].filter(b => b.getBoundingClientRect().height > 0).map(b => b.textContent.trim() || b.getAttribute('role')));
const acct = async () => { await p.evaluate(() => openAcct()); await p.waitForFunction(() => document.getElementById('loginGate').dataset.screen === 'account'); await sleep(300); };
const f16 = () => reqs.filter(r => /encouragement_emails/.test(r.select + r.body) || /time_zone/.test(r.body));
await sleep(35000); // longer than the 30 seconds in which the time zone save is tried
if (me.live === false) {
  await acct(); let l = await labels();
  row(!l.includes('Encouragement emails') && l.includes('Sign out') && l.includes('Practice reminder by email'), 'Account screen: no "Encouragement emails" button', JSON.stringify(l));
  if (shots) await p.screenshot({ path: shots + '/f16-account-hidden.png' });
  await p.locator('#siBody button', { hasText: 'Back to the app' }).click(); await sleep(400);
  const shut = await p.evaluate(() => { const g = document.getElementById('loginGate'); return { gate: g.getBoundingClientRect().height > 0 && getComputedStyle(g).display !== 'none', tools: document.querySelectorAll('button:not(#loginGate button)').length }; });
  row(!shut.gate && shut.tools > 0, '"Back to the app" closes the account screen and the app is in use behind it', JSON.stringify(shut));
  await acct(); l = await labels();
  row(!l.includes('Encouragement emails'), 'Account screen opened again: still no button');
  await p.locator('#siBody button', { hasText: 'Practice reminder by email' }).click();
  await p.waitForFunction(() => document.getElementById('loginGate').dataset.screen !== 'account', null, { timeout: 15000 });
  row(true, '"Practice reminder by email" still opens its own screen');
  await p.evaluate(() => closeSignin()); await sleep(500);
  await acct();
  if ((await labels()).includes('Manage my membership')) {
    await p.locator('#siBody button', { hasText: 'Manage my membership' }).click(); await sleep(800);
    const man = await p.evaluate(() => ({ signOut: [...document.querySelectorAll('#siBody button')].some(b => b.textContent.trim() === 'Sign out'), text: document.getElementById('siBody').innerText.replace(/\s+/g, ' ').slice(0, 90) }));
    row(!man.signOut && /membership/i.test(man.text), '"Manage my membership" still opens its own steps', JSON.stringify(man));
    await p.evaluate(() => closeSignin()); await sleep(400);
  } else row(true, '"Manage my membership" is not offered to this account', 'not a club member');
  row(f16().length === 0, 'No request read or wrote encouragement_emails, and none wrote time_zone', reqs.length + ' other request(s) to the settings table (F14\'s own): ' + JSON.stringify([...new Set(reqs.map(r => r.m + ' ' + r.select))]));
} else {
  const zone = f16().filter(r => /time_zone/.test(r.body));
  const tz = await p.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const saved = await p.evaluate(async () => (await sb.from('player_settings').select('encouragement_emails,time_zone,weekly_goal_min').eq('user_id', sbUser.id).maybeSingle()).data);
  row(saved && saved.time_zone === tz, 'The time zone is saved in the test buyer\'s own row', JSON.stringify(saved) + ', ' + zone.length + ' save request(s) on this visit');
  const was = !(saved && saved.encouragement_emails === false);
  await acct(); const l = await labels();
  row(l.includes('Encouragement emails') && l.indexOf('Encouragement emails') === l.indexOf('Sign out') - 1, 'Account screen: the button shows, just above Sign out', JSON.stringify(l));
  const sw = () => p.evaluate(() => document.getElementById('enSw') && document.getElementById('enSw').getAttribute('aria-checked'));
  const save = async want => { await acct(); await p.click('#enOpenBtn'); await p.waitForSelector('#enSw'); if ((await sw()) !== String(want)) await p.click('#enSw'); await p.click('#enSaveBtn'); await p.waitForFunction(() => /^Saved\./.test(document.getElementById('toast').textContent), null, { timeout: 15000 }); await sleep(400);
    return p.evaluate(async () => (await sb.from('player_settings').select('encouragement_emails,weekly_goal_min').eq('user_id', sbUser.id).maybeSingle()).data); };
  await p.click('#enOpenBtn'); await p.waitForSelector('#enSw');
  row((await sw()) === String(was), 'The switch opens showing what is saved (' + (was ? 'on' : 'off') + ')');
  if (shots) await p.screenshot({ path: shots + '/f16-switch.png' });
  await p.evaluate(() => enBack());
  let r = await save(false); row(r && r.encouragement_emails === false && r.weekly_goal_min === (saved ? saved.weekly_goal_min : 70), 'Saved off: the real row says off, and the weekly goal is untouched', JSON.stringify(r));
  r = await save(true); row(r && r.encouragement_emails === true, 'Saved on: the real row says on', JSON.stringify(r));
  if (!was) { r = await save(false); row(r && r.encouragement_emails === false, 'Put back as it was (off)'); }
}
if (me.live === false) { // last: Sign out, which signs out this test browser only
  await acct();
  await p.locator('#siBody button', { hasText: 'Sign out' }).click();
  await p.waitForFunction(() => typeof sbUser === 'undefined' || !sbUser, null, { timeout: 20000 });
  await sleep(1500);
  const gate = await p.evaluate(() => { const g = document.getElementById('loginGate'); return { shown: g.getBoundingClientRect().height > 0 && getComputedStyle(g).display !== 'none', screen: g.dataset.screen || '', email: !!g.querySelector('input[type=email]'), close: [...g.querySelectorAll('button')].some(b => /Back to the app/.test(b.textContent)) }; });
  row(gate.shown && gate.email && !gate.close, '"Sign out" signs out and the sign-in card shows, with no way past it', JSON.stringify(gate));
  row(f16().length === 0, 'Still no request about encouragement_emails or time_zone after all of that');
}
row(errs.length === 0, 'Script errors', errs.length ? errs.join(' | ') : 'none');
clearTimeout(stop); await browser.close();
out.forEach(l => console.log(l)); console.log(fails ? fails + ' FAILED' : 'all pass (' + out.length + ' rows) on ' + base);
process.exit(fails ? 1 : 0);
