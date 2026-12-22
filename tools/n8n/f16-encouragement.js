/* F16: encouragement emails (docs/001-app-next-version-prd.md, section 5d, "Encouragement emails").
   The master copy of the logic in the n8n job "LEA112 | App - encouragement emails (hourly)"
   (draft: tools/n8n/f16-encouragement-emails.workflow.json), nodes "Who gets what" and "Build
   the emails". The block between the two "---- shared" lines is pasted into those nodes
   unchanged; tests/f16-rules.test.js tests it.

   Wording approved by Cliff, 18 Dec 2026 ("Yes, all six"). The wording's master copy is in
   adzup-framework, Projects/LEA112_Lean_Guitarist/Email_Sequences/Emails/LEA112_ENC_Email_*.md;
   when Cliff changes a word there, the same word changes here.

   Input: one row per player from the Supabase view public.encouragement_facts (docs/sql/009),
   the team-view flags from public.player_stats (F13), the shared sent log (n8n data table
   "LEA112 | App - engagement emails sent", SY27pojzXfDKAiHB) and the do-not-email list.

   Who gets an email on a run (PRD 5d). A player is looked at only in the hour that is 6pm in
   their own time zone. Then, in this order, a player gets nothing when:
     0. the app has not saved their time zone yet (it does when they next open it);
     1. they switched encouragement emails off (the app switch or the unsubscribe link);
     2. they are staff or a test address, on the do-not-email list, or the address is a typo domain;
     3. they have never practised, or have gone more than 21 days without practice;
     4. today is a reminder day: a practice reminder already went today, or one is due today
        (reminders on, today is one of its days, and it will not be skipped because they
        already practised today);
     5. they already had an email today, or 2 in the last 7 days, counting the live engagement
        emails (invite, day 2, win-back, founding, warm, last call) and these.
   GHL email do-not-disturb is checked one step later, when the job reads the contact.

   Which email, the first that applies (one a day at most):
     comeback   practised today or yesterday after 5 to 20 days away; once per break
     milestone  a milestone earned in the last 3 days (yesterday, or earlier when a reminder day
                or a cap held it back) that has not been emailed; the biggest one if several
     bestweek   Monday (or Tuesday or Wednesday if held back): last week's minutes beat every
                earlier week, and are at least 60
     goal       same days: last week's minutes met the player's weekly goal
     coaching   ready for coaching (player_stats); at most one every 30 days
     summary    same days as goal: the player practised last week
   bestweek, goal and summary share one slot: one of them a week at most. */

