-- C2: the Core Chord Formula course and its two order bumps inside the app
-- (docs/002-ccf-course-in-app.md, sections 3 and 4). Supabase project leanguitar, xoyatbnihfnbovnstewu.
-- Run once in the SQL editor, AFTER 006-c0-products-owned.sql (it uses owns_product()).
-- Safe to run again. It changes no row. The club library, its free taster, its levels, and who may
-- play a club lesson stay as they are after 006-fd-founders.sql: a club member, or a library opened
-- by hand (library_granted). A product lesson is separate from that.
--
-- A lesson now has a product (null = the club library). A product lesson is on the shelf "product",
-- is visible and playable only to the players who own that product (access.product_keys, written by
-- the buyer-list copy job), and never counts towards the club's levels or its free taster. Product
-- lessons and their files are refused by the database to everyone else, signed out or signed in.
--
--   lessons.product    the product key, lower case with dashes: core-chord-formula, finger-autopilot,
--                      rhythm-range-system (the same keys as access.product_keys)
--   lessons.module     the module's name on the card ("Module 2: Doubling Your Catalog (Days 3-7)")
--   lessons.vault      true for the Bonus Vault card (its files are in lessons.downloads)
--   lessons.words      the lesson's words, safe markup only (p, h3, ul, ol, li, strong, em, br, hr, a)
--   lessons.downloads  the private-storage files of a Bonus Vault card: "core-chord-formula/x.pdf"
--   lessons.links      outside links the vault shows: [{"title": "...", "url": "https://..."}]
--
-- Order of loading (Cliff's step): this file first, then Publish the changed n8n job
-- "LEA112 | App - lesson library from Baserow (every 30 min)". The job sends product cards only after
-- this file is in; run before it, the old lessons_sync would file them in the club library.

-- ---------------------------------------------------------------- columns
alter table public.lessons add column if not exists product text;
alter table public.lessons add column if not exists module text;
alter table public.lessons add column if not exists vault boolean not null default false;
alter table public.lessons add column if not exists words text;
alter table public.lessons add column if not exists downloads text[] not null default '{}';
alter table public.lessons add column if not exists links jsonb not null default '[]'::jsonb;

alter table public.lessons drop constraint if exists lessons_shelf_ok;
alter table public.lessons add constraint lessons_shelf_ok check (shelf in ('course','replay','training','product'));
-- a product lesson is exactly a lesson on the shelf "product", and its key is lower case with dashes
alter table public.lessons drop constraint if exists lessons_product_ok;
alter table public.lessons add constraint lessons_product_ok
  check ((shelf = 'product') = (product is not null) and (product is null or product ~ '^[a-z0-9]+(-[a-z0-9]+)*$'));
-- the words are markup the app draws as it is: nothing that runs
alter table public.lessons drop constraint if exists lessons_words_ok;
alter table public.lessons add constraint lessons_words_ok
  check (words is null or (length(words) <= 60000 and words !~* '<\s*(script|iframe|object|embed|style|link|meta|form|svg|img)' and words !~* '\son[a-z]+\s*=' and words !~* 'javascript:'));
-- every file of a vault card is a pdf inside its own product's folder (a check cannot hold a subquery, so a function)
create or replace function public.c2_downloads_ok(p_product text, p_files text[])
returns boolean language sql immutable set search_path = public as $$
  select coalesce(cardinality(p_files), 0) = 0
      or (p_product is not null and cardinality(p_files) <= 40
          and coalesce(bool_and(f ~ ('^' || p_product || '/[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$')), false))
    from unnest(coalesce(p_files, '{}'::text[])) as f;
$$;
alter table public.lessons drop constraint if exists lessons_downloads_ok;
alter table public.lessons add constraint lessons_downloads_ok check (public.c2_downloads_ok(product, downloads));
alter table public.lessons drop constraint if exists lessons_links_ok;
alter table public.lessons add constraint lessons_links_ok check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 20);

-- Reading: the club rows as before; a product row only for a player who owns its product.
-- Signed out reads club titles only (never a product row, never its key).
grant select (product) on public.lessons to anon;
grant select (product, module, vault, words, downloads, links) on public.lessons to authenticated;
drop policy if exists "lessons: read titles signed out" on public.lessons;
drop policy if exists "lessons: read published, buyers" on public.lessons;
create policy "lessons: read titles signed out" on public.lessons for select to anon
  using (published and product is null);
create policy "lessons: read published, buyers" on public.lessons for select to authenticated
  using (published and public.is_buyer() and (product is null or public.owns_product(product)));

