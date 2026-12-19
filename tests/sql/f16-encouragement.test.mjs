// F16 database test: runs docs/sql/003-f3-practice-log.sql, 006-f14-milestones.sql and
// 009-f16-encouragement-emails.sql in an in-memory Postgres (PGlite) with stand-ins for Supabase's
// auth schema, the reminders table and pgcrypto, then checks the switch's grants, the unsubscribe
// token, the facts the emails use and who may read them. Then it hands the facts to the job's own
// rules (tools/n8n/f16-encouragement.js) to check the two fit together.
//   cd tests/sql && npm i && node f16-encouragement.test.mjs

import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const J = createRequire(import.meta.url)(join(ROOT, 'tools', 'n8n', 'f16-encouragement.js'));
const db = new PGlite();
let fails = 0; const ok = (c, m, extra = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (extra ? '  ' + extra : '')); if (!c) fails++; };
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users(id uuid primary key, email text);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt()->>'role','anon') $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create table public.access(email text primary key, first_name text);
grant select on public.access to authenticated;
grant usage on schema public to anon, authenticated, service_role;
-- stand-ins for pgcrypto in Supabase's extensions schema (the real hmac is not needed to test the flow)
create schema extensions;
create function extensions.gen_random_bytes(n integer) returns bytea language sql as $$ select sha256(convert_to(random()::text || clock_timestamp()::text, 'UTF8')) $$;
create function extensions.hmac(data bytea, key bytea, kind text) returns bytea language sql immutable as $$ select sha256(key || data || key) $$;
grant usage on schema extensions to anon, authenticated, service_role;
-- the columns of public.reminders (002) that F16 reads
create table public.reminders(user_id uuid primary key, enabled boolean not null default false, days smallint[] not null default '{1,2,3,4,5,7}',
  time_zone text not null default 'UTC', skip_if_practised boolean not null default true, saved boolean not null default false, last_handled_on date, last_outcome text);
`);
await db.exec(readFileSync(join(ROOT, 'docs', 'sql', '003-f3-practice-log.sql'), 'utf8'));
await db.exec(readFileSync(join(ROOT, 'docs', 'sql', '006-f14-milestones.sql'), 'utf8'));
const f16 = readFileSync(join(ROOT, 'docs', 'sql', '009-f16-encouragement-emails.sql'), 'utf8');
await db.exec(f16);
const secret1 = (await db.query(`select encode(value,'hex') v from private.app_secrets where name='encouragement_off_link'`)).rows[0].v;
await db.exec(f16);
const secret2 = (await db.query(`select encode(value,'hex') v from private.app_secrets where name='encouragement_off_link'`)).rows[0].v;
ok(secret1 === secret2, 'the SQL runs, and runs again without harm (the link secret is made once and kept)');

const as = async (claims, s, p) => { await db.exec(`set role ${claims.role || 'anon'}`); await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]); try { return (await db.query(s, p)).rows; } finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`); } };
const tryAs = async (claims, s, p) => { try { await as(claims, s, p); return null; } catch (x) { return x.message; } };
const U = n => '00000000-0000-0000-0000-00000000000' + n;
await db.exec(`insert into auth.users values ('${U(1)}','Buyer@x.com'),('${U(2)}','buyer2@x.com'),('${U(3)}','nobody@x.com'),('${U(4)}','quiet@x.com');
 insert into public.access values ('buyer@x.com','  Sam  '), ('buyer2@x.com', null), ('quiet@x.com', 'Kim');`);
const buyer = { role: 'authenticated', sub: U(1), email: 'buyer@x.com' }, buyer2 = { role: 'authenticated', sub: U(2), email: 'buyer2@x.com' },
  stranger = { role: 'authenticated', sub: U(3), email: 'nobody@x.com' }, anon = { role: 'anon' }, service = { role: 'service_role' };

// ---------- 1. the switch ----------
// the app's upsert (js/encourage.js enRow): insert ... on conflict (user_id) do update set every column it sent
const sw = (c, on, uid = c.sub) => tryAs(c, `insert into public.player_settings (user_id, encouragement_emails) values ($1, $2)
  on conflict (user_id) do update set user_id = excluded.user_id, encouragement_emails = excluded.encouragement_emails`, [uid, on]);
ok((await sw(buyer, false)) === null, 'a buyer with no settings row switches encouragement emails off');
let s = await as(buyer, `select encouragement_emails, weekly_goal_min, show_points, on_board from public.player_settings`);
ok(s.length === 1 && s[0].encouragement_emails === false && s[0].weekly_goal_min === 70 && s[0].show_points === false && s[0].on_board === false, 'the row holds it, with the goal, points and board at their defaults', JSON.stringify(s));
// F14's own save, after F16's: neither overwrites the other
ok((await tryAs(buyer, `insert into public.player_settings (user_id, weekly_goal_min, show_points) values ($1, 90, true)
  on conflict (user_id) do update set user_id = excluded.user_id, weekly_goal_min = excluded.weekly_goal_min, show_points = excluded.show_points`, [U(1)])) === null, 'the weekly goal and points still save (F14)');
