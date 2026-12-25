// C2 database test: runs 004 (lessons), 005 (printables), 006 (what a player owns) and 007 (the course shelves)
// in an in-memory Postgres (PGlite) with stand-ins for Supabase's auth and storage schemas, then checks that
// a product's lessons, player address and files open only for the players who own that product, and that the
// club library (its levels, its free taster, who may play) behaves exactly as before.
//   cd tests/sql && npm i && node c2-course-shelves.test.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url'; import { dirname, join } from 'node:path';
const HERE = dirname(fileURLToPath(import.meta.url)), SQL = join(HERE, '..', '..', 'docs', 'sql');
const db = new PGlite();
const q = async (s, p) => (await db.query(s, p)).rows;
let fails = 0; const ok = (c, m, extra = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (extra ? '  ' + extra : '')); if (!c) fails++; };
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create table auth.users(id uuid primary key);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(auth.jwt()->>'role','anon') $$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create table public.access(email text primary key, club_until timestamptz, club_status text);
alter table public.access enable row level security;
create policy "own row" on public.access for select to authenticated using (email = lower(auth.jwt()->>'email'));
grant select on public.access to authenticated;
create function public.is_buyer() returns boolean language sql stable security definer as $$ select exists(select 1 from public.access a where a.email = lower(auth.jwt()->>'email')) $$;
grant execute on function public.is_buyer() to authenticated;
create schema private; create table private.app_secrets(name text primary key, value bytea not null);
create table public.practice_log(id uuid primary key, kind text, constraint practice_log_kind_ok check (kind in ('timer')));
grant usage on schema public to anon, authenticated, service_role;
create schema storage;
create table storage.buckets(id text primary key, name text, public boolean);
create table storage.objects(id serial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant select on storage.objects to anon, authenticated;
`);
for (const f of ['004-fl-lessons.sql', '005-fp-printables.sql', '006-c0-products-owned.sql', '006-fd-founders.sql', '007-c2-course-shelves.sql']) await db.exec(readFileSync(join(SQL, f), 'utf8'));
await db.exec(readFileSync(join(SQL, '007-c2-course-shelves.sql'), 'utf8')); // safe to run again

// ---- club cards from the real fixture (as the job sends them), plus the course cards: the real structure, placeholder words
const v = x => Array.isArray(x) ? x.map(i => i && typeof i === 'object' ? (i.value ?? i.name) : i) : (x && typeof x === 'object' ? (x.value ?? x.name ?? null) : x);
const club = JSON.parse(readFileSync(join(HERE, 'lesson-cards-fixture.json'), 'utf8')).results.filter(r => v(r.Brand) === 'LEA112').map(r => ({
  id: r.id, order: r.Order, title: r['Lesson title'], exercises: r.Exercises, seconds: r['Length (seconds)'], summary: r['What it teaches'],
  chords: r.Chords, skill_level: v(r['Skill level']), app_tools: v(r['App tools']) || [], practice_tool: v(r['Practice tool']),
  practice_setting: r['Practice setting'], practice_bpm: r['Practice tempo (bpm)'], book_pages: r['Book pages'], status: v(r.Status), video_id: r['Bunny video id'], link: r['Bunny link'], shelf: 'course' }));
const W = n => '<p>Words of lesson ' + n + '.</p><ul><li>one</li></ul>';
const M1 = 'Module 1: Your First Song (Days 1-2)', M2 = 'Module 2: Doubling Your Catalog (Days 3-7)', M3 = 'Module 3: The Unlock (Days 8-14)', M4 = 'Module 4: Performance Ready (Days 15-21)';
const ccf = 'core-chord-formula', fa = 'finger-autopilot', rrs = 'rhythm-range-system';
const pc = (id, product, module, order, title, seconds, extra = {}) => ({ id, product, module, order, title, seconds, status: seconds ? 'Hosted' : 'Card written', video_id: seconds ? 'cv-' + id : null, words: W(id), shelf: 'course', ...extra });
const product = [
  pc(74, ccf, 'Start Here', 1, 'Welcome: how this works', null),
  pc(75, ccf, M1, 2, 'Getting started with your pick', 92),
  pc(76, ccf, M1, 3, 'Your first two chords and your first two songs', 2648, { practice_tool: 'chords', practice_setting: 'G and D chord shapes' }),
  pc(77, ccf, M2, 4, 'The C chord', 2328),
  pc(78, ccf, M2, 5, 'Two more songs and your module recap', 1521),
  pc(79, ccf, M2, 6, 'Wrap-up', 49),
  pc(80, ccf, M3, 7, 'The E minor chord and three more songs', 2733),
  pc(81, ccf, M4, 8, 'Common mistakes and how to fix them', 1333),
  pc(82, ccf, M4, 9, 'How to learn any song on your own', 856),
  pc(83, ccf, 'Bonus Vault', 10, 'Your bonus downloads', null, { words: null,
    downloads: ['printables/core-chord-formula/campfire-ready-checklist.pdf', 'printables/core-chord-formula/daily-practice-tracker.pdf', 'core-chord-formula/song-library-catalog.pdf',
      'printables/finger-autopilot/not-mine.pdf', 'printables/core-chord-formula/../g4-s1/p5-6.pdf', 'printables/core-chord-formula/not a pdf.txt'],
    links: [{ title: 'Getting-Started Sheet and E Minor Lesson', url: 'https://offers.leanguitarist.com/free/first/' }, { title: 'bad', url: 'javascript:alert(1)' }, { title: 'plain http', url: 'http://x.example/a' }] }),
  pc(84, fa, fa === 'x' ? '' : 'Finger Autopilot', 1, 'Finger Autopilot', 1056),
  pc(85, rrs, 'Rhythm Range System', 1, 'Rhythm Range System', 2545),
];
const clubOnly = (await q(`select public.lessons_sync($1::jsonb) as r`, [JSON.stringify(club)]))[0].r;
const clubBefore = await q(`select id, position, level, free, published, shelf from public.lessons order by id`);
const res = (await q(`select public.lessons_sync($1::jsonb) as r`, [JSON.stringify(club.concat(product))]))[0].r;
console.log('sync:', JSON.stringify(res));

// ---- the copy: club unchanged, product published by its rules
const clubAfter = await q(`select id, position, level, free, published, shelf from public.lessons where product is null order by id`);
ok(JSON.stringify(clubBefore) === JSON.stringify(clubAfter), 'adding the course cards changes no club lesson: same positions, levels, free taster, published');
ok(res.free === clubOnly.free, 'the free taster is still the first club lesson', String(res.free));
ok(res.published === clubOnly.published + 12 && res.product_published === 12, 'all 12 product cards are published: 8 videos, the welcome words, the vault and the two bumps', `${res.published} vs ${clubOnly.published}+12`);
const pl = await q(`select id, product, module, position, level, free, published, vault, seconds from public.lessons where product is not null order by id`);
ok(pl.length === 12, 'all 12 product cards are stored', String(pl.length));
ok(pl.filter(l => l.product === ccf && l.published).map(l => l.position).join() === '1,2,3,4,5,6,7,8,9,10', 'the course lessons are numbered 1 to 10 inside the course');
ok(pl.filter(l => l.product === fa).map(l => l.position).join() === '1' && pl.filter(l => l.product === rrs).map(l => l.position).join() === '1', 'each bump is its own shelf: lesson 1');
ok(pl.every(l => l.level === null && l.free === false), 'a product lesson has no level and is never the free taster');
ok(pl.filter(l => l.vault).length === 1 && pl.find(l => l.vault).id === 83, 'the Bonus Vault card is marked as the vault');
ok((await q(`select shelf from public.lessons where product is not null group by shelf`)).map(r => r.shelf).join() === 'product', 'product lessons are on the shelf "product" (an older app shows none of them)');
const vault = (await q(`select downloads, links from public.lessons where id = 83`))[0];
ok(JSON.stringify(vault.downloads) === JSON.stringify(['core-chord-formula/campfire-ready-checklist.pdf', 'core-chord-formula/daily-practice-tracker.pdf', 'core-chord-formula/song-library-catalog.pdf']),
  'the vault keeps only pdfs inside its own product folder (the leading printables/ dropped; other folders, ".." and non-pdf refused)', JSON.stringify(vault.downloads));
ok(vault.links.length === 1 && vault.links[0].title === 'Getting-Started Sheet and E Minor Lesson' && vault.links[0].url === 'https://offers.leanguitarist.com/free/first/', 'only an https link with a title is kept', JSON.stringify(vault.links));

// publish rules for odd cards
const odd = async (card, why, expectPublished) => {
  const rows = club.concat(product.filter(c => c.id !== card.id), [card]);
  await q(`select public.lessons_sync($1::jsonb)`, [JSON.stringify(rows)]);
  const r = (await q(`select published from public.lessons where id = $1`, [card.id]))[0];
  ok(r.published === expectPublished, why);
};
await odd(pc(74, ccf, 'Start Here', 1, 'Welcome: how this works', null, { words: null }), 'a card with no video and no words is not published', false);
await odd(pc(74, ccf, 'Start Here', 1, 'Welcome: how this works', null, { words: '<p>x</p><script>alert(1)</script>' }), 'words with a script are dropped, so a words-only card with them is not published', false);
await odd(pc(75, ccf, M1, 2, 'Getting started with your pick', 92, { words: '<p>ok</p><iframe src="https://x"></iframe>' }), 'a video card with unsafe words is still published (without the words)', true);
ok((await q(`select words from public.lessons where id = 75`))[0].words === null, '... and its words are not stored');
await odd(pc(75, ccf, M1, 2, 'Getting started with your pick', 92, { status: 'Card written' }), 'a card with a video that is not Hosted is not published', false);
await odd(pc(83, ccf, 'Bonus Vault', 10, 'Your bonus downloads', null, { words: null, downloads: [], links: [] }), 'a vault with no files and no links is not published', false);
let e = null; try { await q(`select public.lessons_sync($1::jsonb)`, [JSON.stringify(club.concat([pc(74, 'Core Chord Formula', 'x', 1, 't', null)]))]); } catch (x) { e = x.message; }
ok(!!e, 'a product key that is not lower case with dashes is refused', e);
await q(`select public.lessons_sync($1::jsonb)`, [JSON.stringify(club.concat(product))]); // back to the full set
const upd = (await q(`select updated_at from public.lessons where id = 77`))[0].updated_at;
await q(`select public.lessons_sync($1::jsonb)`, [JSON.stringify(club.concat(product))]);
ok(String((await q(`select updated_at from public.lessons where id = 77`))[0].updated_at) === String(upd), 'copying the same cards again changes nothing');
await q(`select public.lessons_sync($1::jsonb)`, [JSON.stringify(club.concat(product.filter(c => c.id !== 85)))]);
ok((await q(`select published from public.lessons where id = 85`))[0].published === false, 'a card gone from Baserow is unpublished, its row kept for progress');
await q(`select public.lessons_sync($1::jsonb)`, [JSON.stringify(club.concat(product))]);
ok(JSON.stringify(await q(`select check_ok from (select public.c2_downloads_ok('core-chord-formula', '{core-chord-formula/a.pdf}') check_ok) x`)) === '[{"check_ok":true}]', 'c2_downloads_ok accepts a file in its folder');
e = null; try { await q(`update public.lessons set downloads = '{x/a.pdf}' where id = 83`); } catch (x) { e = x.message; }
ok(!!e, 'the database refuses a vault file outside its product folder', e);
e = null; try { await q(`update public.lessons set words = '<img src=x onerror=alert(1)>' where id = 75`); } catch (x) { e = x.message; }
ok(!!e, 'the database refuses unsafe words', e);

// ---- who sees what
const U = n => '00000000-0000-0000-0000-00000000000' + n;
await db.exec(`insert into auth.users values ('${U(1)}'),('${U(2)}'),('${U(3)}'),('${U(4)}'),('${U(5)}'),('${U(6)}'),('${U(7)}'),('${U(8)}');
 insert into public.access (email, club_until, club_status, product_keys) values
   ('ccf@x.com', null, null, '{core-chord-formula}'),
   ('ccfclub@x.com', now() + interval '30 days', 'active', '{core-chord-formula}'),
   ('fa@x.com', null, null, '{finger-autopilot}'),
   ('all@x.com', null, null, '{core-chord-formula,finger-autopilot,rhythm-range-system}'),
   ('club@x.com', now() + interval '30 days', 'active', '{}'),
   ('plain@x.com', null, null, '{}'),
   ('lapsed@x.com', now() - interval '1 day', 'cancelled', '{core-chord-formula}'),
   ('granted@x.com', null, null, '{}');
 update public.access set library_granted = true where email = 'granted@x.com';`);
const as = async (claims, s, p) => { await db.exec(`set role ${claims.role || 'anon'}`); await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]); try { return (await db.query(s, p)).rows; } finally { await db.exec('reset role'); } };
const who = (email, n) => ({ role: 'authenticated', sub: U(n), email });
const ccfOwner = who('ccf@x.com', 1), ccfClub = who('ccfclub@x.com', 2), faOwner = who('fa@x.com', 3), allOwner = who('all@x.com', 4), clubMember = who('club@x.com', 5), plain = who('plain@x.com', 6), lapsedOwner = who('lapsed@x.com', 7), granted = who('granted@x.com', 8), stranger = who('nobody@x.com', 9);
const ids = async c => (await as(c, `select id from public.lessons where product is not null order by id`)).map(r => r.id);
ok(JSON.stringify(await ids(ccfOwner)) === '[74,75,76,77,78,79,80,81,82,83]', 'a Core Chord Formula owner reads its 10 lessons and not the bumps');
ok(JSON.stringify(await ids(faOwner)) === '[84]', 'a Finger Autopilot owner reads only that bump');
ok(JSON.stringify(await ids(allOwner)) === '[74,75,76,77,78,79,80,81,82,83,84,85]', 'an owner of all three reads all 12');
ok(JSON.stringify(await ids(lapsedOwner)) === '[74,75,76,77,78,79,80,81,82,83]', 'ownership does not depend on the club: a lapsed club member who owns the course still reads it');
for (const [c, n] of [[clubMember, 'a club member who owns nothing'], [plain, 'a buyer who owns nothing'], [stranger, 'a signed-in account not on the buyer list']]) ok((await ids(c)).length === 0, n + ' reads no product lesson');
ok((await as({ role: 'anon' }, `select id from public.lessons where product is not null`)).length === 0, 'signed out reads no product lesson');
ok((await as({ role: 'anon' }, `select id, product from public.lessons`)).every(r => r.product === null), 'signed out sees only club rows (and no product key)');
let err = null; try { await as({ role: 'anon' }, `select module from public.lessons limit 1`); } catch (x) { err = x.message; } ok(!!err, 'signed out cannot read the module, words or files columns', err);
ok((await as(plain, `select id from public.lessons where product is null and published`)).length === clubOnly.published, 'the club rows read exactly as before');
ok((await as(ccfOwner, `select words from public.lessons where id = 75`))[0].words.includes('Words of lesson 75'), 'an owner reads the lesson words');
ok((await as(plain, `select words from public.lessons where id = 75`)).length === 0, 'a non-owner reads no words');
err = null; try { await as(ccfOwner, `select video_id from private.lesson_videos`); } catch (x) { err = x.message; } ok(!!err, 'even an owner cannot read video ids', err);

// ---- the player address
const play = async (c, id) => (await as(c, `select public.lesson_play($1) as r`, [id]))[0].r;
let p = await play(ccfOwner, 77); ok(!p.ok && p.reason === 'unavailable', 'no address while the library does not enforce the token (an owner too)', JSON.stringify(p));
await db.exec(`update private.bunny_libraries set token_on = true where library_id in ('825533','825510')`);
await db.exec(`insert into private.app_secrets values ('bunny_embed_token_key', convert_to('test-key-123','UTF8'))`);
p = await play(ccfOwner, 77); ok(p.ok && p.signed && /^https:\/\/iframe\.mediadelivery\.net\/embed\/825533\/cv-77\?token=[0-9a-f]{64}&expires=\d+$/.test(p.url), 'a course owner gets a signed address for a course lesson', p.url);
p = await play(ccfClub, 77); ok(p.ok, 'an owner who is also in the club gets it too');
p = await play(lapsedOwner, 77); ok(p.ok, 'a lapsed club member who owns the course gets it');
p = await play(clubMember, 77); ok(!p.ok && p.reason === 'product', 'a club member who does not own the course is refused: product', JSON.stringify(p));
p = await play(plain, 77); ok(!p.ok && p.reason === 'product', 'a buyer who owns nothing is refused: product', JSON.stringify(p));
p = await play(faOwner, 77); ok(!p.ok && p.reason === 'product', 'a Finger Autopilot owner is refused the course lessons', JSON.stringify(p));
p = await play(faOwner, 84); ok(p.ok && /cv-84/.test(p.url), 'a Finger Autopilot owner plays its bump');
p = await play(ccfOwner, 84); ok(!p.ok && p.reason === 'product', 'a course owner is refused the bump she did not buy', JSON.stringify(p));
p = await play(ccfOwner, 74); ok(!p.ok && p.reason === 'missing', 'the welcome text has no video: missing');
p = await play(stranger, 77); ok(!p.ok && p.reason === 'notbuyer', 'an account not on the buyer list: notbuyer', JSON.stringify(p));
p = await play({ role: 'authenticated' }, 77); ok(!p.ok && p.reason === 'signin', 'no sign-in: signin', JSON.stringify(p));
err = null; try { await as({ role: 'anon' }, `select public.lesson_play(77)`); } catch (x) { err = x.message; } ok(!!err, 'signed out cannot call lesson_play', err);
// the club rule is untouched
const freeId = res.free, otherClub = (await q(`select id from public.lessons where product is null and published and not free order by id limit 1`))[0].id;
p = await play(plain, freeId); ok(p.ok, 'club: a plain buyer still plays the free taster');
p = await play(plain, otherClub); ok(!p.ok && p.reason === 'club', 'club: a plain buyer is still refused a club lesson: club', JSON.stringify(p));
p = await play(clubMember, otherClub); ok(p.ok, 'club: a member still plays a club lesson');
p = await play(ccfOwner, otherClub); ok(!p.ok && p.reason === 'club', 'club: owning the course does not open the club library', JSON.stringify(p));
p = await play(lapsedOwner, otherClub); ok(!p.ok && p.reason === 'club', 'club: a lapsed member is still refused', JSON.stringify(p));
p = await play(granted, otherClub); ok(p.ok, 'club: a library opened by hand still plays a club lesson');
p = await play(granted, 77); ok(!p.ok && p.reason === 'product', 'a library opened by hand does not open a course lesson', JSON.stringify(p));

// ---- the files
await q(`insert into storage.objects (bucket_id, name) values
  ('printables','core-chord-formula/campfire-ready-checklist.pdf'), ('printables','core-chord-formula/daily-practice-tracker.pdf'), ('printables','core-chord-formula/song-library-catalog.pdf'),
  ('printables','core-chord-formula/printable-chord-chart.pdf'), ('printables','finger-autopilot/secret.pdf'), ('printables','g4-s1/p5-6.pdf'), ('printables','stages/stage-1.pdf'), ('printables','core-chord-formula/../g4-s1/p5-6.pdf')`);
const files = async c => (await as(c, `select name from storage.objects where bucket_id = 'printables' order by name`)).map(r => r.name);
ok(JSON.stringify(await files(ccfOwner)) === JSON.stringify(['core-chord-formula/campfire-ready-checklist.pdf', 'core-chord-formula/daily-practice-tracker.pdf', 'core-chord-formula/song-library-catalog.pdf']), 'an owner reads the files the Bonus Vault lists, and no others (an unlisted file in the folder, another product\'s folder and a ".." name are refused)', JSON.stringify(await files(ccfOwner)));
ok((await files(plain)).length === 0 && (await files(faOwner)).length === 0 && (await files(stranger)).length === 0, 'a buyer who owns nothing, a bump owner and a stranger read no course file');
ok(JSON.stringify(await files(clubMember)) === JSON.stringify(['g4-s1/p5-6.pdf', 'stages/stage-1.pdf']), 'a club member who owns nothing still reads the club files only', JSON.stringify(await files(clubMember)));
ok(JSON.stringify(await files(granted)) === JSON.stringify(['g4-s1/p5-6.pdf', 'stages/stage-1.pdf']), 'a library opened by hand still reads the club files only, not a course file', JSON.stringify(await files(granted)));
ok(JSON.stringify(await files(ccfClub)) === JSON.stringify(['core-chord-formula/campfire-ready-checklist.pdf', 'core-chord-formula/daily-practice-tracker.pdf', 'core-chord-formula/song-library-catalog.pdf', 'g4-s1/p5-6.pdf', 'stages/stage-1.pdf']), 'an owner who is also in the club reads the course files through ownership and the club files through the club', JSON.stringify(await files(ccfClub)));
ok((await as({ role: 'anon' }, `select name from storage.objects`)).length === 0, 'signed out reads no file');
await q(`update public.lessons set published = false where id = 83`);
ok((await files(ccfOwner)).length === 0, 'files of a lesson that is not published open for nobody');
await q(`update public.lessons set published = true where id = 83`);

// ---- progress for a course lesson: it ticks at 90% from two devices and keeps the club rules
const save = async (c, id, seen, mark) => (await as(c, `select public.lesson_progress_save($1, $2, 10, $3, 0) as r`, [id, seen, mark]))[0].r;
const need = Math.ceil(0.9 * 49); // lesson 79 is 49 seconds
const hexRange = (a, b) => { const bits = new Array(Math.ceil(b / 4)).fill(0); for (let i = a; i < b; i++) bits[i >> 2] |= 1 << (i & 3); return bits.map(x => x.toString(16)).join(''); };
let s1 = await save(ccfOwner, 79, hexRange(0, 24), null); ok(!s1.done_at, 'half of a course lesson watched is not done');
let s2 = await save(ccfOwner, 79, hexRange(24, need + 1), null); ok(!!s2.done_at, 'the rest of it from a second device ticks it at 90%', JSON.stringify(s2));
ok((await as(ccfOwner, `select count(*)::int n from public.lesson_progress where lesson_id = 79 and done_at is not null`))[0].n === 1, 'the tick is in the account, so it shows on every device');
ok((await as(allOwner, `select count(*)::int n from public.lesson_progress`))[0].n === 0, 'another player reads none of it');

// ---- 011: the course's lessons, videos and files open for a club member, and close when the Club ends
await db.exec(`update public.access set founder = true where email = 'plain@x.com'`);
await db.exec(readFileSync(join(SQL, '011-club-core-chord-formula.sql'), 'utf8'));
const COURSE = '[74,75,76,77,78,79,80,81,82,83]', COURSE_FILES = await files(ccfOwner);
ok(JSON.stringify(await ids(clubMember)) === COURSE, '011: a club member who bought nothing reads the 10 course lessons and no bump', JSON.stringify(await ids(clubMember)));
p = await play(clubMember, 77); ok(p.ok && /cv-77/.test(p.url), '011: ... plays a course lesson', JSON.stringify(p));
p = await play(clubMember, 84); ok(!p.ok && p.reason === 'product', '011: ... and is refused a bump', JSON.stringify(p));
ok(COURSE_FILES.length === 3 && JSON.stringify(await files(clubMember)) === JSON.stringify([...COURSE_FILES, 'g4-s1/p5-6.pdf', 'stages/stage-1.pdf']), '011: ... and reads the course files beside the club files', JSON.stringify(await files(clubMember)));
for (const [c, n] of [[plain, 'a founder with no Club and no course'], [granted, 'a library opened by hand']]) {
  p = await play(c, 77); ok(!p.ok && p.reason === 'product' && (await ids(c)).length === 0 && !(await files(c)).some(f => f.startsWith('core-chord-formula/')), '011: ' + n + ' does not get the course', JSON.stringify(p));
}
p = await play(lapsedOwner, 77); ok(p.ok, '011: a buyer who left the Club still plays the course');
await db.exec(`update public.access set club_until = now() - interval '1 minute', club_status = 'cancelled' where email = 'club@x.com'`);
p = await play(clubMember, 77); ok(!p.ok && p.reason === 'product' && (await ids(clubMember)).length === 0 && (await files(clubMember)).length === 0, '011: when the Club ends the lessons, videos and files close', JSON.stringify(p));

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED'); process.exit(fails ? 1 : 0);