-- ---------------------------------------------------------------- the copy from Baserow
-- p_rows as before, plus per card (all optional; a club card sends none of them):
--   product   the product key (null or missing = a club lesson)
--   module    the card's Module
--   words     the lesson's words, already reduced to safe markup by the job
--   downloads text array of storage paths, "core-chord-formula/x.pdf" (a leading "printables/" is dropped)
--   links     [{title, url}], https only
-- A club card is published as before: Hosted, with a video and a title, not held.
-- A product card is published when it has a title, is not held and either is Hosted with a video, or has no
-- video, is Hosted or "Card written", and has something to show: its words, or (the Bonus Vault) its files.
-- The club's position, levels and free taster are worked out over club lessons only; a product's
-- lessons are numbered 1, 2, 3 ... inside the product, in Order.
create or replace function public.lessons_sync(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  r jsonb; v_id integer; v_title text; v_vid text; v_pub boolean; v_hold text;
  v_seen integer[] := '{}'; n_pub integer := 0; v_lib text;
  v_product text; v_module text; v_words text; v_downloads text[]; v_links jsonb; v_vault boolean; v_status text;
  v_shelf text; v_has_content boolean;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'lessons_sync: p_rows must be an array'; end if;
  if jsonb_array_length(p_rows) < 10 then
    raise exception 'lessons_sync: only % lesson cards sent; expected 10 or more, so nothing was changed', jsonb_array_length(p_rows);
  end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_id := (r->>'id')::integer;
    if v_id is null then continue; end if;
    v_seen := v_seen || v_id;
    v_title := nullif(btrim(coalesce(r->>'title','')),'');
    v_vid := nullif(btrim(coalesce(r->>'video_id','')),'');
    v_status := coalesce(r->>'status','');
    v_hold := null;
    select h.reason into v_hold from private.lesson_holds h where h.lesson_id = v_id;
    if v_hold is null and lower(coalesce(r->>'songs','')) ~ 'knockin' then
      v_hold := 'names Knockin'' on Heaven''s Door: legal check first';
    end if;
    -- product fields
    v_product := lower(nullif(btrim(coalesce(r->>'product','')), ''));
    if v_product is not null and v_product !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
      raise exception 'lessons_sync: card % has a product key that is not lower case with dashes: %', v_id, v_product;
    end if;
    v_module := nullif(btrim(coalesce(r->>'module','')), '');
    v_vault := v_product is not null and (coalesce((r->>'vault')::boolean, false) or lower(coalesce(v_module,'')) = 'bonus vault');
    v_words := case when v_product is not null then nullif(btrim(coalesce(r->>'words','')), '') end;
    if v_words is not null and (length(v_words) > 60000 or v_words ~* '<\s*(script|iframe|object|embed|style|link|meta|form|svg|img)' or v_words ~* '\son[a-z]+\s*=' or v_words ~* 'javascript:') then
      v_words := null; -- never stored unsafe; the lesson then shows no words
    end if;
    v_downloads := '{}';
    if v_product is not null and jsonb_typeof(r->'downloads') = 'array' then
      select coalesce(array_agg(d order by o), '{}') into v_downloads from (
        select regexp_replace(btrim(x), '^printables/', '') as d, o
          from jsonb_array_elements_text(r->'downloads') with ordinality as t(x, o)) q
       where d ~ ('^' || v_product || '/[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$');
    end if;
    v_links := '[]'::jsonb;
    if v_product is not null and jsonb_typeof(r->'links') = 'array' then
      select coalesce(jsonb_agg(jsonb_build_object('title', left(btrim(e->>'title'), 120), 'url', btrim(e->>'url')) order by o), '[]'::jsonb) into v_links
        from jsonb_array_elements(r->'links') with ordinality as t(e, o)
       where jsonb_typeof(e) = 'object' and btrim(coalesce(e->>'url','')) ~* '^https://[^\s<>"'']+$' and nullif(btrim(coalesce(e->>'title','')), '') is not null;
    end if;
    v_has_content := v_words is not null or (v_vault and (cardinality(v_downloads) > 0 or jsonb_array_length(v_links) > 0));
    if v_product is null then
      v_pub := v_title is not null and v_vid is not null and v_status = 'Hosted' and v_hold is null;
      v_shelf := case when r->>'shelf' in ('course','replay','training') then r->>'shelf' else 'course' end;
    else
      v_pub := v_title is not null and v_hold is null and (
        (v_vid is not null and v_status = 'Hosted') or (v_vid is null and v_status in ('Hosted','Card written') and v_has_content));
      v_shelf := 'product';
    end if;
    insert into public.lessons as l (id, shelf, product, module, vault, words, downloads, links, course_order, skill, title, exercises, seconds, summary, chords,
        skill_level, app_tools, practice_tool, practice_setting, practice_bpm, book_pages, published, hold_reason, updated_at)
      values (v_id, v_shelf, v_product, v_module, v_vault, v_words, v_downloads, v_links,
        coalesce((r->>'order')::numeric, 0),
        public.lesson_skill(coalesce(v_title,'')),
        coalesce(v_title, '(no title)'),
        case when coalesce(r->>'exercises','') ~* '^\s*1\s*[a-c]\s*$' then null else nullif(r->>'exercises','') end, -- Joakim's file codes 1a to 1c swap 1b and 1c, so they are left off
        nullif(r->>'seconds','')::numeric::integer,
        nullif(r->>'summary',''),
        nullif(r->>'chords',''),
        nullif(r->>'skill_level',''),
        coalesce((select array_agg(x) from jsonb_array_elements_text(case when jsonb_typeof(r->'app_tools')='array' then r->'app_tools' else '[]'::jsonb end) x), '{}'),
        nullif(r->>'practice_tool',''),
        nullif(r->>'practice_setting',''),
        nullif(r->>'practice_bpm','')::numeric::integer,
        nullif(r->>'book_pages',''),
        v_pub, v_hold, now())
    on conflict (id) do update set
      shelf = excluded.shelf, product = excluded.product, module = excluded.module, vault = excluded.vault, words = excluded.words,
      downloads = excluded.downloads, links = excluded.links, course_order = excluded.course_order, skill = excluded.skill, title = excluded.title,
      exercises = excluded.exercises, seconds = excluded.seconds, summary = excluded.summary, chords = excluded.chords,
      skill_level = excluded.skill_level, app_tools = excluded.app_tools, practice_tool = excluded.practice_tool,
      practice_setting = excluded.practice_setting, practice_bpm = excluded.practice_bpm, book_pages = excluded.book_pages,
      published = excluded.published, hold_reason = excluded.hold_reason,
      updated_at = case when (l.title, l.published, l.course_order, l.summary, l.seconds, l.module, l.words, l.downloads, l.links) is distinct from
        (excluded.title, excluded.published, excluded.course_order, excluded.summary, excluded.seconds, excluded.module, excluded.words, excluded.downloads, excluded.links) then now() else l.updated_at end;
    if v_vid is not null then
      v_lib := coalesce(substring(coalesce(r->>'link','') from '/embed/([0-9]+)/'), '825533');
      insert into private.lesson_videos (lesson_id, video_id, library_id, updated_at) values (v_id, v_vid, v_lib, now())
      on conflict (lesson_id) do update set video_id = excluded.video_id, library_id = excluded.library_id,
        updated_at = case when (private.lesson_videos.video_id, private.lesson_videos.library_id) is distinct from (excluded.video_id, excluded.library_id) then now() else private.lesson_videos.updated_at end;
    else
      delete from private.lesson_videos where lesson_id = v_id;
    end if;
    if v_pub then n_pub := n_pub + 1; end if;
  end loop;
  update public.lessons set published = false, updated_at = now() where published and not (id = any(v_seen));
  -- position and level: club lessons in course order per shelf (the free taster is the first published club
  -- course lesson); each product's lessons 1, 2, 3 ... inside the product, no level, never free
  with o as (
    select id, shelf, product, row_number() over (partition by coalesce(product, shelf) order by course_order, id) as p
      from public.lessons where published
  ), f as (
    select o.id, (o.shelf = 'course' and o.product is null and o.p = 1) as free from o
  )
  update public.lessons l set position = o.p, level = case when o.shelf = 'course' then ((o.p - 1) / 10) + 1 else null end,
         free = f.free
    from o join f on f.id = o.id where l.id = o.id and (l.position is distinct from o.p or l.free is distinct from f.free
      or l.level is distinct from case when o.shelf = 'course' then ((o.p - 1) / 10) + 1 else null end);
  update public.lessons set position = null, level = null, free = false where not published and (position is not null or free);
  return jsonb_build_object('cards', jsonb_array_length(p_rows), 'published', n_pub,
    'product_published', (select count(*) from public.lessons where published and product is not null),
    'held', (select count(*) from private.lesson_holds), 'free', (select id from public.lessons where free limit 1));
end;
$$;
revoke all on function public.lessons_sync(jsonb) from public, anon, authenticated;
grant execute on function public.lessons_sync(jsonb) to service_role;

-- ---------------------------------------------------------------- the player address
-- As before, plus: a product lesson plays for a player who owns its product (club or not), and for
-- nobody else. A club lesson keeps the rule from 006-fd-founders.sql: a club member, or a library
-- opened by hand (library_granted), or the free taster. Owning a product does not open the club,
-- and a library opened by hand does not open a product. New reason: product (does not own it).
create or replace function public.lesson_play(p_lesson integer)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_acc jsonb; v_free boolean; v_pub boolean; v_vid text; v_key bytea; v_exp bigint; v_member boolean;
  v_lib text; v_product text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'reason', 'signin'); end if;
  select to_jsonb(a) into v_acc from public.access a where a.email = v_email;
  if v_acc is null then return jsonb_build_object('ok', false, 'reason', 'notbuyer'); end if;
  select l.free, l.published, l.product into v_free, v_pub, v_product from public.lessons l where l.id = p_lesson;
  if not found or not v_pub then return jsonb_build_object('ok', false, 'reason', 'missing'); end if;
  if v_product is not null then
    if not public.owns_product(v_product) then return jsonb_build_object('ok', false, 'reason', 'product'); end if;
  else
    v_member := coalesce(nullif(v_acc ->> 'club_until', '')::timestamptz > now(), false)
                or coalesce((v_acc ->> 'library_granted')::boolean, false);
    if not (v_member or v_free) then return jsonb_build_object('ok', false, 'reason', 'club'); end if;
  end if;
  select v.video_id, v.library_id into v_vid, v_lib from private.lesson_videos v where v.lesson_id = p_lesson;
  if v_vid is null then return jsonb_build_object('ok', false, 'reason', 'missing'); end if;
  -- only a library where Bunny enforces the token, and only with the key: never an address that keeps working
  if not exists (select 1 from private.bunny_libraries b where b.library_id = v_lib and b.token_on) then
    return jsonb_build_object('ok', false, 'reason', 'unavailable');
  end if;
  select s.value into v_key from private.app_secrets s where s.name = 'bunny_embed_token_key';
  if v_key is null then return jsonb_build_object('ok', false, 'reason', 'unavailable'); end if;
  v_exp := extract(epoch from now() + interval '6 hours')::bigint;
  return jsonb_build_object('ok', true, 'signed', true, 'expires', v_exp,
    'url', 'https://iframe.mediadelivery.net/embed/' || v_lib || '/' || v_vid
      || '?token=' || encode(sha256(v_key || convert_to(v_vid || v_exp::text, 'UTF8')), 'hex')
      || '&expires=' || v_exp::text);