ok((await sw(buyer, true)) === null, 'the buyer switches them back on');
s = await as(buyer, `select encouragement_emails, weekly_goal_min, show_points from public.player_settings`);
ok(s[0].encouragement_emails === true && s[0].weekly_goal_min === 90 && s[0].show_points === true, 'each save leaves the other settings alone', JSON.stringify(s));
ok((await sw(buyer, false, U(2))) !== null, "a buyer cannot write another player's row");
ok((await sw(stranger, false)) !== null, 'an account that is not on the buyer list cannot write a row');
ok((await sw(anon, false, U(1))) !== null, 'a signed-out visitor cannot write a row');
ok((await tryAs(buyer, `update public.player_settings set on_board = true where user_id = $1`, [U(1)])) !== null, 'the app still cannot write the board columns (F15 grants its own)');

// ---------- 2. the unsubscribe link ----------
const tok = async u => (await db.query(`select public.encouragement_off_token($1) t`, [u])).rows[0].t;
const t1 = await tok(U(1)), t2 = await tok(U(2));
ok(/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/.test(t1) && t1 !== t2 && t1.startsWith(U(1)), "each player's link token is their own, in the shape the webhook accepts");
const off = async t => (await as(service, `select public.turn_off_encouragement($1) r`, [t]))[0].r;
ok((await off(t1)) === 'off', 'the unsubscribe link switches a player off');
s = await as(buyer, `select encouragement_emails, weekly_goal_min, show_points from public.player_settings`);
ok(s[0].encouragement_emails === false && s[0].weekly_goal_min === 90 && s[0].show_points === true, '...and leaves their goal and points alone', JSON.stringify(s));
ok((await off(t1)) === 'off', 'a second click is still "off"');
ok((await off(t2)) === 'off' && (await db.query(`select encouragement_emails e, weekly_goal_min g from public.player_settings where user_id = $1`, [U(2)])).rows[0].e === false, 'a player with no settings row gets one, switched off, with the default goal');
ok((await off(t1.slice(0, -1) + (t1.slice(-1) === 'A' ? 'B' : 'A'))) === 'invalid', 'a changed token is refused');
ok((await off(U(2) + '.' + t1.split('.')[1])) === 'invalid', "one player's signature does not work for another");
ok((await off('')) === 'invalid' && (await off(null)) === 'invalid' && (await off("x'; drop table public.player_settings; --")) === 'invalid', 'an empty, missing or malformed token is refused');
const gone = '00000000-0000-0000-0000-0000000000ff';
ok((await off(await tok(gone))) === 'invalid', 'a token for an account that no longer exists is refused');
ok((await tryAs(buyer, `select public.turn_off_encouragement($1)`, [t2])) !== null && (await tryAs(anon, `select public.turn_off_encouragement($1)`, [t2])) !== null, 'only the service key may call it (a player or visitor is refused)');
ok((await tryAs(buyer, `select public.encouragement_off_token($1)`, [U(2)])) !== null, "a player cannot make another player's token");
ok((await sw(buyer, true)) === null && (await as(buyer, `select encouragement_emails e from public.player_settings`))[0].e === true, 'the app switch turns them back on after an unsubscribe');

