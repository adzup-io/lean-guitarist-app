// F15 database test: runs docs/sql/003-f3-practice-log.sql, 006-f14-milestones.sql and 010-f15-weekly-board.sql in
// an in-memory Postgres (PGlite) with stand-ins for Supabase's auth schema, the buyer list and reminders, then checks
// the board: only joined players, under their chosen name; leaving takes a player off at once; at most 2 hours a day
// count; days practised; each player's own Monday to Sunday; ranking; the top 20 plus the caller's own place; and that
// a player cannot read another player's settings, practice rows or email.
//   cd tests/sql && npm i && node f15-board.test.mjs

import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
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
alter table public.access enable row level security;
create policy "access: own row" on public.access for select to authenticated using (email = lower((select auth.jwt()) ->> 'email'));
grant select on public.access to authenticated;
create table public.reminders(user_id uuid primary key, time_zone text not null default 'UTC');
grant usage on schema public to anon, authenticated, service_role;
`);
await db.exec(readFileSync(join(ROOT, 'docs', 'sql', '003-f3-practice-log.sql'), 'utf8'));
await db.exec(readFileSync(join(ROOT, 'docs', 'sql', '006-f14-milestones.sql'), 'utf8'));
const f15 = readFileSync(join(ROOT, 'docs', 'sql', '010-f15-weekly-board.sql'), 'utf8');
await db.exec(f15);
await db.exec(f15);
ok(true, 'the SQL runs, and runs again without harm');

const as = async (claims, s, p) => { await db.exec(`set role ${claims.role || 'anon'}`); await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]); try { return (await db.query(s, p)).rows; } finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claims', '', false)`); } };
const tryAs = async (claims, s, p) => { try { await as(claims, s, p); return null; } catch (x) { return x.message; } };
const U = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const P = n => ({ role: 'authenticated', sub: U(n), email: `p${n}@x.com` });
const anon = { role: 'anon' };
// players 1 to 3 are the three test players of the "done means" test; 4 left the buyer list; 9 never bought
const people = [[1, 'anna smith'], [2, 'Ben'], [3, 'Cara'], [4, 'Dan'], [5, null], [9, null]];
for (const [n, first] of people) {
  await db.query(`insert into auth.users values ($1, $2)`, [U(n), `p${n}@x.com`]);
  if (n !== 9) await db.query(`insert into public.access values ($1, $2)`, [`p${n}@x.com`, first]);
}
const monday = async tz => (await db.query(`select date_trunc('week', (now() at time zone $1))::date::text as d`, [tz])).rows[0].d;
const addDays = (d, n) => { const p = d.split('-').map(Number); return new Date(Date.UTC(p[0], p[1] - 1, p[2]) + n * 864e5).toISOString().slice(0, 10); };
let logN = 0;
const log = async (n, day, secs, kind = 'timer') => { logN++; await db.query(`insert into public.practice_log (id, user_id, day, kind, seconds, routine_day) values ($1, $2, $3, $4, $5, $6)`,
  ['00000000-0000-4000-8000-' + String(logN).padStart(12, '0'), U(n), day, kind, secs, kind === 'tick' ? 1 : null]); };
// the app's save: an upsert of the board fields only
const save = (c, f) => tryAs(c, `insert into public.player_settings (user_id, on_board, board_name_style, nickname, board_first, board_initial, time_zone)
  values ($1, $2, $3, $4, $5, $6, $7) on conflict (user_id) do update set user_id = excluded.user_id, on_board = excluded.on_board,
  board_name_style = excluded.board_name_style, nickname = excluded.nickname, board_first = excluded.board_first,
  board_initial = excluded.board_initial, time_zone = excluded.time_zone`,
  [c.sub, f.on, f.style || 'first', f.nick ?? null, f.first ?? null, f.initial ?? null, f.tz ?? 'UTC']);
const board = c => as(c, `select * from public.practice_board()`);
// a test player's name with its digits as letters (nm('Player100') is 'Playerbaa'), as names on the board are letters only
const nm = t => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase().replace(/\d/g, d => 'abcdefghij'[d]);

// ---------- this week's practice (UTC players) ----------
const mon = await monday('UTC');
const today = (await db.query(`select (now() at time zone 'UTC')::date::text as d`)).rows[0].d;
await log(1, mon, 1800); await log(1, mon, 1200);              // Anna: 50 min on Monday
await log(2, mon, 3 * 3600);                                   // Ben: 3 hours on Monday, only 2 count
await log(2, addDays(mon, -1), 3600);                          // ...and an hour last Sunday, not this week
await log(3, mon, 5 * 3600); await log(3, today, 3600);        // Cara: lots, but she never joins
await log(4, mon, 600);                                        // Dan: joined, then left the buyer list

