-- FD: founding members and the lesson library on request (Supabase project leanguitar, xoyatbnihfnbovnstewu).
-- Cliff, 7 and 9 Dec 2026 (plan v2: https://claude.ai/artifact/EiARDjfTwRLVLairZar1tN):
--   founders (GHL tag "app founding member") keep the app free and see a founders' message, not the
--   club card; Joakim's lesson library stays a paid upgrade (the Lean Guitarist Club). The library is
--   opened by hand with the GHL tag "library granted", meant for a founder who asks; only Cliff puts the
--   tag on, so it works for anyone he puts it on (Cliff, 12 Dec 2026). Neither is ever a club member:
--   club_until and club_status stay club-only.
-- Run after 004-fl-lessons.sql, 005-fp-printables.sql and 005-fe-exercise-progress.sql.
-- Safe to run again: columns are added if missing; the three checks are replaced.
-- The n8n copy job (WvxWqs9KksQIG7fd) writes both columns on every row, from the two GHL tags.

alter table public.access add column if not exists founder boolean not null default false;
alter table public.access add column if not exists library_granted boolean not null default false;

-- ---------------------------------------------------------------- the player address (from 004)
-- Change: the library opens for a club member or a player with library_granted.
create or replace function public.lesson_play(p_lesson integer)
returns jsonb
language plpgsql
security definer
set search_path = public, private
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_acc jsonb; v_free boolean; v_pub boolean; v_vid text; v_key bytea; v_exp bigint; v_member boolean;
  v_lib text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'reason', 'signin'); end if;
  select to_jsonb(a) into v_acc from public.access a where a.email = v_email;
  if v_acc is null then return jsonb_build_object('ok', false, 'reason', 'notbuyer'); end if;
  select l.free, l.published into v_free, v_pub from public.lessons l where l.id = p_lesson;
  if not found or not v_pub then return jsonb_build_object('ok', false, 'reason', 'missing'); end if;
  v_member := coalesce(nullif(v_acc ->> 'club_until', '')::timestamptz > now(), false)
              or coalesce((v_acc ->> 'library_granted')::boolean, false);
  if not (v_member or v_free) then return jsonb_build_object('ok', false, 'reason', 'club'); end if;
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

-- ---------------------------------------------------------------- printables (from 005-fp)
-- Change: library_granted reads every printable, as a club member does.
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
begin
  if auth.uid() is null or v_email = '' or p_name is null then return false; end if;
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

-- ---------------------------------------------------------------- who may tick (from 005-fe)
-- Change: library_granted may tick, as a club member may.
create or replace function public.lesson_open(p_lesson integer)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.lessons l
     where l.id = p_lesson and l.published
       and (l.free or exists (
         select 1 from public.access a
          where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
            and (a.club_until > now() or a.library_granted))))
    and exists (select 1 from public.access a where a.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
revoke all on function public.lesson_open(integer) from public, anon;
grant execute on function public.lesson_open(integer) to authenticated;

-- Check (the last line should show 2 columns and 3 functions that read library_granted):
select
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'access'
     and column_name in ('founder','library_granted')) as columns,
  (select count(*) from pg_proc where proname in ('lesson_play','printable_allowed','lesson_open')
     and prosrc like '%library_granted%') as functions;
