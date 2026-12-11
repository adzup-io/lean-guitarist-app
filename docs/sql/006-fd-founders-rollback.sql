-- FD rollback: puts back the three checks as they were before 006-fd-founders.sql (bodies copied
-- from 004-fl-lessons.sql, 005-fp-printables.sql and 005-fe-exercise-progress.sql). Only for undoing FD.
-- It keeps the columns access.founder and access.library_granted and their flags (the feed fills them;
-- the app before FD ignores them), so nothing written by the feed is lost and 006 can be run again.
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
  v_member := coalesce(nullif(v_acc ->> 'club_until', '')::timestamptz > now(), false);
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
begin
  if auth.uid() is null or v_email = '' or p_name is null then return false; end if;
  select a.club_until into v_until from public.access a where a.email = v_email;
  if not found then return false; end if;
  if v_until is not null and v_until > now() then
    return p_name like 'g4-s1/%' or p_name like 'stages/%';
  end if;
  return exists (select 1 from public.lessons l
                 where l.published and l.free and l.printable_path = p_name);
end;
$$;
revoke all on function public.printable_allowed(text) from public, anon;
grant execute on function public.printable_allowed(text) to authenticated;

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
            and a.club_until > now())))
    and exists (select 1 from public.access a where a.email = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;
revoke all on function public.lesson_open(integer) from public, anon;
grant execute on function public.lesson_open(integer) to authenticated;

-- Check: 0 of the three functions should read library_granted.
select count(*) as functions_reading_library_granted from pg_proc
 where proname in ('lesson_play','printable_allowed','lesson_open') and prosrc like '%library_granted%';