// ---------- joining ----------
ok((await save(P(1), { on: true, style: 'first' })) === null, 'player 1 joins under first name only');
ok((await save(P(2), { on: true, style: 'nickname', nick: '  Strum   King ' })) === null, 'player 2 joins under a nickname');
ok((await save(P(4), { on: true })) === null, 'player 4 joins');
await db.query(`delete from public.access where email = 'p4@x.com'`);
let b = await board(P(1));
ok(b.length === 2 && b.map(r => r.name).join() === 'Strum King,Anna', 'the two joined players show under their chosen names, most minutes first', JSON.stringify(b.map(r => [r.name, r.minutes, r.days])));
ok(!b.some(r => r.name === 'Cara'), 'player 3, not joined, never shows', b.map(r => r.name).join());
ok(!b.some(r => r.name === 'Dan'), 'a joined player no longer on the buyer list is left off');
const ben = b.find(r => r.name === 'Strum King');
ok(ben && ben.minutes === 120 && ben.days === 1, 'over 2 hours in a day counts 2 hours (3 hours on Monday is 120 minutes), and last Sunday is not this week', JSON.stringify(ben));
const anna = b.find(r => r.name === 'Anna');
ok(anna && anna.minutes === 50 && anna.days === 1 && anna.me === true && anna.place === 2, "two runs on one day add up (50 minutes, 1 day), and the caller's own row is marked", JSON.stringify(anna));
ok(b.every(r => r.players === 2), 'each row says how many are on the board');
ok(JSON.stringify(Object.keys(b[0]).sort()) === JSON.stringify(['days', 'me', 'minutes', 'name', 'place', 'players']), 'the board gives only place, name, minutes, days, me and players: no email, account number or points', Object.keys(b[0]).join());
ok((await board(P(3))).length === 2, 'a player who has not joined still sees the board, without being on it');

// ---------- name styles ----------
ok((await save(P(1), { on: true, style: 'initial', initial: 's' })) === null && (await board(P(2))).some(r => r.name === 'Anna S.'), 'first name and initial shows "Anna S." (the letter kept as a capital)');
await db.query(`insert into auth.users values ($1, 'p5@x.com') on conflict do nothing`, [U(5)]);
ok(/first name/.test(await save(P(5), { on: true, style: 'first', first: 'Sh1t' }) || ''), 'a typed first name on the word list is refused');
ok((await save(P(5), { on: true, style: 'first', first: 'Eve' })) === null && (await board(P(1))).some(r => r.name === 'Eve' && r.minutes === 0), 'a player with no first name on record shows under the one they typed, with 0 minutes until they practise');

// ---------- the word list and the checks on every write ----------
ok(/nickname/.test(await save(P(2), { on: true, style: 'nickname', nick: 'F4ck Off' }) || ''), 'a rude nickname is refused, look-alike digits too');
ok(/nickname/.test(await save(P(2), { on: true, style: 'nickname', nick: 'Admin' }) || ''), 'a staff name is refused');
ok(/nickname/.test(await save(P(2), { on: true, style: 'nickname', nick: 'rock_star' }) || ''), 'a nickname with other characters is refused');
ok(/nickname/.test(await save(P(2), { on: true, style: 'nickname', nick: null }) || ''), 'joining under a nickname needs a nickname');
ok((await save(P(2), { on: true, style: 'nickname', nick: 'Bassist Ben' })) === null, 'an ordinary nickname with a short word inside it ("Bassist") is kept');
const ok20 = [['ass', false], ['Classy', true], ['Therapist Tom', true], ['Nigel', true], ['Bob', true], ['Shiiit', false], ['Joakim', false]];
const got = [];
for (const [n, want] of ok20) got.push((await db.query(`select public.board_name_ok($1) as v`, [n])).rows[0].v === want);
ok(got.every(Boolean), 'board_name_ok refuses ass, Shiiit and Joakim, and keeps Classy, Therapist Tom, Nigel and Bob');
// the database and the app give the same answer for every real first name, and for names built around one
{ const { createRequire } = await import('node:module');
  globalThis.window ??= { addEventListener() {} }; globalThis.document ??= { addEventListener() {} };
  const B = createRequire(import.meta.url)('../../js/board.js');
  const names = [...B.BD_BLOCK.real, 'Dick', 'Ho', 'Harshit Kumar', 'Anne-Akshita', 'Nazir 7', 'Kikuko', 'Nikki Kay', 'Mikko K', 'Ho-Jin', 'Zoë', 'Jürgen', 'ŽOFIA', 'Nazi Nazir', 'Harshit Shit', 'Sh Harshit it', 'My Dick', 'Nazi', 'sh1t', 'f4ck', 'K K K', 'F-u-c-k', "Sh'it", 'Dick-Head', 'Fück', 'SHÍT', 'D-ick', 'Big-Dick', 'Fat-Ass', "Big'Cock"];
  const diff = [], refused = [];
  for (const n of names) { const v = (await db.query(`select public.board_name_ok($1) as v`, [n])).rows[0].v; if (v !== B.bdNameOk(n)) diff.push(n); if (!v) refused.push(n); }
  ok(diff.length === 0 && refused.join() === 'Nazi Nazir,Harshit Shit,Sh Harshit it,My Dick,Nazi,sh1t,f4ck,K K K,F-u-c-k,Sh\'it,Dick-Head,Fück,SHÍT,D-ick,Big-Dick,Fat-Ass,Big\'Cock', 'real first names that hold a listed word (Harshit, Nazir, Dick) are kept, rude names around them are not, the same in the app and the database', JSON.stringify({ diff, refused })); }