end;
$$;
revoke all on function public.lesson_play(integer) from public, anon;
grant execute on function public.lesson_play(integer) to authenticated;

-- ---------------------------------------------------------------- the files
-- May the signed-in player read this printable? A product's file (named in a published lesson of a
-- product the player owns) opens for its owner, club or not. Everything else is as before: a club
-- member, or a library opened by hand, reads g4-s1/ and stages/; any buyer reads the book pages of the
-- free taster; nobody else reads anything. A library opened by hand does not read a product's files.
create or replace function public.printable_allowed(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_until timestamptz;
  v_granted boolean;
  v_folder text;
begin
  if auth.uid() is null or v_email = '' or p_name is null then return false; end if;
  v_folder := split_part(p_name, '/', 1);
  if v_folder <> '' and v_folder not in ('g4-s1', 'stages') and p_name !~ '\.\.' and public.owns_product(v_folder) then
    return exists (select 1 from public.lessons l
                    where l.published and l.product = v_folder and p_name = any (l.downloads));
  end if;
  select a.club_until, a.library_granted into v_until, v_granted from public.access a where a.email = v_email;
  if not found then return false; end if;
  if (v_until is not null and v_until > now()) or coalesce(v_granted, false) then
    return p_name like 'g4-s1/%' or p_name like 'stages/%';
  end if;
  return exists (select 1 from public.lessons l
                 where l.published and l.free and l.printable_path = p_name);
end;
$$;
revoke all on function public.printable_allowed(text) from public, anon;
grant execute on function public.printable_allowed(text) to authenticated;
-- the storage policy "printables: members read" already calls printable_allowed(name); nothing to change

-- Check (all four numbers show once the job has run: product_lessons 12 or fewer, owners of the
-- course read them; a first run shows the columns and functions only):
select
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'lessons'
     and column_name in ('product', 'module', 'vault', 'words', 'downloads', 'links')) as columns_added,
  (select count(*) from pg_proc where proname in ('lessons_sync', 'lesson_play', 'printable_allowed')) as functions,
  (select count(*) from pg_policies where tablename = 'lessons' and policyname in ('lessons: read titles signed out', 'lessons: read published, buyers')) as policies,
  (select count(*) from public.lessons where product is not null) as product_lessons;
