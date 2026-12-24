// C5 database test: runs 008-c5-offers.sql in an in-memory Postgres (PGlite) with stand-ins for
// Supabase's roles, then checks who may read and write the offers and what offers_sync() accepts.
//   cd tests/sql && npm i && node c5-offers.test.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url)), SQL = join(HERE, '..', '..', 'docs', 'sql');
const db = new PGlite();
const q = async (s, p) => (await db.query(s, p)).rows;
let fails = 0; const ok = (c, m, extra = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (extra ? '  ' + extra : '')); if (!c) fails++; };
const tryq = async (s, p) => { try { await q(s, p); return null; } catch (x) { return x.message; } };
await db.exec(`
create role anon; create role authenticated; create role service_role;
grant usage on schema public to anon, authenticated, service_role;
`);
const file = readFileSync(join(SQL, '008-c5-offers.sql'), 'utf8');
await db.exec(file);
await db.exec(file); // safe to run again
const check = (await q(`select (select count(*) from pg_tables where tablename = 'offers')::int t, (select count(*) from pg_proc where proname = 'offers_sync')::int f, (select count(*) from pg_policies where tablename = 'offers')::int p`))[0];
ok(check.t === 1 && check.f === 1 && check.p === 1, 'one table, one function, one policy after running it twice');

const row = (k, o = {}) => Object.assign({ key: k, row_id: 484, name: 'Finger Autopilot', line: 'Drills.', button: 'Get it · $47', note: null, price: 47, currency: 'USD', checkout_url: 'https://example.com/fa', picture_url: 'https://example.com/fa.png', sort: 2 }, o);
async function asRole(role, sql, p) { await q(`set role ${role}`); try { return await q(sql, p); } finally { await q('reset role'); } }
async function asRoleErr(role, sql, p) { try { await asRole(role, sql, p); return null; } catch (x) { await q('reset role'); return x.message; } }

let r = await asRole('service_role', `select public.offers_sync($1::jsonb) r`, [JSON.stringify([row('finger-autopilot'), row('club', { row_id: 450, name: 'Lean Guitarist Club', button: 'Try 7 days for $1', note: 'Then $19 a month.', price: 19, sort: 4 })])]);
ok(r[0].r.ok && r[0].r.offers === 2, 'the job writes two offers', JSON.stringify(r[0].r));
const t1 = (await q(`select updated_at from public.offers where key = 'club'`))[0].updated_at;
r = await asRole('service_role', `select public.offers_sync($1::jsonb) r`, [JSON.stringify([row('club', { row_id: 450, name: 'Lean Guitarist Club', button: 'Try 7 days for $1', note: 'Then $19 a month.', price: 19, sort: 4 })])]);
ok(r[0].r.removed === 1, 'a row no longer sent is removed', JSON.stringify(r[0].r));
ok((await q(`select count(*)::int n from public.offers`))[0].n === 1, 'one offer left');
ok(String((await q(`select updated_at from public.offers where key = 'club'`))[0].updated_at) === String(t1), 'an unchanged offer keeps its time');

let e = await asRoleErr('service_role', `select public.offers_sync($1::jsonb)`, ['[]']);
ok(!!e && (await q(`select count(*)::int n from public.offers`))[0].n === 1, 'an empty list changes nothing', e);
e = await asRoleErr('service_role', `select public.offers_sync($1::jsonb)`, [JSON.stringify([row('a'), row('b', { checkout_url: 'javascript:alert(1)' })])]);
ok(!!e && (await q(`select count(*)::int n from public.offers`))[0].n === 1, 'a checkout that is not https refuses the whole list', e);
e = await asRoleErr('service_role', `select public.offers_sync($1::jsonb)`, [JSON.stringify([row('a', { name: '<b>x</b>' })])]);
ok(!!e, 'markup in the words is refused', e);
e = await asRoleErr('service_role', `select public.offers_sync($1::jsonb)`, [JSON.stringify([row('a', { price: 0 })])]);
ok(!!e, 'a price of 0 is refused', e);
e = await asRoleErr('service_role', `select public.offers_sync($1::jsonb)`, [JSON.stringify([row('a', { currency: 'AUD' })])]);
ok(!!e, 'a currency other than USD is refused', e);
e = await asRoleErr('service_role', `select public.offers_sync($1::jsonb)`, [JSON.stringify([row('A B')])]);
ok(!!e, 'a key that is not lower case with dashes is refused', e);
e = await asRoleErr('service_role', `select public.offers_sync($1::jsonb)`, [JSON.stringify([row('a'), row('a')])]);
ok(!!e, 'the same key twice is refused', e);

ok((await asRole('authenticated', `select key, button, price from public.offers`)).length === 1, 'a signed-in player reads the offers');
e = await asRoleErr('anon', `select key from public.offers`);
ok(!!e, 'signed out cannot read them', e);
e = await asRoleErr('authenticated', `update public.offers set price = 1`);
ok(!!e, 'a signed-in player cannot change a price', e);
e = await asRoleErr('authenticated', `select public.offers_sync('[]'::jsonb)`);
ok(!!e && /permission/i.test(e), 'a signed-in player cannot run the copy', e);
e = await asRoleErr('anon', `select public.offers_sync('[]'::jsonb)`);
ok(!!e && /permission/i.test(e), 'signed out cannot run the copy', e);

console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