ok((await save(P(1), { on: true, style: 'initial', initial: 's', tz: 'Not/AZone' })) === null &&
  (await db.query(`select time_zone from public.player_settings where user_id = $1`, [U(1)])).rows[0].time_zone === null, 'an unknown time zone is not kept (the board uses UTC)');

// ---------- F14's own save still works and leaves the board fields alone ----------
ok((await tryAs(P(2), `insert into public.player_settings (user_id, weekly_goal_min, show_points) values ($1, 90, true)
  on conflict (user_id) do update set user_id = excluded.user_id, weekly_goal_min = excluded.weekly_goal_min, show_points = excluded.show_points`, [U(2)])) === null
  && (await as(P(2), `select on_board, nickname from public.player_settings`))[0].nickname === 'Bassist Ben', "F14's weekly goal save still works and keeps the board choice");

// ---------- leaving ----------
ok((await save(P(2), { on: false, style: 'nickname', nick: 'Bassist Ben' })) === null, 'player 2 leaves the board');
b = await board(P(1));
ok(!b.some(r => r.name === 'Bassist Ben'), 'leaving takes the player off the board at once', b.map(r => r.name).join());
ok((await board(P(2))).every(r => !r.me), "the player who left has no row of their own");

// ---------- each player's own Monday to Sunday ----------
const far = 'Pacific/Kiritimati', back = 'Pacific/Pago_Pago';   // 25 hours apart
for (const [n, tz] of [[6, far], [7, back]]) {
  await db.query(`insert into auth.users values ($1, $2)`, [U(n), `p${n}@x.com`]);
  await db.query(`insert into public.access values ($1, $2)`, [`p${n}@x.com`, nm('Tz' + n)]);
  const m = await monday(tz);
  await log(n, m, 600); await log(n, addDays(m, -1), 600);
  await save(P(n), { on: true, tz });
}
b = await board(P(6));
ok(b.find(r => r.name === nm('Tz6')).minutes === 10 && b.find(r => r.name === nm('Tz7')).minutes === 10, "each player's week is their own Monday to Sunday: the day before their own Monday is not counted", JSON.stringify(b.filter(r => /Tz/.test(r.name))));
await db.exec(`update public.player_settings set time_zone = null where user_id = '${U(7)}'; insert into public.reminders values ('${U(7)}', '${back}')`);
ok((await board(P(6))).find(r => r.name === nm('Tz7')).minutes === 10, "with no time zone saved, the reminder's time zone is used");

