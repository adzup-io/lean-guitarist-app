// OB real sign-in check on a preview (not part of CI). Signs in brand-new test accounts through a
// temporary n8n job (key in the file named by OB_KEY_FILE), then walks the three engagement fixes:
// Day 1 first, reminders on at sign-up, the Core Chord Formula lesson 1 card, the timer's tick card.
// Also signs in the old club test account (app test link) to check nothing changes for an existing account.
// Usage: node ob-real.mjs <preview> <shots folder> <run tag>
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const base = process.argv[2];
const shots = process.argv[3] || '.';
const tag = (process.argv[4] || 'a').replace(/[^a-z0-9]/g, '').slice(0, 8);
const obKey = readFileSync(process.env.OB_KEY_FILE, 'utf8').trim();
const tlKey = readFileSync(process.env.HOME + '/.adzup_lea112_test_link_key', 'utf8').trim();
const out = []; const row = (ok, what, d = '') => { out.push((ok ? 'PASS ' : 'FAIL ') + what + (d ? '  ' + d : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch();

async function signIn(url) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e.message)));
  await p.goto(url);
  await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && accessOk, null, { timeout: 90000 });
  return { ctx, p, errs };
}
const obUrl = (n, ccf = true) => 'https://n8n.srv895579.hstgr.cloud/webhook/lea112-ob-test?k=' + encodeURIComponent(obKey) + '&n=' + n + '&to=' + encodeURIComponent(base) + (ccf ? '' : '&ccf=no');
const homeText = p => p.evaluate(() => document.getElementById('t-home').innerText);
const reminderRow = p => p.evaluate(async () => { const { data, error } = await sb.from('reminders').select('enabled,remind_at,days,time_zone,skip_if_practised,saved').eq('user_id', sbUser.id).maybeSingle(); return error ? { error: error.message } : data; });

