// S2 database test: runs docs/sql/003-f3-practice-log.sql, 006-f14-milestones.sql and 009-s2-usage-data.sql in an
// in-memory Postgres (PGlite) with stand-ins for Supabase's auth schema, then checks the "Usage data" column:
// empty to start (not asked yet: the app asks before it tracks), written by a buyer on their own row only, and the other settings left as they were.
//   cd tests/sql && npm i && node s2-usage-data.test.mjs

import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const db = new PGlite();
let fails = 0; const ok = (c, m, extra = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (extra ? '  ' + extra : '')); if (!c) fails++; };
await db.exec(`
create role anon; create role authenticated; create role service_role bypassrls;  -- Supabase's service key skips row security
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
await db.exec(readFileSync(join(ROOT, 'docs', 'sql', '006-f14-milestones.sql'), 'utf8'));

const as = async (claims, s, p) => { await db.exec(`set role ${claims.role || 'anon'}`); await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]); try { return (await db.query(s, p)).rows; } finally { await db.exec('reset role'); } };
const tryAs = async (claims, s, p) => { try { await as(claims, s, p); return null; } catch (x) { return x.message; } };
const U = n => '00000000-0000-0000-0000-00000000000' + n;
await db.exec(`insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}'); insert into public.access values ('buyer@x.com'), ('buyer2@x.com');`);
const buyer = { role: 'authenticated', sub: U(1), email: 'buyer@x.com' }, buyer2 = { role: 'authenticated', sub: U(2), email: 'buyer2@x.com' },
  stranger = { role: 'authenticated', sub: U(3), email: 'nobody@x.com' }, anon = { role: 'anon' };

// a player with settings saved before the column existed
await as(buyer, `insert into public.player_settings (user_id, weekly_goal_min, show_points) values ($1, 90, true)`, [U(1)]);

const s2 = readFileSync(join(ROOT, 'docs', 'sql', '009-s2-usage-data.sql'), 'utf8');
await db.exec(s2); await db.exec(s2);
ok(true, 'the SQL runs, and runs again without harm');

let r = await as(buyer, `select usage_data, weekly_goal_min, show_points from public.player_settings`);
ok(r.length === 1 && r[0].usage_data === null && r[0].weekly_goal_min === 90 && r[0].show_points === true, 'a row from before the column: no answer yet (empty, so nothing is tracked), the other settings unchanged', JSON.stringify(r));

// the app's upsert (js/activity.js): insert ... on conflict (user_id) do update set the columns it sent
const up = (c, on, uid = c.sub) => tryAs(c, `insert into public.player_settings (user_id, usage_data) values ($1, $2)
  on conflict (user_id) do update set user_id = excluded.user_id, usage_data = excluded.usage_data`, [uid, on]);
ok((await up(buyer, false)) === null, 'a buyer answers Not now');
r = await as(buyer, `select usage_data, weekly_goal_min, show_points from public.player_settings`);
ok(r[0].usage_data === false && r[0].weekly_goal_min === 90 && r[0].show_points === true, 'it is saved, and the goal and points stay as they were', JSON.stringify(r));
ok((await up(buyer, true)) === null && (await as(buyer, `select usage_data from public.player_settings`))[0].usage_data === true, 'and Yes (the switch on)');
await as(buyer2, `insert into public.player_settings (user_id, weekly_goal_min) values ($1, 70)`, [U(2)]); 
r = await as(buyer2, `select usage_data from public.player_settings`);
ok(r.length === 1 && r[0].usage_data === null, 'a settings row made by another screen after the column exists: still no answer (there is no default)', JSON.stringify(r));
await as({ role: 'service_role' }, `delete from public.player_settings where user_id = $1`, [U(2)]);
ok((await up(buyer2, false)) === null, 'a buyer with no settings row yet: the answer makes the row');
r = await as(buyer2, `select usage_data, weekly_goal_min, show_points, encouragement_emails from public.player_settings`);
ok(r.length === 1 && r[0].usage_data === false && r[0].weekly_goal_min === 70 && r[0].show_points === false && r[0].encouragement_emails === true, 'with every other setting at its start value', JSON.stringify(r));
ok((await up(buyer2, false, U(1))) !== null, "a buyer cannot write another player's row");
ok((await as(buyer, `select usage_data from public.player_settings`))[0].usage_data === true, "and that player's choice is unchanged");
ok((await up(stranger, false)) !== null, 'someone not on the buyer list cannot save it');
ok((await tryAs(anon, `select usage_data from public.player_settings`)) !== null, 'signed out: the table cannot be read');
ok((await tryAs(buyer, `update public.player_settings set encouragement_emails = false where user_id = $1`, [U(1)])) !== null, 'the grant covers usage_data only: a column this file does not grant is still refused');
r = await as({ role: 'service_role' }, `select user_id, usage_data from public.player_settings order by user_id`);
ok(r.length === 2 && r[0].usage_data === true && r[1].usage_data === false, 'the service key (n8n, part S4) reads every player\'s choice', JSON.stringify(r));
r = await as({ role: 'service_role' }, `select count(*)::int as n from public.player_settings where usage_data is true`);
ok(r[0].n === 1, 'part S4\'s rule "usage_data is true" picks only the player who said yes', JSON.stringify(r));

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
