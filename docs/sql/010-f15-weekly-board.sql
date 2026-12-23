-- F15: the weekly practice board (Supabase project leanguitar, xoyatbnihfnbovnstewu).
-- Run once in the SQL editor, after 003-f3-practice-log.sql and 006-f14-milestones.sql.
-- Safe to run again: it adds what is missing, replaces the functions, trigger and grants,
-- and leaves every row alone. Nothing is dropped or rewritten.
--
-- Rules: docs/001-app-next-version-prd.md, section 5d ("Weekly board"). Only players who
-- switched "Join the weekly board" on are shown. They are ranked by practice minutes this
-- week (Monday to Sunday in the player's own time zone, at most 2 hours a day counted), then
-- by days practised. The board shows the name the player picked (first name only, first name
-- and initial, or a nickname), the minutes and the days: never an email, an account number,
-- a photo, a country, a plan or points. Players read the board only through
-- public.practice_board(), which returns those three things and nothing else; they still read
-- and write only their own rows of every table. Leaving the board (on_board false) takes the
-- player off it at once, because the board is worked out on every read.

-- ---------- the board's own fields on player_settings ----------
-- on_board, board_name_style and nickname were made by F14 (006). F15 adds:
--   board_first:   a first name the player typed, for a player with no first name on record
--   board_initial: the one letter shown after the first name ("Cliff C."), typed by the player
--   time_zone:     the device's time zone (for example Australia/Brisbane), so "this week"
--                  is the player's own Monday to Sunday
alter table public.player_settings add column if not exists board_first text;
alter table public.player_settings add column if not exists board_initial text;
alter table public.player_settings add column if not exists time_zone text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'player_settings_board_first_ok') then
    alter table public.player_settings add constraint player_settings_board_first_ok
      check (board_first is null or char_length(board_first) between 2 and 20);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'player_settings_board_initial_ok') then
    alter table public.player_settings add constraint player_settings_board_initial_ok
      check (board_initial is null or board_initial ~ '^[A-Z]$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'player_settings_time_zone_ok') then
    alter table public.player_settings add constraint player_settings_time_zone_ok
      check (time_zone is null or char_length(time_zone) between 1 and 64);
  end if;
end $$;

-- The app writes the board fields (F14 granted only its own two; F16 grants its own later).
grant insert (user_id, on_board, board_name_style, nickname, board_first, board_initial, time_zone)
  on public.player_settings to authenticated;
grant update (user_id, on_board, board_name_style, nickname, board_first, board_initial, time_zone)
  on public.player_settings to authenticated;

-- ---------- names: tidy, then check against the word list ----------
-- The list is kept in step with BD_BLOCK in js/board.js (tests/f15-rules.test.js checks they
-- match). "any": refused wherever it appears once spaces, hyphens and
-- apostrophes are taken out, accented letters are read as plain ones and look-alike digits
-- are read as letters (sh1t), letters said more than once count once (shiiit), and
-- "fck" is also looked for with the vowels taken out (f4ck). "word": refused
-- only as a whole word, because it sits inside ordinary words (class, bassist, Dickens,
-- therapist). "name": refused as a whole name, so nobody passes as staff. "real": first names
-- that hold an "any" word (Harshit, Nazir), taken out before that check. "alone": first names
-- that are a "word" entry, fine only when they are the whole name (Dick). A word ends at a
-- space, hyphen or apostrophe (Big-Dick), except "ho", which ends only at a space (Ho-Jin).
create or replace function public.board_name_ok(p_name text)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  any_words text[] := array['fuck','fuk','fck','shit','cunt','nigg','nigga','faggot','fagot','wank','twat','bitch',
    'whore','slut','bastard','bollock','arsehole','asshole','motherf','cocksuck','dickhead','pussy','penis',
    'vagina','dildo','porn','nazi','hitler','retard','spastic','kkk','jizz','boob','blowjob','handjob',
    'horny','sexy','paedo','incest','killyourself'];
  word_words text[] := array['ass','anal','cum','tits','pedo','kys','rapist','arse','dick','cock','fag','sex','rape','nob','knob','hoe','ho','poo','piss',
    'crap','damn','hell','tit','prick','slag','skank','spaz','coon','gook','chink','kike','wog','dyke','tranny',
    'homo','queer','negro','jap','paki','asses','arses','dicks','cocks','pricks','fags','turd','wogs'];
  name_words text[] := array['admin','administrator','moderator','mod','staff','support','official','leanguitarist',
    'lean guitarist','joakim','joakim groesvik','groesvik','teacher','coach','owner','system','anonymous'];
  real_words text[] := array['akshit','akshita','akshith','akshitha','amporn','arshit','dikshit','dikshita','dikshith',
    'fuki','fukiko','fukue','fukuko','fukumi','harshit','harshita','harshith','harshitha',
    'ignazia','ignazio','inazio','ishit','ishita','ishitha','jiraporn','kanyaporn','kshitij',
    'kshitiz','lakshit','lakshita','lakshith','lakshitha','mahboob','mahbooba','mehboob',
    'mehbooba','nattaporn','nazia','nazif','nazih','naziha','nazik','nazim','nazima',
    'nazimuddin','nazir','nazira','nazirah','naziruddin','nazish','nishit','nishita','nishith',
    'nishitha','parikshit','patcharaporn','piyaporn','pornchai','pornpan','pornsak','pornsiri',
    'pornthip','porntida','porntip','rakshit','rakshita','rakshith','rakshitha','ratchaporn',
    'sasiporn','siriporn','somporn','supaporn','suporn','suwaporn','thanaporn','toshitaka',
    'toshito','umaporn','wannaporn','wanporn','wilaiporn','yoshitada','yoshitaka','yoshiteru',
    'yoshito','yoshitomo','yoshitsugu'];
  alone_words text[] := array['dick','ho'];
  fold_from text := 'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĦħĨĩĪīĬĭĮįİıĲĳĴĵĶķĸĹĺĻļĽľĿŀŁłŃńŅņŇňŉŊŋŌōŎŏŐőŒœŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŦŧŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽž';
  fold_to text := 'aaaaaaaceeeeiiiidnoooooouuuuytsaaaaaaaceeeeiiiidnoooooouuuuytyaaaaaaccccccccddddeeeeeeeeeegggggggghhhhiiiiiiiiiiiijjkkkllllllllllnnnnnnnnnoooooooorrrrrrssssssssttttttuuuuuuuuuuuuwwyyyzzzzzz';
  t text; squashed text; rest text; w text;
begin
  if p_name is null then return true; end if;
  t := lower(translate(regexp_replace(btrim(p_name), '\s+', ' ', 'g'), fold_from, fold_to));
  t := translate(t, '0134578@$!', 'oieastbasi');
  if t = any(alone_words) then return true; end if;
  squashed := translate(t, ' ''-', '');
  rest := translate(regexp_replace(t, '(^|[ ''-])(' || array_to_string(real_words, '|') || ')(?=$|[ ''-])', '\1', 'g'), ' ''-', '');
  foreach w in array any_words loop
    if position(w in rest) > 0
       or (w !~ '(.)\1' and position(w in regexp_replace(rest, '(.)\1+', '\1', 'g')) > 0)
       or (w = 'fck' and position(w in regexp_replace(rest, '[aeiouy]', '', 'g')) > 0) then return false; end if;
  end loop;
  foreach w in array word_words loop
    if w = any(string_to_array(case when w = 'ho' then t else translate(t, '''-', '  ') end, ' ')) or w = squashed then return false; end if;
  end loop;
  foreach w in array name_words loop
    if w = t or replace(w, ' ', '') = squashed then return false; end if;
  end loop;
  return true;
end;
$$;
revoke all on function public.board_name_ok(text) from public, anon;
grant execute on function public.board_name_ok(text) to authenticated, service_role;

-- Every write of the board fields is tidied and checked here, so the rules hold whoever writes.
--   nickname:      2 to 20 letters, digits or spaces, not on the word list
--   board_first:   2 to 20 letters, spaces, hyphens or apostrophes, not on the word list
--   board_initial: one letter, kept as a capital
--   time_zone:     a time zone the database knows
--   nickname style needs a nickname
create or replace function public.player_settings_board_check()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.nickname is not null then
    new.nickname := regexp_replace(btrim(new.nickname), '\s+', ' ', 'g');
    if new.nickname = '' then new.nickname := null; end if;
  end if;
  if new.board_first is not null then
    new.board_first := regexp_replace(btrim(new.board_first), '\s+', ' ', 'g');
    if new.board_first = '' then new.board_first := null; end if;
  end if;
  if new.board_initial is not null then
    new.board_initial := upper(btrim(new.board_initial));
    if new.board_initial = '' then new.board_initial := null; end if;
  end if;
  if tg_op = 'INSERT' or new.nickname is distinct from old.nickname then
    if new.nickname is not null and (new.nickname !~ '^[A-Za-z0-9À-ÖØ-öø-ÿĀ-ž ]{2,20}$' or not public.board_name_ok(new.nickname)) then
      raise exception 'player_settings: that nickname cannot be used' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'INSERT' or new.board_first is distinct from old.board_first then
    if new.board_first is not null and (new.board_first !~ '^[A-Za-zÀ-ÖØ-öø-ÿĀ-ž'' -]{2,20}$' or not public.board_name_ok(new.board_first)) then
      raise exception 'player_settings: that first name cannot be used' using errcode = '23514';
    end if;
  end if;
  if new.on_board and new.board_name_style = 'nickname' and new.nickname is null then
    raise exception 'player_settings: choose a nickname to join the board under a nickname' using errcode = '23514';
  end if;
  if new.time_zone is not null and (tg_op = 'INSERT' or new.time_zone is distinct from old.time_zone) then
    begin
      perform now() at time zone new.time_zone;  -- raises for a name the database does not know
    exception when others then
      new.time_zone := null;                     -- an unknown zone falls back to UTC on the board
    end;
  end if;
  return new;
end;
$$;
revoke all on function public.player_settings_board_check() from public, anon, authenticated;

drop trigger if exists player_settings_board_check on public.player_settings;
create trigger player_settings_board_check before insert or update on public.player_settings
  for each row execute function public.player_settings_board_check();

-- ---------- the board ----------
-- Returns the top 20 joined players and, when the caller has joined and is lower down, the
-- caller's own row. place: 1 for the most minutes (players level on minutes and days share a
-- place); name: the name the player picked; minutes and days: this week so far; me: true on the
-- caller's own row; players: how many are on the board this week.
-- Only a signed-in player on the buyer list gets rows. A joined player who is no longer on the
-- buyer list, or who has no name to show, is left off.
-- Security definer: it reads every joined player's practice rows to add them up, and returns
-- only the columns above. It is the one way a player sees anything of another player.
create or replace function public.practice_board()
returns table (place integer, name text, minutes integer, days integer, me boolean, players integer)
language sql
stable
security definer
set search_path = public
as $$
  with caller as (
    select auth.uid() as uid
    where auth.uid() is not null
      and exists (select 1 from public.access a where a.email = lower((select auth.jwt()) ->> 'email'))
  ),
  joined as (
    select ps.user_id,
      coalesce(nullif(ps.time_zone, ''), nullif(r.time_zone, ''), 'UTC') as tz,
      case ps.board_name_style
        when 'nickname' then ps.nickname
        else nullif(concat_ws(' ',
          left(coalesce(
            case when acc.tok ~ '^[A-Za-zÀ-ÖØ-öø-ÿĀ-ž''-]{2,20}$' and public.board_name_ok(acc.tok) then initcap(lower(acc.tok)) end,
            ps.board_first), 20),
          case when ps.board_name_style = 'initial' and ps.board_initial is not null then ps.board_initial || '.' end), '')
      end as name
    from public.player_settings ps
    join auth.users u on u.id = ps.user_id
    -- the first word of the first name on the buyer record, used only when it reads as a name
    -- (letters, hyphens or apostrophes, 2 to 20 of them, not on the word list), so an email
    -- address or anything else typed into that field is never shown; then the typed first name
    join lateral (select split_part(btrim(regexp_replace(a.first_name, '\s+', ' ', 'g')), ' ', 1) as tok from public.access a where a.email = lower(u.email) limit 1) acc on true
    left join public.reminders r on r.user_id = ps.user_id
    where ps.on_board and exists (select 1 from caller)
  ),
  weeks as (
    select j.user_id, j.name,
      date_trunc('week', (now() at time zone j.tz))::date as monday
    from joined j
    where j.name is not null
  ),
  daily as (
    select l.user_id, l.day,
      sum(l.seconds) filter (where l.kind <> 'tick') as secs,
      count(*) filter (where l.kind = 'tick') as ticks
    from public.practice_log l
    join weeks w on w.user_id = l.user_id and l.day between w.monday and w.monday + 6
    group by l.user_id, l.day
  ),
  totals as (
    select w.user_id, w.name,
      coalesce(round(sum(least(coalesce(d.secs, 0), 7200)) / 60.0), 0)::integer as minutes,
      count(d.day) filter (where d.ticks > 0 or coalesce(d.secs, 0) >= 60)::integer as days
    from weeks w
    left join daily d on d.user_id = w.user_id
    group by w.user_id, w.name
  ),
  ranked as (
    select t.*,
      rank() over (order by t.minutes desc, t.days desc)::integer as place,
      row_number() over (order by t.minutes desc, t.days desc, lower(t.name), t.user_id)::integer as n,
      (count(*) over ())::integer as players
    from totals t
  )
  select r.place, r.name, r.minutes, r.days, (r.user_id = (select uid from caller)) as me, r.players
  from ranked r
  where r.n <= 20 or r.user_id = (select uid from caller)
  order by r.n;
$$;
revoke all on function public.practice_board() from public, anon;
grant execute on function public.practice_board() to authenticated;