// ---------- 3. the facts ----------
// The practice log and milestones are filled as the database owner, with their own checks off,
// so the test can use fixed past days. Monday 23 November 2026 starts a week.
await db.exec(`alter table public.practice_log disable trigger user; alter table public.milestones disable trigger user;`);
const log = (u, day, secs, kind = 'timer', rd = null) => db.query(`insert into public.practice_log (id, user_id, day, kind, seconds, routine_day) values (gen_random_uuid(), $1, $2, $3, $4, $5)`, [u, day, kind, secs, rd]);
// buyer 1 (Brisbane): two weeks ago 40 minutes; last week Mon 20 min, Wed 30 min, Fri 25 min 20 s + a plan tick on Sat; this week Mon 10 min
for (const [d, sec, k, r] of [['2026-11-10', 2400], ['2026-11-16', 1200], ['2026-11-18', 1000], ['2026-11-18', 800], ['2026-11-20', 1520], ['2026-11-21', 0, 'tick', 3], ['2026-11-17', 30], ['2026-11-23', 600]]) await log(U(1), d, sec, k || 'timer', r || null);
await db.query(`insert into public.reminders (user_id, enabled, days, time_zone, skip_if_practised, saved, last_handled_on, last_outcome) values ($1, true, '{1,3,5}', 'Australia/Brisbane', true, true, '2026-11-23', 'sent')`, [U(1)]);
await db.query(`insert into public.milestones (user_id, code, earned_on) values ($1,'first','2026-11-10'), ($1,'h1','2026-11-18'), ($1,'streak3','2026-11-23'), ($1,'goal1','2026-11-24')`, [U(1)]);
// buyer 2: a saved reminder with a time zone the database does not know; practised once
await db.query(`insert into public.reminders (user_id, time_zone, saved) values ($1, 'Mars/Olympus', true)`, [U(2)]);
// the quiet player: a reminder row made by the practised signal alone (never saved), so it holds the default UTC
await db.query(`insert into public.reminders (user_id) values ($1)`, [U(4)]);
await log(U(2), '2026-11-22', 300);
const facts = async now => (await as(service, `select * from private.encouragement_facts_at($1::timestamptz) order by email`, [now]));
const NOW = '2026-11-24T08:30:00Z'; // 6:30pm Tuesday in Brisbane, 8:30am UTC
let f = await facts(NOW); const by = e => f.find(r => r.email === e);
const ymd = d => d instanceof Date ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : (d == null ? null : String(d).slice(0, 10));
ok(f.length === 3 && !by('nobody@x.com'), 'one row per account on the buyer list, and none for an account that is not on it');
let a = by('buyer@x.com');
ok(a.first_name === 'Sam' && a.time_zone === 'Australia/Brisbane' && a.time_zone_known === true && ymd(a.today) === '2026-11-24' && a.local_hour === 18, 'the first name is trimmed; today and the hour are in the player\'s own time zone (6pm Tuesday)', JSON.stringify([a.first_name, a.time_zone, ymd(a.today), a.local_hour]));
ok(ymd(a.last_week_start) === '2026-11-16' && a.last_week_minutes === 76 && a.last_week_days === 4, 'last week: 4,550 seconds is 76 minutes, on 4 practised days (a plan tick counts as a day, a 30-second day does not)', JSON.stringify([ymd(a.last_week_start), a.last_week_minutes, a.last_week_days]));
ok(ymd(a.last_week_best_day) === '2026-11-18' && a.last_week_best_day_minutes === 30, 'the best day adds up that day\'s sessions (Wednesday, 30 minutes)');
ok(a.best_earlier_week_minutes === 40 && a.minutes_total === 126, 'the best earlier week is 40 minutes; 7,550 seconds in all is 126 minutes', JSON.stringify([a.best_earlier_week_minutes, a.minutes_total]));
ok(ymd(a.last_practised) === '2026-11-23' && ymd(a.prev_practised) === '2026-11-21', 'the last practised day and the one before it (the ticked Saturday)');
ok(a.encouragement_emails === true && a.weekly_goal_min === 90, "the player's switch and their own weekly goal");
ok(JSON.stringify(a.milestones) === JSON.stringify(['first', 'goal1', 'h1', 'streak3']) && JSON.stringify(a.milestones_recent.map(m => m.code)) === JSON.stringify(['streak3', 'goal1']), 'every milestone, and the ones earned in the last 3 days', JSON.stringify(a.milestones_recent));
ok(a.reminder_enabled === true && JSON.stringify(a.reminder_days) === '[1,3,5]' && ymd(a.reminder_last_handled_on) === '2026-11-23' && a.reminder_last_outcome === 'sent' && a.off_token === t1, 'the reminder facts and the unsubscribe token');
let b = by('buyer2@x.com');
ok(b.time_zone === 'UTC' && b.time_zone_known === false && b.local_hour === 8 && b.first_name === null && b.encouragement_emails === false && b.weekly_goal_min === 70 && b.reminder_enabled === false, 'a time zone the database does not know is not a known zone; no first name; switched off by the link; default goal');
let c = by('quiet@x.com');
ok(c.time_zone_known === false, 'a reminder row the player never saved (made by the practised signal, default UTC) is not a known zone');
ok(c.last_practised === null && c.minutes_total === 0 && c.last_week_minutes === 0 && c.best_earlier_week_minutes === 0 && JSON.stringify(c.milestones_recent) === '[]' && c.encouragement_emails === true, 'a player who has never practised has a row of zeros, with emails on to start');
f = await facts('2026-11-22T20:00:00Z'); a = by('buyer@x.com'); // 6am Monday 23 Nov in Brisbane
ok(ymd(a.today) === '2026-11-23' && a.local_hour === 6 && ymd(a.last_week_start) === '2026-11-16' && a.last_week_minutes === 76, 'on Monday, last week is the week that ended on Sunday');
f = await facts('2026-11-22T10:00:00Z'); a = by('buyer@x.com'); // 8pm Sunday 22 Nov in Brisbane
ok(ymd(a.today) === '2026-11-22' && ymd(a.last_week_start) === '2026-11-09' && a.last_week_minutes === 40 && a.best_earlier_week_minutes === 0, 'on Sunday, last week is still the week before (40 minutes), with no earlier week');