// ---- shared (pasted into n8n) ----
const F16 = {
  SEND_HOUR: 18,            // 6pm in the player's time zone
  DAY_CAP: 1, WEEK_CAP: 2,  // across this job and the live engagement emails
  QUIET_DAYS: 21,           // none after 21 days without practice
  AWAY_MIN: 5, AWAY_MAX: 20, // "coming back after 5 to 20 days away"
  BEST_WEEK_MIN: 60,        // a best week counts from 60 minutes
  CARRY_DAYS: 3,            // a held-back milestone is still sent up to 3 days after it was earned
  WEEKLY_UNTIL_ISODOW: 3,   // the Monday emails may go on Tuesday or Wednesday if Monday was held back
  COACHING_EVERY_DAYS: 30,  // "one email a month at most"
  STAFF: /@(resend\.dev|storydriven\.video|insightdesigner\.com|leanguitarist\.com|adzup\.io)$|^cliff\+/i,
  TYPO: /\.(xom|con|cmo|comm|om|cm|coom)$/i,
  NOT_EMAILS: ['lastcall_founder'], // rows in the sent log that are a tag, not an email
  // biggest first: when several milestones wait, the email is about the first of these
  RANK: ['h50', 'h25', 'streak30', 'plan21', 'h10', 'goal4', 'weeks4', 'campfire', 'lesson10', 'streak7', 'h5', 'tempo', 'goal1', 'h1', 'streak3', 'lesson1', 'first'],
  HOURS: [[1, 'h1'], [5, 'h5'], [10, 'h10'], [25, 'h25'], [50, 'h50']],
};
// The milestone names and lines are the app's own (js/milestones.js MS_LIST), so the email
// says what the player saw in the app. subject: the email's subject for that milestone.
const F16_MS = {
  first:    { t: 'First practice',                  say: 'You picked up the guitar and logged your first practice.', subject: 'Your first practice is logged' },
  streak3:  { t: '3-day streak',                    say: 'Three days running. Your hands are starting to remember.', subject: 'You just hit a 3-day streak' },
  streak7:  { t: '7-day streak',                    say: 'A whole week of showing up. That is how hands learn.', subject: 'You just hit a 7-day streak' },
  streak30: { t: '30-day streak',                   say: 'A month of practice. Playing is part of your week now.', subject: 'You just hit a 30-day streak' },
  weeks4:   { t: '4 weeks of 3 days or more',       say: 'Four weeks in a row with 3 or more practice days.', subject: '4 weeks of practice in a row' },
  h1:       { t: '1 hour played',                   say: 'Your first full hour on the guitar.', subject: 'You just hit 1 hour' },
  h5:       { t: '5 hours played',                  say: 'Five hours of practice, one session at a time.', subject: 'You just hit 5 hours' },
  h10:      { t: '10 hours played',                 say: 'Ten hours of practice. That is real time on the guitar.', subject: 'You just hit 10 hours' },
  h25:      { t: '25 hours played',                 say: 'Twenty-five hours of practice.', subject: 'You just hit 25 hours' },
  h50:      { t: '50 hours played',                 say: 'Fifty hours of practice.', subject: 'You just hit 50 hours' },
  plan21:   { t: '21-day plan finished',            say: 'Every day of the 21-day plan is ticked.', subject: 'Your 21-day plan is finished' },
  campfire: { t: 'Campfire-ready score of 80',      say: 'Your campfire-ready score reached 80.', subject: 'Your campfire-ready score hit 80' },
  lesson1:  { t: 'First lesson done',               say: 'Your first lesson is done.', subject: 'Your first lesson is done' },
  lesson10: { t: '10 lessons done',                 say: 'Ten lessons done.', subject: 'You just finished 10 lessons' },
  tempo:    { t: 'First tempo target reached',      say: 'You played an exercise cleanly at its target tempo.', subject: 'You hit your first tempo target' },
  goal1:    { t: 'Weekly goal met',                 say: 'You met your weekly practice goal.', subject: 'Your first weekly goal is met' },
  goal4:    { t: 'Weekly goal met 4 weeks running', say: 'Your weekly goal, met four weeks in a row.', subject: 'Your weekly goal, 4 weeks running' },
};
const f16Lc = s => String(s || '').trim().toLowerCase();
const f16Day = s => { const p = String(s).slice(0, 10).split('-').map(Number); return Date.UTC(p[0], p[1] - 1, p[2]); };
const f16Add = (ymd, n) => new Date(f16Day(ymd) + n * 864e5).toISOString().slice(0, 10);
const f16Diff = (a, b) => Math.round((f16Day(a) - f16Day(b)) / 864e5); // whole days from b to a
const f16Isodow = ymd => { const w = new Date(f16Day(ymd)).getUTCDay(); return w === 0 ? 7 : w; }; // 1 Monday ... 7 Sunday
const F16_DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// the calendar date of a moment in a time zone, as YYYY-MM-DD
function f16LocalDate(iso, tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso)); }
  catch (e) { return new Date(iso).toISOString().slice(0, 10); }
}
// "135" minutes -> "2 hours 15 minutes"; "60" -> "1 hour"; "45" -> "45 minutes"
function f16Mins(m) {
  m = Math.max(0, Math.round(Number(m) || 0)); const h = Math.floor(m / 60), r = m % 60;
  const hs = h ? h + (h === 1 ? ' hour' : ' hours') : '', rs = r || !h ? r + (r === 1 ? ' minute' : ' minutes') : '';
  return [hs, rs].filter(Boolean).join(' ');
}
// The next practice-time milestone the player has not earned, with how far off it is.
function f16Next(f) {
  const have = new Set(f.milestones || []);
  for (const [h, code] of F16.HOURS) {
    if (have.has(code)) continue;
    const left = h * 60 - (Number(f.minutes_total) || 0);
    if (left > 0) return { code, title: F16_MS[code].t, left, text: F16_MS[code].t + ': ' + f16Mins(left) + ' to go' };
  }
  return null;
}
// The sent log rows that count as an email this player received (both jobs, never a test).
function f16SentFor(email, sent) {
  return (sent || []).filter(r => r && !r.test && r.status === 'sent' && f16Lc(r.email) === email && !F16.NOT_EMAILS.includes(r.kind) && r.sent_at);
}
// A send of this job is marked in the sent log's note with a key, so it is never sent twice:
// "ms:h10", "back:2026-11-20" (the last practised day before the break), "week:2026-11-23"
// (the Monday of the week the email is about), "coach".
const f16HasKey = (mine, key) => mine.some(r => String(r.kind || '').indexOf('enc_') === 0 && String(r.note || '').split(' | ')[0].split(' ').includes(key));
// The note the job writes for a send: its key, any milestone keys it also covers, then how it went.
const f16Note = (p, rest) => [p.key].concat(p.also || []).join(' ') + ' | ' + rest;
function f16ReminderDay(f) {
  // judged on the reminder's own calendar (reminder_today), which can differ from the player's app time zone
  const T = f.reminder_today || f.today;
  if (f.reminder_last_handled_on === T && ['sent', 'sending'].includes(f.reminder_last_outcome)) return 'a practice reminder went today';
  if (f.reminder_last_handled_on === f.today && ['sent', 'sending'].includes(f.reminder_last_outcome)) return 'a practice reminder went today';
  if (f.reminder_enabled && (f.reminder_days || []).map(Number).includes(f16Isodow(T)) && !(f.reminder_skip_if_practised && f.last_practised === T)) return 'a practice reminder is due today';
  return '';
}
// One player: { kind, key, data } for the email they get on this run, or { skip: why }.
// opts: { now (ISO), anyHour (true in a dry run or a test, to look at every player), teacherCheckLive }
function f16PickOne(f, stat, sent, stop, opts) {
  opts = opts || {};
  const email = f16Lc(f.email), T = f.today, now = Date.parse(opts.now || new Date().toISOString());
  // the off switch is read first, so a report always shows a switched-off player as switched off
  if (f.encouragement_emails === false) return { skip: 'encouragement emails switched off', quiet: f.time_zone_known === false || (!opts.anyHour && Number(f.local_hour) !== F16.SEND_HOUR) };
  // no time zone on record yet (the app saves it when the player next opens it): never guess one
  if (f.time_zone_known === false) return { skip: 'no time zone known yet', quiet: true };
  if (!opts.anyHour && Number(f.local_hour) !== F16.SEND_HOUR) return { skip: 'not 6pm for this player', quiet: true };
  if (!email || F16.STAFF.test(email)) return { skip: 'staff or test address' };
  if (stop && stop.has(email)) return { skip: 'on the do-not-email list' };
  if (F16.TYPO.test(email)) return { skip: 'typo domain' };
  if (!f.last_practised) return { skip: 'has not practised yet', quiet: true };
  const since = f16Diff(T, f.last_practised);
  if (since > F16.QUIET_DAYS) return { skip: 'more than 21 days without practice', quiet: true };
  const rem = f16ReminderDay(f); if (rem) return { skip: rem };
  const mine = f16SentFor(email, sent);
  const today = mine.filter(r => f16LocalDate(r.sent_at, f.time_zone) === T).length;
  if (today >= F16.DAY_CAP) return { skip: 'already had an email today' };
  const week = mine.filter(r => now - Date.parse(r.sent_at) < 7 * 864e5).length;
  if (week >= F16.WEEK_CAP) return { skip: 'already had 2 emails in the last 7 days' };

  const next = f16Next(f);
  // comeback
  if (since <= 1 && f.prev_practised) {
    const away = f16Diff(f.last_practised, f.prev_practised) - 1;
    const key = 'back:' + f.prev_practised;
    if (away >= F16.AWAY_MIN && away <= F16.AWAY_MAX && !f16HasKey(mine, key)) return { kind: 'comeback', key, data: { away } };
  }
  // milestone
  const fresh = (f.milestones_recent || []).filter(m => F16_MS[m.code] && f16Diff(T, m.earned_on) >= 1 && f16Diff(T, m.earned_on) <= F16.CARRY_DAYS && !f16HasKey(mine, 'ms:' + m.code));
  if (fresh.length) {
    fresh.sort((a, b) => F16.RANK.indexOf(a.code) - F16.RANK.indexOf(b.code));
    const m = fresh[0];
    // the others earned with it are marked as covered, so they are not emailed one by one afterwards
    return { kind: 'milestone', key: 'ms:' + m.code, also: fresh.slice(1).map(x => 'ms:' + x.code), data: { code: m.code, title: F16_MS[m.code].t, say: F16_MS[m.code].say, next: next && next.code !== m.code ? next.text : '' } };
  }
  // the three Monday emails
  const weekly = f16Isodow(T) <= F16.WEEKLY_UNTIL_ISODOW && f.last_week_start && !f16HasKey(mine, 'week:' + f.last_week_start);
  const wk = { minutes: Number(f.last_week_minutes) || 0, days: Number(f.last_week_days) || 0, goal: Number(f.weekly_goal_min) || 70 };
  if (weekly && wk.minutes >= F16.BEST_WEEK_MIN && Number(f.best_earlier_week_minutes) > 0 && wk.minutes > Number(f.best_earlier_week_minutes))
    return { kind: 'bestweek', key: 'week:' + f.last_week_start, data: { ...wk, before: Number(f.best_earlier_week_minutes) } };
  if (weekly && wk.minutes >= wk.goal) return { kind: 'goal', key: 'week:' + f.last_week_start, data: wk };
  // ready for coaching
  if (opts.teacherCheckLive && stat && stat.ready_for_coaching && stat.ready_reason) {
    const last = mine.filter(r => r.kind === 'enc_coaching').map(r => Date.parse(r.sent_at)).sort((a, b) => b - a)[0] || 0;
    if (now - last >= F16.COACHING_EVERY_DAYS * 864e5) return { kind: 'coaching', key: 'coach', data: { reason: String(stat.ready_reason) } };
  }
  // Monday summary
  if (weekly && wk.days >= 1) {
    const bd = f.last_week_best_day;
    return { kind: 'summary', key: 'week:' + f.last_week_start, data: { ...wk, bestDay: bd ? F16_DAY_NAMES[f16Isodow(bd) - 1] : '', bestMinutes: Number(f.last_week_best_day_minutes) || 0, next: next ? next.text : '' } };
  }
  return { skip: 'nothing to say today', quiet: true };
}
// Every player: { send: [{ user_id, email, first_name, time_zone, today, off_token, kind, key, also, data }], skipped: [{ email, why }] }
// A quiet skip (not their hour, nothing to say) is counted, not listed.
function f16Pick(facts, stats, sent, stopList, opts) {
  const byUser = {}; for (const s of stats || []) byUser[s.user_id] = s;
  const stop = new Set((stopList || []).map(r => f16Lc(typeof r === 'string' ? r : r.email)));
  const send = [], skipped = []; let quiet = 0;
  for (const f of facts || []) {
    const r = f16PickOne(f, byUser[f.user_id], sent, stop, opts);
    if (r.kind) send.push({ user_id: f.user_id, email: f16Lc(f.email), first_name: f.first_name || '', time_zone: f.time_zone, today: f.today, off_token: f.off_token || '', kind: r.kind, key: r.key, also: r.also || [], data: r.data });
    else if (r.quiet) quiet++;
    else skipped.push({ email: f16Lc(f.email), why: r.skip });
  }
  return { send, skipped, quiet };
}
// The record's reason, as a sentence part: "12 practice days in the last 28 days; campfire-ready score 82"
// -> "12 practice days in the last 28 days and a campfire-ready score of 82".
function f16Reason(r) {
  const parts = String(r || '').split(';').map(x => x.trim()).filter(Boolean)
    .map(x => x.replace(/^campfire-ready score (\d+)$/, 'a campfire-ready score of $1').replace(/^21-day plan finished$/, 'the 21-day plan finished'));
  return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : (parts[0] || '');
}
// The words of each email. Returns { subject, pre, paras: [..], list: [..] or null, after: [..], button, url, ask: [bold, rest] }.
// Every number comes from the player's own record. url: where the button goes when it is not the
// one-tap sign-in link to the app. The master copy of these words is in adzup-framework,
// Projects/LEA112_Lean_Guitarist/Email_Sequences/Emails/LEA112_ENC_Email_01 to 06.
const F16_TEACHER_CHECK_URL = 'https://api.leadconnectorhq.com/widget/bookings/teacher-check'; // the app's own link (js/assess.js AS_CFG.single)
function f16Email(kind, d) {
  const days = n => n + (n === 1 ? ' day' : ' days');
  if (kind === 'milestone') return {
    subject: F16_MS[d.code].subject,
    pre: "It's saved in your Lean Guitarist app.",
    paras: ['You just earned a milestone in your Lean Guitarist app: ' + d.title + '.', d.say].concat(d.next ? ['Your next one is ' + d.next + '.'] : []),
    list: null, button: 'Open my app',
    ask: ['Hit reply', " and tell me what you're working on this week."] };
  if (kind === 'goal') return {
    subject: 'You met your weekly practice goal',
    pre: f16Mins(d.minutes) + ' last week, against a goal of ' + f16Mins(d.goal) + '.',
    paras: ['Last week you practised for ' + f16Mins(d.minutes) + ' over ' + days(d.days) + '.', 'Your goal was ' + f16Mins(d.goal) + ', so you met it.', 'The same goal starts again this week.'],
    list: null, button: 'Open my app',
    ask: ['Hit reply', ' and tell me which day was the hardest to fit in.'] };
  if (kind === 'bestweek') return {
    subject: 'Your best practice week so far',
    pre: f16Mins(d.minutes) + ' last week. Your best before that was ' + f16Mins(d.before) + '.',
    paras: ['Last week was your best week of practice so far: ' + f16Mins(d.minutes) + ' over ' + days(d.days) + '.', 'Your best week before that was ' + f16Mins(d.before) + '.', 'Keep the same days this week and see how it compares.'],
    list: null, button: 'Open my app',
    ask: ['Hit reply', ' and tell me what made last week work.'] };
  if (kind === 'comeback') return {
    subject: 'Welcome back to your guitar',
    pre: days(d.away) + ' away, and your progress is where you left it.',
    paras: ['You picked up the guitar again after ' + days(d.away) + ' away.', 'Your progress is saved, and nothing needs catching up.', 'Another 10 minutes tomorrow keeps it going.'],
    list: null, button: 'Open my app',
    ask: ['Hit reply', ' and tell me what got you playing again.'] };
  if (kind === 'summary') return {
    subject: 'Your practice week: ' + d.minutes + (d.minutes === 1 ? ' minute' : ' minutes'),
    pre: days(d.days) + ' practised last week' + (d.bestDay ? ', and ' + d.bestDay + ' was your best day.' : '.'),
    paras: ["Here's your week on the guitar:"],
    list: [f16Mins(d.minutes) + ' of practice', days(d.days) + ' practised'].concat(d.bestDay ? ['Best day: ' + d.bestDay + ', ' + f16Mins(d.bestMinutes)] : []),
    after: d.next ? ['Your next milestone is ' + d.next + '.'] : [],
    button: 'Open my app',
    ask: ['Hit reply', ' and tell me the one thing you want to play better by Sunday.'] };
  if (kind === 'coaching') return {
    subject: "A teacher's ear on your playing",
    pre: "You've put in the practice. Here are 2 options, if you want them.",
    paras: ["You've put in steady practice lately. Your record shows " + f16Reason(d.reason) + '.',
      'If you want a teacher to hear you play, you have 2 options.',
      'A teacher check is 45 minutes on Zoom. A teacher watches you play and gives you a plan for what to work on next.',
      'The Guitar Coaching Room is 13 weeks of live coaching in a group of 3.',
      'Both are optional.'],
    list: null, button: 'See the teacher check', url: F16_TEACHER_CHECK_URL,
    ask: ['Hit reply', ' with any question about either one.'] };
  return null;
}
// ---- shared (pasted into n8n) ----

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { F16, F16_MS, f16Add, f16Diff, f16Isodow, f16LocalDate, f16Mins, f16Next, f16ReminderDay, f16HasKey, f16Note, f16PickOne, f16Pick, f16Reason, f16Email, F16_TEACHER_CHECK_URL };
}
