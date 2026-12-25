// F9 database test: runs docs/sql/008-f9-coach-notes.sql in an in-memory Postgres (PGlite) with stand-ins
// for Supabase's auth schema, then checks who may read and write coach notes: only the n8n job (the
// server key) writes; a buyer reads their own notes and nobody else's; a player can add, change or delete nothing.
//   cd tests/sql && npm i && node f9-coach-notes.test.mjs

import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const db = new PGlite();
let fails = 0; const ok = (c, m, extra = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (extra ? '  ' + extra : '')); if (!c) fails++; };
await db.exec(`
-- on Supabase the server key's role skips row level security (BYPASSRLS), so the stand-in does too
create role anon; create role authenticated; create role service_role bypassrls;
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
const sql = readFileSync(join(ROOT, 'docs', 'sql', '008-f9-coach-notes.sql'), 'utf8');
await db.exec(sql);
const again = await db.query(sql.slice(sql.lastIndexOf('-- Check:')));
await db.exec(sql);
ok(true, 'the SQL runs, and runs again without harm');
ok(Number(again.rows[0].policies) === 1 && again.rows[0].rls === true, 'its own check: 1 policy, row level security on', JSON.stringify(again.rows[0]));

const as = async (claims, s, p) => { await db.exec(`set role ${claims.role || 'anon'}`); await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]); try { return (await db.query(s, p)).rows; } finally { await db.exec('reset role'); } };
const tryAs = async (claims, s, p) => { try { await as(claims, s, p); return null; } catch (x) { return x.message; } };
const U = n => '00000000-0000-0000-0000-00000000000' + n, N = n => '11111111-0000-4000-8000-00000000000' + n;
await db.exec(`insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}'); insert into public.access values ('buyer@x.com'), ('buyer2@x.com');`);
const buyer = { role: 'authenticated', sub: U(1), email: 'buyer@x.com' }, buyer2 = { role: 'authenticated', sub: U(2), email: 'buyer2@x.com' },
  stranger = { role: 'authenticated', sub: U(3), email: 'nobody@x.com' }, anon = { role: 'anon' }, job = { role: 'service_role' };
const NOTE = '25 changes between G and C, up 3 on your best. Keep each change clean tomorrow.';
const ins = `insert into public.coach_notes (id, user_id, day, kind, label, note, source, model) values ($1,$2,'2026-12-08',$3,$4,$5,'ai','claude-haiku-5-5 (Kie)')`;

ok(await tryAs(job, ins, [N(1), U(1), 'drill', 'G-C', NOTE]) === null, 'the n8n job (server key) saves a note');
ok(await tryAs(job, ins, [N(2), U(2), 'chordcheck', 'G', 'All 6 strings rang on G again. A clean chord.']) === null, 'and one for a second player');
ok(await tryAs(job, ins + ' on conflict (id) do nothing', [N(1), U(1), 'drill', 'G-C', NOTE]) === null && (await as(job, 'select count(*)::int c from public.coach_notes'))[0].c === 2, 'a note sent twice for the same exercise is stored once');
const mine = await as(buyer, 'select id, note from public.coach_notes');
ok(mine.length === 1 && mine[0].id === N(1) && mine[0].note === NOTE, 'a buyer reads their own note and no one else\'s', JSON.stringify(mine.map(r => r.id)));
ok((await as(buyer2, 'select id from public.coach_notes')).map(r => r.id).join() === N(2), 'the second buyer reads only theirs');
ok((await as(stranger, 'select id from public.coach_notes')).length === 0, 'a signed-in person who is not on the buyer list reads nothing');
ok(/permission denied/.test(await tryAs(anon, 'select id from public.coach_notes') || ''), 'signed out: no access at all');
ok(/permission denied/.test(await tryAs(buyer, ins, [N(3), U(1), 'drill', 'G-C', NOTE]) || ''), 'a player cannot add a note');
ok(/permission denied/.test(await tryAs(buyer, `update public.coach_notes set note = 'I wrote this one myself, it is all mine.' where id = $1`, [N(1)]) || ''), 'a player cannot change a note');
ok(/permission denied/.test(await tryAs(buyer, 'delete from public.coach_notes where id = $1', [N(1)]) || ''), 'a player cannot delete a note');
ok(/coach_notes_kind_ok/.test(await tryAs(job, ins, [N(4), U(1), 'take', '', NOTE]) || ''), 'a kind F9 writes no note for is refused');
ok(/coach_notes_note_ok/.test(await tryAs(job, ins, [N(4), U(1), 'drill', 'G-C', 'Too short.']) || ''), 'a note under 20 characters is refused');
ok(/coach_notes_note_ok/.test(await tryAs(job, ins, [N(4), U(1), 'drill', 'G-C', 'x'.repeat(281)]) || ''), 'a note over 280 characters is refused');
ok(/coach_notes_note_ok/.test(await tryAs(job, ins, [N(4), U(1), 'drill', 'G-C', '25 changes today.\nKeep each change clean.']) || ''), 'a note with a line break is refused');
ok(/coach_notes_note_ok/.test(await tryAs(job, ins, [N(4), U(1), 'drill', 'G-C', '25 changes <b>today</b>. Keep each change clean.']) || ''), 'a note with markup is refused');
await db.exec(`delete from auth.users where id = '${U(1)}'`);
ok((await as(job, 'select count(*)::int c from public.coach_notes'))[0].c === 1, 'deleting an account deletes its notes');
const cols = (await db.query(`select column_name from information_schema.columns where table_schema='public' and table_name='coach_notes' order by 1`)).rows.map(r => r.column_name).join(',');
ok(cols === 'created_at,day,id,kind,label,model,note,source,user_id', 'the table holds no email, name or sound column', cols);

console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
