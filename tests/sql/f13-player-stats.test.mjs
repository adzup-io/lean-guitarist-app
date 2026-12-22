// F13 database test: runs docs/sql/006-f13-player-stats.sql in an in-memory Postgres (PGlite) with
// stand-ins for Supabase's auth schema and the tables it reads, then checks the streak against every
// example in section 5a, the campfire-ready score, the example players of section 5d, the team view
// flags, milestones, and that a player's key cannot read player_stats.
//   cd tests/sql && npm i && node f13-player-stats.test.mjs

import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const [sqlFile = join(HERE, '..', '..', 'docs', 'sql', '006-f13-player-stats.sql')] = process.argv.slice(2);
const db = new PGlite();
const q = async (s, p) => (await db.query(s, p)).rows;
let fails = 0; const ok = (c, m, extra = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (extra ? '  ' + extra : '')); if (!c) fails++; };

await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users(id uuid primary key, email text);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create table public.access(email text primary key, first_name text);
create table public.reminders(user_id uuid primary key, time_zone text not null default 'UTC');
create table public.progress(user_id uuid primary key, data jsonb, updated_at timestamptz);
create table public.practice_log(id uuid primary key default gen_random_uuid(), user_id uuid, day date, kind text, seconds integer default 0, routine_day smallint);
create table public.lesson_progress(user_id uuid, lesson_id integer, done_at timestamptz, primary key(user_id, lesson_id));
create table public.exercise_progress(user_id uuid, lesson_id integer, exercise text, done_at timestamptz, primary key(user_id, lesson_id, exercise));
grant select on all tables in schema public to authenticated, service_role;
`);
await db.exec(readFileSync(sqlFile, 'utf8'));
// run twice: the file must be safe to run again
await db.exec(readFileSync(sqlFile, 'utf8'));
ok(true, 'the SQL file runs, and runs again');

// ---------- the streak: every example of section 5a (25 Nov 2026 is a Wednesday) ----------
const streak = async (days, today) => (await q(`select private.pl_streak($1::date[], $2::date) as n`, ['{' + days.join(',') + '}', today]))[0].n;
const N = d => '2026-11-' + String(d).padStart(2, '0');
const ex = [
  [1, [], '2026-11-25', 0],
  [2, [23, 24], N(25), 2],
  [3, [23, 24, 25], N(25), 3],
  [4, [23], N(24), 1],               // a plan day ticked Mon 23, 30 s on Tue 24 (not practised), seen on Tue 24
  [5, [16, 17, 18, 19, 20, 23, 24], N(24), 7],
  [6, [23], N(23), 1],
  [7, [19], N(23), 0],
  [8, [19, 22], N(23), 2],
  [9, [22], N(25), 1],
  [10, [22], N(26), 0],
  [11, [22, 26], N(26), 1],
  [12, [12, 13, 14, 16, 17, 18, 20, 22, 23, 24], N(24), 10],
];
for (const [n, days, today, want] of ex) {
  const got = await streak(days.map(N), today);
  ok(got === want, `5a example ${n}: streak ${want}`, got === want ? '' : 'got ' + got);
}

// ---------- players ----------
const ids = {};
let k = 0;
async function player(name, tz) {
  const id = `00000000-0000-0000-0000-${String(++k).padStart(12, '0')}`; ids[name] = id;
  const email = name + '@example.com';
  await q(`insert into auth.users values ($1, $2)`, [id, email.toUpperCase()]);  // the buyer check is case blind
  await q(`insert into public.access(email) values ($1)`, [email]);
  if (tz) await q(`insert into public.reminders values ($1, $2)`, [id, tz]);
  return id;
}
const log = (id, day, kind, seconds) => q(`insert into public.practice_log(user_id, day, kind, seconds, routine_day) values ($1, $2, $3, $4, $5)`, [id, day, kind, seconds, kind === 'tick' ? 1 : null]);
const D = (base, n) => { const d = new Date(base + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const stats = async (at) => Object.fromEntries((await q(`select * from private.player_stats_at($1::timestamptz)`, [at])).map(r => [Object.keys(ids).find(n => ids[n] === r.user_id), r]));

// Section 5d's example: 12 minutes on 7 days in a row (Mon 30 Nov to Sun 6 Dec 2026), seen on the evening of Sun 6 Dec.
const seven = await player('seven');
for (let i = 0; i < 7; i++) await log(seven, D('2026-11-30', i), 'timer', 720);
// Section 5a example 4 as a player: a plan day ticked Mon 23 Nov, 30 seconds on Tue 24 Nov.
const tick = await player('tick');
await log(tick, '2026-11-23', 'tick', 0); await log(tick, '2026-11-24', 'timer', 30);
// Slipping: 9 days in a row (16 to 24 Nov), then nothing.
const slip = await player('slip');
for (let i = 0; i < 9; i++) await log(slip, D('2026-11-16', i), 'timer', 600);
// Short streak then away: 3 days, then nothing: not slipping (streak under 5).
const brief = await player('brief');
for (let i = 0; i < 3; i++) await log(brief, D('2026-11-20', i), 'timer', 600);
// Ready for coaching by hours: 4 long sessions of 100 minutes in the last 28 days.
const hours = await player('hours');
for (let i = 0; i < 4; i++) await log(hours, D('2026-11-20', i * 3), 'drill', 6000);
// Just under six hours (5 h 59 min 30 s, which rounds to 360 minutes) is not ready; exactly six hours is.
const under6 = await player('under6'); await log(under6, D('2026-11-20', 0), 'drill', 21570);
const at6 = await player('at6'); await log(at6, D('2026-11-20', 0), 'drill', 21600);
// Ready for coaching by days: 12 days of 5 minutes.
const days12 = await player('days12');
for (let i = 0; i < 12; i++) await log(days12, D('2026-11-25', i), 'timer', 300);
// Campfire 100 and plan finished (section 5a example 15): 19 skills, 21 plan days, 70 minutes in the last 7 days.
const camp = await player('camp');
const plan = {}; for (let d = 1; d <= 21; d++) plan[d] = true;
const fire = {}; for (let i = 0; i < 19; i++) fire['0-' + i] = true; fire['9-9'] = false;
await q(`insert into public.progress values ($1, $2, now())`, [camp, { practice: plan, campfire: fire }]);
for (let i = 0; i < 7; i++) await log(camp, D('2026-11-30', i), 'timer', 600);
// Section 5a example 14: 14 skills, 9 plan days, 45 minutes in the last 7 days: score 66, not ready.
const sixtysix = await player('sixtysix');
const p9 = {}; for (let d = 1; d <= 9; d++) p9[d] = true; p9[10] = false;
const f14 = {}; for (let i = 0; i < 14; i++) f14['1-' + i] = true;
await q(`insert into public.progress values ($1, $2, now())`, [sixtysix, { practice: p9, campfire: f14 }]);
await log(sixtysix, '2026-12-04', 'timer', 1500); await log(sixtysix, '2026-12-05', 'playalong', 1200);
// Lessons and exercises.
await q(`insert into public.lesson_progress values ($1, 1, '2026-12-01T10:00:00Z'), ($1, 2, null), ($1, 3, '2026-10-01T10:00:00Z')`, [seven]);
await q(`insert into public.exercise_progress values ($1, 1, '11', '2026-12-01T10:00:00Z'), ($1, 1, '12', null)`, [seven]);
// A time zone: Brisbane is UTC+10, so 6 Dec 20:00 UTC is already 7 Dec there.
const bris = await player('bris', 'Australia/Brisbane');
await log(bris, '2026-12-07', 'timer', 600);
const badtz = await player('badtz', 'Not/AZone');
// Someone signed in who is not on the buyer list: no row.
await q(`insert into auth.users values ('00000000-0000-0000-0000-0000000000ff', 'stranger@example.com')`);
await q(`insert into public.practice_log(user_id, day, kind, seconds) values ('00000000-0000-0000-0000-0000000000ff', '2026-12-01', 'timer', 900)`);

const at = '2026-12-06T20:00:00Z';
const s = await stats(at);
ok(Object.keys(s).length === Object.keys(ids).length && !Object.keys(s).includes(undefined), 'one row per player on the buyer list, none for a stranger', Object.keys(s).join(','));

const a = s.seven;
ok(a.current_streak === 7 && a.best_streak === 7, '5d example: 7 days of 12 minutes, streak 7, best 7', `${a.current_streak}/${a.best_streak}`);
ok(a.minutes_7 === 84 && a.practice_days_7 === 7 && a.minutes_this_week === 84 && a.minutes_total === 84, '5d example: 84 minutes, 7 practice days, 84 this week (Mon 30 Nov to Sun 6 Dec)', `${a.minutes_7} ${a.practice_days_7} ${a.minutes_this_week} ${a.minutes_total}`);
ok(String(a.last_practised).slice(0, 10) === '2026-12-06' || new Date(a.last_practised).toISOString().slice(0, 10) === '2026-12-06', '5d example: last practised Sun 6 Dec', String(a.last_practised));
ok(a.active === true && a.slipping === false && a.ready_for_coaching === false, '5d example: active, not slipping, not ready yet (7 days, 84 minutes, score under 80)', `${a.active} ${a.slipping} ${a.ready_for_coaching} score ${a.campfire_score}`);
ok(a.lessons_done === 2 && a.lessons_done_28 === 1 && a.exercises_done === 1, 'lessons done 2 (1 in the last 28 days), exercises done 1', `${a.lessons_done} ${a.lessons_done_28} ${a.exercises_done}`);
ok(Array.isArray(a.milestones) && a.milestones.length === 0, 'no milestones table yet (F14): an empty list, not an error', JSON.stringify(a.milestones));

// the tick player seen on Tue 24 Nov: streak 1, the 30 seconds do not make a practised day
const t24 = (await stats('2026-11-24T12:00:00Z')).tick;
ok(t24.current_streak === 1 && t24.practice_days_7 === 1 && t24.minutes_7 === 1, '5a example 4 as a player: a tick counts, 30 seconds do not (streak 1, 1 practice day, 1 minute shown)', `${t24.current_streak} ${t24.practice_days_7} ${t24.minutes_7}`);

const sl = s.slip;
ok(sl.slipping === true && sl.active === false && sl.best_streak === 9 && sl.days_since_practice === 12, 'slipping: a 9-day streak, then 12 days without practice', `${sl.slipping} ${sl.active} ${sl.best_streak} ${sl.days_since_practice}`);
ok(/9-day streak, then 12 days without practice \(last practised 24 Nov 2026\)/.test(sl.slipping_reason || ''), 'slipping: the reason is written', sl.slipping_reason);
const sl6 = (await stats('2026-11-30T12:00:00Z')).slip;
ok(sl6.slipping === false && sl6.days_since_practice === 6, 'slipping: not yet after 6 days without practice', `${sl6.slipping} ${sl6.days_since_practice}`);
const sl7 = (await stats('2026-12-01T12:00:00Z')).slip;
ok(sl7.slipping === true && sl7.active === false, 'slipping: from the 7th day without practice', `${sl7.slipping} ${sl7.active}`);
ok(s.brief.slipping === false && s.brief.slipping_reason === null, 'not slipping: a 3-day streak is under 5', String(s.brief.slipping));

ok(s.hours.ready_for_coaching === true && /6\.7 hours of practice in the last 28 days/.test(s.hours.ready_reason), 'ready for coaching: 400 minutes (6.7 hours) in the last 28 days', s.hours.ready_reason);
ok(s.under6.ready_for_coaching === false && s.under6.ready_reason === null, 'not ready for coaching: 5 hours 59 minutes 30 seconds is under six hours, though it rounds to 360 minutes', String(s.under6.ready_reason));
ok(s.at6.ready_for_coaching === true && /^6\.0 hours of practice in the last 28 days$/.test(s.at6.ready_reason), 'ready for coaching: exactly six hours in the last 28 days', s.at6.ready_reason);
ok(s.days12.ready_for_coaching === true && /^12 practice days in the last 28 days$/.test(s.days12.ready_reason), 'ready for coaching: 12 practice days in the last 28 days', s.days12.ready_reason);
const c = s.camp;
ok(c.campfire_ticked === 19 && c.plan_days_ticked === 21 && c.campfire_score === 100, '5a example 15: 19 skills, 21 plan days, 70 minutes: score 100', `${c.campfire_ticked} ${c.plan_days_ticked} ${c.campfire_score}`);
ok(c.ready_for_coaching === true && c.ready_reason === 'campfire-ready score 100; 21-day plan finished', 'ready for coaching: the score and the finished plan, both named', c.ready_reason);
const x = s.sixtysix;
ok(x.campfire_score === 66 && x.ready_for_coaching === false && x.ready_reason === null, '5a example 14: 14 skills, 9 plan days, 45 minutes: score 66, not ready', `${x.campfire_score} ${x.ready_for_coaching}`);

ok(s.bris.time_zone === 'Australia/Brisbane' && String(new Date(s.bris.today).toISOString()).slice(0, 10) === '2026-12-07' && s.bris.current_streak === 1, 'time zone: Brisbane is already on Mon 7 Dec, its practice that day counts', `${s.bris.today} ${s.bris.current_streak}`);
ok(s.badtz.time_zone === 'UTC', 'an unknown time zone falls back to UTC', s.badtz.time_zone);

// ---------- milestones once F14's table exists ----------
await db.exec(`create table public.milestones(user_id uuid, code text, earned_at date, shown boolean default false, primary key(user_id, code));`);
await q(`insert into public.milestones(user_id, code) values ($1, 'streak7'), ($1, 'first'), ($1, 'streak3'), ($1, 'h1')`, [seven]);
const m = (await stats(at)).seven.milestones;
ok(JSON.stringify(m) === JSON.stringify(['first', 'h1', 'streak3', 'streak7']), '5d example: milestones first, h1, streak3, streak7 once F14 writes them', JSON.stringify(m));

// ---------- who may read it ----------
const asRole = async (role, sql) => { await db.exec(`set role ${role}`); try { return { rows: await q(sql) }; } catch (e) { return { error: e.message }; } finally { await db.exec('reset role'); } };
const svc = await asRole('service_role', `select count(*)::int as n from public.player_stats`);
ok(!svc.error && svc.rows[0].n === Object.keys(ids).length, 'the service key reads player_stats', svc.error || String(svc.rows[0].n));
await db.exec(`set request.jwt.claims = '{"sub":"${seven}","role":"authenticated","email":"seven@example.com"}'`);
const pl = await asRole('authenticated', `select * from public.player_stats`);
ok(!!pl.error && /permission denied/.test(pl.error), "a player's key cannot read player_stats", pl.error || 'it read ' + pl.rows.length + ' rows');
const pl2 = await asRole('authenticated', `select * from private.player_stats_at(now())`);
ok(!!pl2.error && /permission denied/.test(pl2.error), "a player's key cannot run the function behind it", pl2.error || 'it ran');
const an = await asRole('anon', `select * from public.player_stats`);
ok(!!an.error && /permission denied/.test(an.error), 'nor can a signed-out visitor', an.error || 'it read');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