// 1. A brand-new Core Chord Formula buyer
{
  const { ctx, p, errs } = await signIn(obUrl(tag + 'n1'));
  await p.waitForSelector('.ob-start', { timeout: 20000 }).catch(() => null);
  let t = await homeText(p);
  const buttons = await p.$$eval('#t-home button, #t-home a', b => b.map(x => x.innerText.trim()).filter(Boolean));
  row(/Practice day 1: First chord \+ first song/.test(t) && buttons.length === 1 && buttons[0] === "Start today's practice", 'New account opens on Home into Day 1 with one button', JSON.stringify(buttons));
  row(!/campfire-ready score|Today's lesson|Start lesson 1 now/.test(t), 'Nothing else on Home while Day 1 waits');
  await p.screenshot({ path: shots + '/ob-1-day1.png' });
  await sleep(2500);
  const r = await reminderRow(p);
  row(r && r.enabled === true && r.saved === true && String(r.remind_at).startsWith('19:30') && JSON.stringify(r.days) === '[1,2,3,4,5,7]' && r.skip_if_practised === true, 'Reminder switched on at sign-up with the defaults', JSON.stringify(r));
  await p.tap('.ob-start');
  await sleep(800);
  t = await homeText(p);
  const running = await p.evaluate(() => timerOn && timerTotal === 600);
  row(running && /Pause/.test(t) && /Tick practice day 1 done/.test(t), 'Start Day 1 starts the 10-minute timer and shows Tick day 1 done', 'timer on ' + running);
  row(/Your practice reminder is on/.test(t) && /7:30 pm/.test(t), 'Home tells the player the reminder is on, with Change or turn off');
  row(/Start lesson 1 now/.test(t), 'Core Chord Formula buyer sees Start lesson 1 now on Home');
  const href = await p.$eval('.ob-l1', a => a.href + ' ' + a.target).catch(() => '');
  row(/m\.leanguitarist\.com\/courses\/products\/801176bd.*\/lessons\/f3615b5f-5890-4ee9-8d32-49da215c6ca9 _blank/.test(href), 'The card opens Module 1, lesson 1 in a new tab', href.slice(0, 60) + '…');
  await p.screenshot({ path: shots + '/ob-2-started.png', fullPage: true });
  // tap the course card: a new tab opens on the members' portal at Module 1, lesson 1 (or its sign-in on the way there)
  {
    const [tab] = await Promise.all([ctx.waitForEvent('page', { timeout: 15000 }).catch(() => null), p.tap('.ob-l1')]);
    let where = '';
    if (tab) { await tab.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => null); await sleep(4000); where = tab.url(); await tab.screenshot({ path: shots + '/ob-11-portal.png' }).catch(() => null); await tab.close(); }
    const lessonPath = '/courses/products/801176bd-ac86-438e-969c-1a84a584a2fd/modules/32b95a88-27ed-4832-86be-7a3d7e9d6525/lessons/f3615b5f-5890-4ee9-8d32-49da215c6ca9';
    let dest = ''; try { const u = new URL(where); dest = u.pathname === '/login' ? (u.searchParams.get('redirect') || '') : u.pathname; } catch (_) {}
    row(/^https:\/\/m\.leanguitarist\.com\//.test(where) && dest === lessonPath, 'Tapping the course card opens the portal on Module 1, lesson 1 (directly, or its sign-in returning there)', where.slice(0, 160));
    await sleep(600);
    row(!/Start lesson 1 now/.test(await homeText(p)), 'Once tapped, the course card leaves Home');
  }
  // the timer reaches 0:00 without the day ticked
  await p.evaluate(() => { timerStartAt -= 601000; });
  await p.waitForFunction(() => document.getElementById('loginGate').dataset.screen === 'obtick' && document.getElementById('loginGate').style.display === 'flex', null, { timeout: 5000 }).catch(() => null);
  const g = await p.evaluate(() => ({ s: document.getElementById('loginGate').dataset.screen, txt: document.getElementById('siBody').innerText }));
  row(g.s === 'obtick' && /Tick practice day 1 done\?/.test(g.txt), 'When the 10 minutes end, a card asks to tick Day 1', g.txt.replace(/\s+/g, ' ').slice(0, 80));
  await p.screenshot({ path: shots + '/ob-3-tick.png' });
  await p.tap('#siBody .btn:not(.ghost)');
  await sleep(1000);
  const ticked = await p.evaluate(() => !!practiceDone[1]);
  t = await homeText(p);
  row(ticked && /Practice day 2: Second song/.test(t), 'Tick from the card ticks Day 1 and Home moves to Day 2');
  // gap 4: right after the first plan day, the reminder (already on) is confirmed with its time
  await p.waitForFunction(() => document.getElementById('loginGate').dataset.screen === 'obrmask' && document.getElementById('loginGate').style.display === 'flex', null, { timeout: 6000 }).catch(() => null);
  const ask = await p.evaluate(() => ({ s: document.getElementById('loginGate').dataset.screen, txt: document.getElementById('siBody').innerText }));
  row(ask.s === 'obrmask' && /Your reminder is set for 7:30 pm/.test(ask.txt) && /Change it/.test(ask.txt), 'After the first plan day: the reminder is confirmed with its time and Change it', ask.txt.replace(/\s+/g, ' ').slice(0, 90));
  await p.screenshot({ path: shots + '/ob-7-confirm.png' });
  await p.tap('#siBody .btn:not(.ghost)'); await sleep(500);
  row(!/Your practice reminder is on/.test(await homeText(p)), 'Keep it closes the card, and Home does not repeat the notice');
  // the Change or turn off path: the reminders screen opens with it on
  await p.evaluate(() => { localStorage.removeItem('lg_ob_rm_seen:' + sbUser.id); renderHome(); });
  await p.tap('.ob-rm .btn:not(.ob-rmok)'); await sleep(2500);
  const rs = await p.evaluate(() => ({ s: document.getElementById('loginGate').dataset.screen, on: (document.querySelector('#siBody .rmsw') || {}).getAttribute && document.querySelector('#siBody .rmsw').getAttribute('aria-checked') }));
  row(rs.s === 'reminders' && rs.on === 'true', 'Change or turn off opens the reminders screen with the switch on', JSON.stringify(rs));
  // turn it off and save: stays off after a reload (no switch back on)
  await p.tap('#siBody .rmsw'); await p.tap('#rmSaveBtn'); await sleep(2000);
  await p.reload(); await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && accessOk, null, { timeout: 60000 }); await sleep(4000);
  const r2 = await reminderRow(p);
  row(r2 && r2.enabled === false && r2.saved === true, 'Turned off by the player stays off after a reload', JSON.stringify(r2));
  t = await homeText(p);
  row(!/Start today's practice/.test(t) && /Practice day 2/.test(t), 'After a reload Home is the normal Home on Day 2');
  // a player's own settings (here: off, 6:15 am, Tuesday and Thursday, London) for the fresh-device check below
  await p.evaluate(async () => { await sb.from('reminders').update({ enabled: false, remind_at: '06:15', days: [2, 4], time_zone: 'Europe/London', skip_if_practised: false, saved: true }).eq('user_id', sbUser.id); });
  // Lessons tab row
  await p.evaluate(() => switchTab('lessons')); await sleep(2000);
  const lt = await p.evaluate(() => document.getElementById('t-lessons').innerText);
  row(/Start lesson 1 now/.test(lt), 'Lessons tab shows the Core Chord Formula lesson 1 card');
  await p.screenshot({ path: shots + '/ob-4-lessons.png' });
  row(errs.length === 0, 'No script errors (new account)', errs.join(' | ').slice(0, 200));
  await ctx.close();
}

// 2. A brand-new buyer without Core Chord Formula on their row: no course card
{
  const { ctx, p, errs } = await signIn(obUrl(tag + 'n2', false));
  await p.waitForSelector('.ob-start', { timeout: 20000 }).catch(() => null);
  await p.tap('.ob-start'); await sleep(2500);
  let t = await homeText(p);
  const gateShows = s => p.evaluate(s => document.getElementById('loginGate').dataset.screen === s && document.getElementById('loginGate').style.display === 'flex', s);
  row(!/Start lesson 1 now/.test(t), 'Buyer whose row does not name Core Chord Formula sees no course card');
  // gap 4 with no reminder yet: make the row unsaved (as for an account the auto switch-on missed), stop the timer, tick Day 1
  // and Day 1 is ticked while its timer is still running
  await p.evaluate(async () => { await sb.from('reminders').update({ saved: false, enabled: false }).eq('user_id', sbUser.id); });
  await sleep(500);
  row(await p.evaluate(() => timerOn), 'The Day 1 timer is running when Day 1 is ticked');
  // another screen (the reminders screen) is open when Day 1 is ticked: the ask waits for it to close
  await p.evaluate(() => openReminders()); await sleep(1500);
  await p.evaluate(() => hmTickToday(1)); await sleep(2000);
  row(await gateShows('reminders'), 'With another screen open, the ask does not cover it');
  // the player reloads before the ask was shown: it comes back on the next visit
  await p.reload(); await p.waitForFunction(() => typeof sbUser !== 'undefined' && sbUser && accessOk, null, { timeout: 60000 });
  await p.waitForFunction(() => document.getElementById('loginGate').dataset.screen === 'obrmask' && document.getElementById('loginGate').style.display === 'flex', null, { timeout: 25000 }).catch(() => null);
  const ask = await p.evaluate(() => document.getElementById('siBody').innerText);
  row(/Want a reminder to practise\?/.test(ask) && await gateShows('obrmask'), 'After a reload, the pending ask is shown', ask.replace(/\s+/g, ' ').slice(0, 40));
  row(/Want a reminder to practise\?/.test(ask) && /Switch on my reminder/.test(ask) && /Not now/.test(ask), 'No reminder yet: after the first plan day it asks to switch one on', ask.replace(/\s+/g, ' ').slice(0, 90));
  await p.screenshot({ path: shots + '/ob-8-ask.png' });
  await p.tap('#obAskOn'); await sleep(2500);
  const r = await reminderRow(p);
  row(r && r.enabled === true && r.saved === true && String(r.remind_at).startsWith('19:30'), 'Switch on my reminder saves it on with the defaults', JSON.stringify(r));
  // the Day 1 timer reaches 0:00 after Day 1 was ticked: no card asking to tick Day 2
  await p.evaluate(() => { timerStartAt -= 601000; }); await sleep(2500);
  row(!(await gateShows('obtick')) && !(await p.evaluate(() => !!practiceDone[2])), 'Timer ends after its day was ticked: no card, Day 2 not offered');
  // a 5-minute run started for Day 2: the card names Day 2 and 5 minutes
  await p.evaluate(() => { setTimer(5); startTimer(); timerStartAt -= 301000; });
  await p.waitForFunction(() => document.getElementById('loginGate').dataset.screen === 'obtick', null, { timeout: 5000 }).catch(() => null);
  const g5 = await p.evaluate(() => document.getElementById('siBody').innerText);
  row(/5 minutes done/i.test(g5) && /Tick practice day 2 done\?/.test(g5), 'A 5-minute run for Day 2: the card says 5 minutes and Day 2', g5.replace(/\s+/g, ' ').slice(0, 60));
  await p.evaluate(() => closeSignin()); await sleep(300);
  // the same run ends while another screen is open: the card waits and shows once it closes
  await p.evaluate(() => { openReminders(); setTimer(5); startTimer(); timerStartAt -= 301000; }); await sleep(2500);
  row(await gateShows('reminders'), 'Timer ends with another screen open: that screen stays');
  await p.evaluate(() => closeSignin());
  await p.waitForFunction(() => document.getElementById('loginGate').dataset.screen === 'obtick' && document.getElementById('loginGate').style.display === 'flex', null, { timeout: 6000 }).catch(() => null);
  row(await gateShows('obtick'), 'When it closes, the Tick Day 2 card shows');
  await p.evaluate(() => closeSignin()); await sleep(300);
  // a second tick never asks again
  await p.evaluate(() => hmTickToday(2)); await sleep(1500);
  row(await p.evaluate(() => document.getElementById('loginGate').style.display !== 'flex'), 'The second plan day does not ask again');
  // gap 5: 4 plan days ticked and an account 7 days old shows the teacher check card
  await p.evaluate(() => { hmTickToday(3); hmTickToday(4); LGOnboard._setMade(Date.now() - 7 * 86400000 + 60000); renderHome(); }); await sleep(800);
  row(!/A week in/.test(await homeText(p)), '4 plan days, account 1 minute short of 7 days: no teacher check card yet');
  await p.evaluate(() => { LGOnboard._setMade(Date.now() - 7 * 86400000); renderHome(); }); await sleep(500);
  t = await homeText(p);
  row(/A week in\. Want a teacher's eye on your playing\?/.test(t) && /\$47/.test(t), 'Exactly 7 days with 4 plan days ticked: the $47 teacher check card shows on Home');
  await p.screenshot({ path: shots + '/ob-9-teacher.png', fullPage: true });
  await p.tap('.ob-tc .btn:not(.ghost)'); await sleep(600);
  const sh = await p.evaluate(() => ({ single: !!document.querySelector('#siBody .as-single'), txt: document.getElementById('siBody').innerText, open: document.getElementById('loginGate').style.display === 'flex' }));
  row(sh.open && sh.single && /One teacher check/.test(sh.txt) && /45 minutes on Zoom/.test(sh.txt), 'See the teacher check opens the single $47 offer (non-member)', /Opening soon/.test(sh.txt) ? 'buy button: Opening soon (AS_CFG.live off)' : 'buy button live');
  await p.screenshot({ path: shots + '/ob-10-offer.png' });
  await p.evaluate(() => closeSignin()); await sleep(300);
  row(!/A week in/.test(await homeText(p)), 'Once opened, the card leaves Home');
  // a player with 3 plan days and a 7-day-old account: no card
  await p.evaluate(() => { localStorage.removeItem('lg_ob_tc_hide:' + sbUser.id); practiceDone[4] = false; renderHome(); }); await sleep(300);
  row(!/A week in/.test(await homeText(p)), '3 plan days ticked at 7 days: no teacher check card');
  // Not now hides the card for good on this device
  await p.evaluate(() => { practiceDone[4] = true; renderHome(); }); await sleep(300);
  await p.tap('.ob-tc .btn.ghost'); await sleep(300);
  row(!/A week in/.test(await homeText(p)), 'Not now hides the teacher check card');
  row(errs.length === 0, 'No script errors (non-course buyer)', errs.join(' | ').slice(0, 200));
  await ctx.close();
}

// 3. A second device for account 1 (fresh browser, same account): progress arrives, no Day 1 screen
{
  const { ctx, p, errs } = await signIn(obUrl(tag + 'n1'));
  await sleep(6000);
  const t = await homeText(p);
  const r = await reminderRow(p);
  row(r && r.enabled === false && String(r.remind_at).startsWith('06:15') && JSON.stringify(r.days) === '[2,4]' && r.time_zone === 'Europe/London' && r.skip_if_practised === false, 'Fresh device for a 1-day-old account: the player\'s own reminder settings are untouched', JSON.stringify(r));
  row(!/Start today's practice/.test(t) && /Practice day 2/.test(t), 'Same account on a fresh device: no Day 1 screen, Home on Day 2');
  row(errs.length === 0, 'No script errors (second device)', errs.join(' | ').slice(0, 200));
  await ctx.close();
}

// 4. The old club test account: no Day 1 screen when it has progress, reminder left as it was
{
  const { ctx, p, errs } = await signIn('https://n8n.srv895579.hstgr.cloud/webhook/lea112-test-link?k=' + encodeURIComponent(tlKey) + '&to=' + encodeURIComponent(base));
  const before = await reminderRow(p);
  await sleep(6000);
  const after = await reminderRow(p);
  const made = await p.evaluate(() => sbUser.created_at);
  if (LGOnboardIsNew(made)) row(after && after.saved === true, 'Club test account (made ' + String(made).slice(0, 10) + ', inside the 3 days): has a saved reminder row, never switched on twice', JSON.stringify(after));
  else row(JSON.stringify(before) === JSON.stringify(after), 'Old account (made ' + String(made).slice(0, 10) + '): reminder row untouched', JSON.stringify(after));
  const used = await p.evaluate(() => LGOnboard._usedNothing());
  const t = await homeText(p);
  row(used ? /Start today's practice/.test(t) : !/Start today's practice/.test(t), 'Old account: Day 1 screen only if it has done nothing', 'used nothing: ' + used);
  await p.screenshot({ path: shots + '/ob-5-old.png', fullPage: true });
  row(errs.length === 0, 'No script errors (old account)', errs.join(' | ').slice(0, 200));
  await ctx.close();
}
function LGOnboardIsNew(made) { return Date.now() - Date.parse(made) < 3 * 86400000; }

await browser.close();
writeFileSync(shots + '/ob-results.txt', out.join('\n') + '\n');
console.log(out.join('\n'));
if (out.some(l => l.startsWith('FAIL'))) process.exitCode = 1;
