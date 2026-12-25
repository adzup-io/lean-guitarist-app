// C0 database test: runs 006-c0-products-owned.sql in an in-memory Postgres (PGlite) with stand-ins
// for Supabase's auth schema, then checks who owns what and that nobody's row changes.
//   cd tests/sql && npm i && node c0-products.test.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url)), SQL = join(HERE, '..', '..', 'docs', 'sql');
const db = new PGlite();
const q = async (s, p) => (await db.query(s, p)).rows;
let fails = 0; const ok = (c, m, extra = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (extra ? '  ' + extra : '')); if (!c) fails++; };
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create table public.access(email text primary key, first_name text, products text, stage text, updated_at timestamptz, club_until timestamptz, club_status text);
alter table public.access enable row level security;
create policy "own row" on public.access for select to authenticated using (email = lower(auth.jwt()->>'email'));
grant select on public.access to authenticated;
insert into public.access values
  ('ccf@x.com', 'Ann', 'Core Chord Formula', 'Buyer', now(), null, null),
  ('all@x.com', 'Bob', 'Core Chord Formula + Finger Autopilot $34 + Rhythm Range System $15', 'Buyer', now(), null, null),
  ('club@x.com', 'Cat', null, 'Club member', now(), now() + interval '30 days', 'active');
`);
const before = JSON.stringify(await q(`select * from public.access order by email`));
await db.exec(readFileSync(join(SQL, '006-c0-products-owned.sql'), 'utf8'));
await db.exec(readFileSync(join(SQL, '006-c0-products-owned.sql'), 'utf8')); // safe to run again
const after = JSON.stringify(await q(`select email, first_name, products, stage, updated_at, club_until, club_status from public.access order by email`));
ok(before === after, 'running it changes no buyer\'s row');
ok((await q(`select count(*)::int n from public.access where product_keys = '{}'`))[0].n === 3, 'every row starts owning nothing until the copy job writes');

// the copy job's write (as the service role would): upsert with product_keys
await q(`update public.access set product_keys = '{core-chord-formula}' where email = 'ccf@x.com'`);
await q(`update public.access set product_keys = '{core-chord-formula,finger-autopilot,rhythm-range-system}' where email = 'all@x.com'`);
let err = null; try { await q(`update public.access set product_keys = '{Core Chord Formula}' where email = 'ccf@x.com'`); } catch (x) { err = x.message; }
ok(!!err, 'a key that is not lower case with dashes is refused', err);
err = null; try { await q(`update public.access set product_keys = '{core-chord-formula,}' where email = 'ccf@x.com'`); } catch (x) { err = x.message; }
ok(!!err, 'an empty key is refused', err);
for (const [bad, what] of [[`'{"finger-autopilot,rhythm-range-system"}'`, 'two keys in one element'], [`array['core-chord-formula', null]`, 'a null key'], [`array['core-chord-formula', '']`, 'a blank key'], [`'{"core chord formula"}'`, 'a key with spaces']]) {
  err = null; try { await q(`update public.access set product_keys = ${bad} where email = 'ccf@x.com'`); } catch (x) { err = x.message; }
  ok(!!err, what + ' is refused', err);
}

const as = async (claims, s, p) => { await db.exec(`set role ${claims.role || 'anon'}`); await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]); try { return (await db.query(s, p)).rows; } finally { await db.exec('reset role'); } };
const user = (email, n) => ({ role: 'authenticated', sub: '00000000-0000-0000-0000-00000000000' + n, email });
const owns = async (c, k) => (await as(c, `select public.owns_product($1) as r`, [k]))[0].r;
const mine = async c => (await as(c, `select public.my_products() as r`))[0].r;

ok(await owns(user('ccf@x.com', 1), 'core-chord-formula') === true, 'a Core Chord Formula buyer owns it');
ok(await owns(user('ccf@x.com', 1), 'finger-autopilot') === false, 'a buyer of Core Chord Formula only does not own a bump');
ok(await owns(user('ccf@x.com', 1), 'rhythm-range-system') === false, '... nor the other bump');
ok(await owns(user('All@X.com', 2), 'finger-autopilot') === true, 'a bump buyer owns the bump (email case ignored)');
ok(await owns(user('all@x.com', 2), ' Rhythm-Range-System ') === true, 'the asked key is trimmed and lower-cased');
ok(JSON.stringify(await mine(user('all@x.com', 2))) === '["core-chord-formula","finger-autopilot","rhythm-range-system"]', 'my_products lists every product owned');
ok(await owns(user('club@x.com', 3), 'core-chord-formula') === false, 'a club member who bought nothing owns no product');
ok(JSON.stringify(await mine(user('club@x.com', 3))) === '[]', 'my_products is empty for them');
ok(await owns(user('stranger@x.com', 4), 'core-chord-formula') === false, 'an email not on the buyer list owns nothing');
ok(JSON.stringify(await mine(user('stranger@x.com', 4))) === '[]', 'my_products is empty for them too');
ok(await owns({ role: 'authenticated', email: 'all@x.com' }, 'finger-autopilot') === false, 'no signed-in user id: owns nothing');
ok(await owns(user('all@x.com', 2), null) === false, 'no product asked: false');
for (const f of [`select public.owns_product('core-chord-formula')`, `select public.my_products()`]) {
  err = null; try { await as({ role: 'anon' }, f); } catch (x) { err = x.message; }
  ok(!!err, 'signed out cannot call ' + f.slice(14), err);
}
const peek = await as(user('ccf@x.com', 1), `select email, product_keys from public.access order by email`);
ok(peek.length === 1 && peek[0].email === 'ccf@x.com', 'a player still reads only their own row', JSON.stringify(peek));

// ---- 011: Core Chord Formula comes with the Club, while they are members
await db.exec(`insert into public.access(email, stage, updated_at, club_until, club_status, product_keys) values
  ('left@x.com', 'Buyer', now(), now() - interval '1 minute', 'cancelled', '{finger-autopilot}'),
  ('leftbought@x.com', 'Buyer', now(), now() - interval '1 day', 'cancelled', '{core-chord-formula}'),
  ('clubbump@x.com', 'Buyer', now(), now() + interval '1 day', 'cancelled', '{finger-autopilot}'),
  ('clubbought@x.com', 'Buyer', now(), now() + interval '1 day', 'trial', '{core-chord-formula,finger-autopilot}')`);
const rows = async () => JSON.stringify(await q(`select * from public.access order by email`));
const rows0 = await rows();
await db.exec(readFileSync(join(SQL, '011-club-core-chord-formula.sql'), 'utf8'));
await db.exec(readFileSync(join(SQL, '011-club-core-chord-formula.sql'), 'utf8')); // safe to run again
ok(await rows() === rows0, '011 changes no row');
const J = async c => JSON.stringify(await mine(c));
ok(await owns(user('club@x.com', 3), 'core-chord-formula') === true, '011: a club member who bought nothing has Core Chord Formula');
ok(await J(user('club@x.com', 3)) === '["core-chord-formula"]', '... and my_products lists it');
ok(await owns(user('club@x.com', 3), 'finger-autopilot') === false && await owns(user('club@x.com', 3), 'rhythm-range-system') === false, '... and nothing else');
ok(await J(user('clubbump@x.com', 5)) === '["finger-autopilot","core-chord-formula"]', 'a member keeps what they bought beside it (cancelled, still inside the time paid for)');
ok(await J(user('clubbought@x.com', 6)) === '["core-chord-formula","finger-autopilot"]', 'a member who bought it has it once, not twice');
ok(await owns(user('left@x.com', 7), 'core-chord-formula') === false && await J(user('left@x.com', 7)) === '["finger-autopilot"]', 'after the Club ends it goes, and what they bought stays');
ok(await owns(user('leftbought@x.com', 8), 'core-chord-formula') === true && await J(user('leftbought@x.com', 8)) === '["core-chord-formula"]', 'a buyer keeps it after leaving the Club');
ok(await owns(user('ccf@x.com', 1), 'core-chord-formula') === true && await J(user('ccf@x.com', 1)) === '["core-chord-formula"]', 'a buyer who was never in the Club: as before');
ok(await owns(user('all@x.com', 2), 'finger-autopilot') === true && await owns(user('stranger@x.com', 4), 'core-chord-formula') === false, 'a bump buyer and a stranger: as before');
ok(await owns(user('club@x.com', 3), null) === false && await owns({ role: 'authenticated', email: 'club@x.com' }, 'core-chord-formula') === false, 'no product, or no user id: false');
for (const f of [`select public.owns_product('core-chord-formula')`, `select public.my_products()`]) {
  err = null; try { await as({ role: 'anon' }, f); } catch (x) { err = x.message; }
  ok(!!err, '011: signed out still cannot call ' + f.slice(14), err);
}
await db.exec(readFileSync(join(SQL, '011-club-core-chord-formula-undo.sql'), 'utf8'));
ok(await owns(user('club@x.com', 3), 'core-chord-formula') === false && await J(user('club@x.com', 3)) === '[]' && await owns(user('ccf@x.com', 1), 'core-chord-formula') === true && await rows() === rows0, 'the undo puts it back as it was');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