// ---------- ranking, days, top 20 and my own place ----------
await db.exec(`delete from public.player_settings`);
for (let n = 100; n < 125; n++) {
  await db.query(`insert into auth.users values ($1, $2)`, [U(n), `p${n}@x.com`]);
  await db.query(`insert into public.access values ($1, $2)`, [`p${n}@x.com`, nm('Player' + n)]);
  await log(n, mon, (130 - n) * 60);                                          // 30 down to 6 minutes
  await save(P(n), { on: true });
}
await log(101, today === mon ? mon : addDays(mon, 1), 0, 'tick');          // a plan tick is a practised day, no minutes
await log(102, today === mon ? mon : addDays(mon, 1), 30);                  // 30 seconds is not a practised day
b = await board(P(124));
ok(b.length === 21 && b.slice(0, 20).every(r => !r.me) && b[20].me && b[20].place === 25 && b[20].name === nm('Player124'), 'the top 20, then the caller in 25th place', `${b.length} rows; last ${JSON.stringify(b[20])}`);
ok(b[0].name === nm('Player100') && b[0].place === 1 && b[0].minutes === 30, 'the most minutes is first');
ok(b.every(r => r.players === 25), '25 players on the board');
const p101 = b.find(r => r.name === nm('Player101')), p102 = b.find(r => r.name === nm('Player102'));
ok(p101.days === (today === mon ? 1 : 2) && p102.days === 1, 'a plan tick makes a practised day; 30 seconds does not', JSON.stringify([p101, p102]));
ok(today === mon || (p101.minutes === p102.minutes && p101.place < p102.place), 'level on minutes, more days practised ranks higher', JSON.stringify([p101, p102]));
ok((await board(P(110))).length === 20, 'a caller inside the top 20 gets just the 20');
// level on minutes, more days ranks higher, on any day of the week: the two players use a time zone where
// today is not Monday (Kiritimati and Pago Pago are 25 hours apart, so one of them is always past Monday)
const localToday = async tz => (await db.query(`select (now() at time zone $1)::date::text as d`, [tz])).rows[0].d;
let tieTz = far; if (await localToday(far) === await monday(far)) tieTz = back;
const tieMon = await monday(tieTz);
for (const n of [130, 131]) {
  await db.query(`insert into auth.users values ($1, $2)`, [U(n), `p${n}@x.com`]);
  await db.query(`insert into public.access values ($1, $2)`, [`p${n}@x.com`, nm('Tie' + n)]);
  await log(n, tieMon, 600);
  await save(P(n), { on: true, tz: tieTz });
}
await log(130, addDays(tieMon, 1), 0, 'tick');
const t130 = (await board(P(130))).find(r => r.me), t131 = (await board(P(131))).find(r => r.me);
ok(t130 && t131 && t130.minutes === 10 && t131.minutes === 10 && t130.days === 2 && t131.days === 1 && t130.place < t131.place,
  'level on minutes, more days practised ranks higher', JSON.stringify([tieTz, t130, t131]));

// ---------- a first name on record that is not a name is never shown ----------
for (const [n, rec, typed] of [[140, 'jo@x.co', 'Joanne'], [141, 'ab12@mail.com', null], [142, 'shit', null], [143, '\tmary\tjane', null], [144, 'HARSHIT patel', null]]) {
  await db.query(`insert into auth.users values ($1, $2)`, [U(n), `p${n}@x.com`]);
  await db.query(`insert into public.access values ($1, $2)`, [`p${n}@x.com`, rec]);
  await log(n, mon, 300);
  await save(P(n), { on: true, first: typed });
}
b = await board(P(140));
const mary = (await board(P(143))).find(r => r.me);
const harshit = (await board(P(144))).find(r => r.me);
ok(harshit && harshit.name === 'Harshit', 'a record name that holds a listed word but is a real first name is shown', JSON.stringify(harshit));
ok(b.some(r => r.name === 'Joanne') && mary && mary.name === 'Mary' && !b.some(r => /@|ab12|^shit$|jane/i.test(r.name)) && b[0].players === 30,
  'an email or a rude word in the first-name field is never shown (the typed first name is used, or the player is left off); a tab between names counts as a space, as in the app', JSON.stringify(b.map(r => r.name)));

// ---------- who can read what ----------
ok((await board({ role: 'authenticated', sub: U(9), email: 'p9@x.com' })).length === 0, 'someone signed in but not on the buyer list gets no board');
ok(/permission denied/.test(await tryAs(anon, `select * from public.practice_board()`) || ''), 'signed out cannot call the board');
ok((await as(P(100), `select * from public.player_settings`)).length === 1, "a player reads only their own settings row");
ok((await as(P(100), `select * from public.practice_log where user_id <> $1`, [U(100)])).length === 0, "a player reads none of another player's practice rows");
const em = await as(P(100), `select email from public.access`);
ok(em.length === 1 && em[0].email === 'p100@x.com', "a player reads their own buyer-list row and no other player's email", JSON.stringify(em));
ok(/permission denied/.test(await tryAs(P(100), `select email from auth.users`) || ''), 'a player cannot read the accounts table');
ok((await tryAs(P(100), `insert into public.player_settings (user_id, on_board) values ($1, false) on conflict (user_id) do update set on_board = excluded.on_board`, [U(101)])) !== null
  && (await db.query(`select on_board from public.player_settings where user_id = $1`, [U(101)])).rows[0].on_board === true, "a player cannot switch another player's board setting");

console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
