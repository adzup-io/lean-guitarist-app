// F14 database test: runs docs/sql/003-f3-practice-log.sql and 006-f14-milestones.sql in an in-memory Postgres
// (PGlite) with stand-ins for Supabase's auth schema, then checks who may read and write settings and milestones,
// that a milestone is never taken away or moved, that shown is set once, and the points from older days.
//   cd tests/sql && npm i && node f14-milestones.test.mjs

import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const db = new PGlite();
let fails = 0; const ok = (c, m, extra = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (extra ? '  ' + extra : '')); if (!c) fails++; };
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users(id uuid primary key);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt()->>'role','anon') $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create table public.access(email text primary key);
grant select on public.access to authenticated;
grant usage on schema public to anon, authenticated, service_role;
`);
await db.exec(readFileSync(join(ROOT, 'docs', 'sql', '003-f3-practice-log.sql'), 'utf8'));
const f14 = readFileSync(join(ROOT, 'docs', 'sql', '006-f14-milestones.sql'), 'utf8');
await db.exec(f14);
await db.exec(f14);
ok(true, 'the SQL runs, and runs again without harm');

const as = async (claims, s, p) => { await db.exec(`set role ${claims.role || 'anon'}`); await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]); try { return (await db.query(s, p)).rows; } finally { await db.exec('reset role'); } };
const tryAs = async (claims, s, p) => { try { await as(claims, s, p); return null; } catch (x) { return x.message; } };
const U = n => '00000000-0000-0000-0000-00000000000' + n;
await db.exec(`insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}');
 insert into public.access values ('buyer@x.com'), ('buyer2@x.com');`);
const buyer = { role: 'authenticated', sub: U(1), email: 'buyer@x.com' }, buyer2 = { role: 'authenticated', sub: U(2), email: 'buyer2@x.com' },
  stranger = { role: 'authenticated', sub: U(3), email: 'nobody@x.com' }, anon = { role: 'anon' };

// ---------- player_settings ----------
// the app's upsert: insert ... on conflict (user_id) do update set every column it sent
const up = (c, goal, pts, uid = c.sub) => tryAs(c, `insert into public.player_settings (user_id, weekly_goal_min, show_points) values ($1, $2, $3)
  on conflict (user_id) do update set user_id = excluded.user_id, weekly_goal_min = excluded.weekly_goal_min, show_points = excluded.show_points`, [uid, goal, pts]);
ok((await up(buyer, 90, true)) === null, 'a buyer saves their weekly goal and Show my points');
let s = await as(buyer, `select weekly_goal_min, show_points, on_board, board_name_style, encouragement_emails from public.player_settings`);
ok(s.length === 1 && s[0].weekly_goal_min === 90 && s[0].show_points === true && s[0].on_board === false && s[0].encouragement_emails === true, 'the row holds them, with the board off and emails on to start', JSON.stringify(s));
ok((await up(buyer, 120, false)) === null && (await as(buyer, `select weekly_goal_min from public.player_settings`))[0].weekly_goal_min === 120, 'saving again changes the same row');
ok(/check|violates/.test(await up(buyer, 20, false) || '') && /check|violates/.test(await up(buyer, 310, false) || ''), 'a goal under 30 or over 300 minutes is refused');
ok((await up(buyer, 30, false)) === null && (await up(buyer, 300, false)) === null, '30 and 300 minutes are allowed');
ok((await up(buyer, 70, true, U(2))) !== null, "a buyer cannot write another player's settings");
ok((await up(stranger, 70, true)) !== null, 'someone not on the buyer list cannot save settings');
ok((await tryAs(buyer, `update public.player_settings set on_board = true`)) !== null, 'the board switch is not the app\'s to write yet (F15 grants it)');
ok((await as(buyer2, `select * from public.player_settings`)).length === 0, "another buyer reads none of this player's settings");
ok((await tryAs(anon, `select * from public.player_settings`)) !== null || (await as(anon, `select * from public.player_settings`)).length === 0, 'signed out reads nothing');

// ---------- milestones ----------
const today = (await db.query(`select (now() at time zone 'utc')::date::text as d`)).rows[0].d;
const add = (c, code, day = today, shown = null, uid = c.sub) => tryAs(c, `insert into public.milestones (user_id, code, earned_on, shown_at) values ($1, $2, $3, $4) on conflict do nothing`, [uid, code, day, shown]);
ok((await add(buyer, 'first', '2026-11-23')) === null && (await add(buyer, 'streak3', '2026-11-25')) === null, 'a buyer stores the milestones they earned');
ok((await add(buyer, 'first', '2026-12-01')) === null && (await as(buyer, `select earned_on::text d from public.milestones where code = 'first'`))[0].d === '2026-11-23', 'storing one again (a second device) keeps the first day and adds no row');
ok(/check|violates/.test(await add(buyer, 'level5') || ''), 'a code that is not one of the 17 is refused');
ok(/out of range/.test(await add(buyer, 'h1', '2099-01-01') || ''), 'an earned day in the future is refused');
ok((await add(buyer, 'h1', today, null, U(2))) !== null, 'a buyer cannot store a milestone for another player');
ok((await add(stranger, 'first')) !== null, 'someone not on the buyer list cannot store milestones');
ok((await as(buyer2, `select * from public.milestones`)).length === 0, "another buyer reads none of this player's milestones");
// shown: set once by the first device, never changed after
await as(buyer, `update public.milestones set shown_at = now() where code in ('first','streak3') and shown_at is null`);
const shown1 = (await as(buyer, `select shown_at::text s from public.milestones where code = 'first'`))[0].s;
ok(!!shown1, 'a device marks them shown');
await as(buyer, `update public.milestones set shown_at = now() + interval '1 hour' where code = 'first'`);
ok((await as(buyer, `select shown_at::text s from public.milestones where code = 'first'`))[0].s === shown1, 'once shown, a second device cannot change when');
ok((await tryAs(buyer, `update public.milestones set earned_on = '2026-12-05' where code = 'first'`)) !== null, 'the earned day cannot be changed');
ok((await tryAs(buyer, `update public.milestones set code = 'h50' where code = 'first'`)) !== null, 'a milestone cannot be turned into another');
await tryAs(buyer, `delete from public.milestones`);
ok((await as(buyer, `select count(*)::int n from public.milestones`))[0].n === 2, 'a milestone is never taken away (players cannot delete)');
// what F13's player_stats reads
ok((await db.query(`select code from public.milestones where user_id = $1 order by code`, [U(1)])).rows.map(r => r.code).join() === 'first,streak3', 'the service side reads user_id and code (player_stats, F13)');

// ---------- points from days older than the app keeps ----------
// rows older than the 60 days the log accepts today: written as they were when they were new
await db.exec('alter table public.practice_log disable trigger practice_log_before_insert');
await db.exec(`insert into public.practice_log (id, user_id, day, kind, seconds, routine_day) values
  (gen_random_uuid(), '${U(1)}', current_date - 70, 'timer', 750, null),
  (gen_random_uuid(), '${U(1)}', current_date - 70, 'drill', 100, null),
  (gen_random_uuid(), '${U(1)}', current_date - 69, 'timer', 9000, null),
  (gen_random_uuid(), '${U(1)}', current_date - 69, 'tick', 0, 3),
  (gen_random_uuid(), '${U(1)}', current_date - 68, 'tick', 0, 3),
  (gen_random_uuid(), '${U(1)}', current_date - 68, 'tick', 0, 5),
  (gen_random_uuid(), '${U(1)}', current_date - 2, 'timer', 600, null),
  (gen_random_uuid(), '${U(2)}', current_date - 70, 'timer', 6000, null)`.replace(/current_date/g, "(now() at time zone 'utc')::date"));
await db.exec('alter table public.practice_log enable trigger practice_log_before_insert');
const before = (await db.query(`select ((now() at time zone 'utc')::date - 10)::text d`)).rows[0].d;
const pb = (await as(buyer, `select minutes, plan_days from public.practice_points_before($1)`, [before]))[0];
// day -70: 850 s = 14 min; day -69: 9000 s = 150 min, capped at 120; plan days 3 and 5 once each; day -2 is after the cut
ok(pb.minutes === 134 && JSON.stringify(pb.plan_days) === '[3,5]', 'older days give 134 minutes (14 plus 120, the daily cap) and plan days 3 and 5 once', JSON.stringify(pb));
const pb2 = (await as(buyer2, `select minutes, plan_days from public.practice_points_before($1)`, [before]))[0];
ok(pb2.minutes === 100 && pb2.plan_days.length === 0, 'each player gets only their own (another buyer: 100 minutes)', JSON.stringify(pb2));
ok((await tryAs(anon, `select * from public.practice_points_before('2026-01-01')`)) !== null, 'signed out cannot call it');

console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