// the app saves the device's time zone to the player's own settings row, and that one wins
const zone = (c, z, uid = c.sub) => tryAs(c, `insert into public.player_settings (user_id, time_zone) values ($1, $2)
  on conflict (user_id) do update set user_id = excluded.user_id, time_zone = excluded.time_zone`, [uid, z]);
const quiet = { role: 'authenticated', sub: U(4), email: 'quiet@x.com' };
ok((await zone(quiet, 'Europe/Oslo')) === null && (await zone(buyer, 'America/New_York')) === null, 'the app saves a player\'s time zone to their own row');
ok((await zone(buyer, 'Europe/Oslo', U(2))) !== null && (await zone(buyer, 'x'.repeat(65))) !== null, "it cannot write another player's, or a name over 64 characters");
f = await facts(NOW);
ok(by('quiet@x.com').time_zone === 'Europe/Oslo' && by('quiet@x.com').time_zone_known === true && by('quiet@x.com').local_hour === 9, 'a player with no saved reminder now has their own zone (9:30am in Oslo)');
ok(by('buyer@x.com').time_zone === 'America/New_York' && by('buyer@x.com').local_hour === 3 && ymd(by('buyer@x.com').today) === '2026-11-24', "the app's zone wins over the reminder's (3:30am Tuesday in New York)");
{ const late = (await facts('2026-11-24T15:00:00Z')).find(r => r.email === 'buyer@x.com'); // 10am Tuesday in New York, 1am Wednesday in Brisbane
  ok(ymd(late.today) === '2026-11-24' && ymd(late.reminder_today) === '2026-11-25', "the reminder's own day is given in the reminder's zone (already Wednesday in Brisbane while it is Tuesday in New York)", JSON.stringify([ymd(late.today), ymd(late.reminder_today)])); }
ok(ymd(by('quiet@x.com').reminder_today) === ymd(by('quiet@x.com').today), 'a player with no saved reminder has the same day for both');
s = await as(buyer, `select encouragement_emails e, weekly_goal_min g, time_zone z from public.player_settings`);
ok(s[0].e === true && s[0].g === 90, 'saving the zone leaves the switch and the goal alone', JSON.stringify(s));
await db.query(`update public.player_settings set time_zone = 'Not/AZone' where user_id = $1`, [U(1)]);
f = await facts(NOW);
ok(by('buyer@x.com').time_zone === 'Australia/Brisbane' && by('buyer@x.com').time_zone_known === true, "an app zone the database does not know falls back to the saved reminder's zone");
await db.query(`update public.player_settings set time_zone = null where user_id in ($1, $2)`, [U(1), U(4)]);

// ---------- who may read them ----------
ok((await as(service, `select count(*)::int n from public.encouragement_facts`))[0].n === 3, 'the service key reads the view');
ok((await tryAs(buyer, `select * from public.encouragement_facts`)) !== null && (await tryAs(anon, `select * from public.encouragement_facts`)) !== null, "a player's key and a visitor are refused the view");
ok((await tryAs(buyer, `select * from private.encouragement_facts_at(now())`)) !== null, "a player's key is refused the function behind it");

// ---------- the facts through the job's own rules ----------
const norm = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? ymd(v) : v]));
f = (await facts(NOW)).map(norm); const stats = [{ user_id: U(1), ready_for_coaching: false, ready_reason: null }];
let pick = J.f16Pick(f, stats, [], [], { now: NOW, teacherCheckLive: true });
ok(pick.send.length === 1 && pick.send[0].email === 'buyer@x.com' && pick.send[0].kind === 'milestone' && pick.send[0].key === 'ms:streak3' && pick.send[0].off_token === t1,
  'Tuesday 6pm: the buyer gets the email for the streak earned yesterday (not the one earned today), with their unsubscribe token', JSON.stringify(pick));
ok(pick.skipped.length === 0 && pick.quiet === 2, 'the player it is not 6pm for and the one who never practised are left alone');
await db.query(`update public.reminders set days = '{1,2,3,5}' where user_id = $1`, [U(1)]);
pick = J.f16Pick((await facts(NOW)).map(norm), stats, [], [], { now: NOW, teacherCheckLive: true });
ok(pick.send.length === 0 && pick.skipped[0].why === 'a practice reminder is due today', 'with Tuesday made a reminder day, nothing is sent');

console.log(fails ? fails + ' FAILED' : 'all pass');
process.exit(fails ? 1 : 0);
