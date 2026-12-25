-- F11: the video teacher check (docs/005-f11-video-teacher-check.md).
-- NOT RUN YET. Run once in the Supabase SQL editor, after 010-f15-weekly-board.sql. Safe to run again.
-- It adds five tables and their functions, and changes nothing that exists.
--
-- Nobody reads or writes these tables directly. The app calls the functions below, and each one checks
-- who is asking: the student sees only their own check, a teacher sees a first name, the note and the video
-- (never an email address or a payment), and only the n8n job (the server key) starts a check, records a
-- video or deletes one.
-- Everything is off until tc_settings.on_sale is true. It starts false.

create table if not exists public.tc_settings (
  id boolean primary key default true check (id),
  on_sale boolean not null default false,          -- new checks can be started
  student_replies boolean not null default false,  -- students can reply to a comment
  due_days integer not null default 5 check (due_days between 1 and 30),
  keep_days integer not null default 90 check (keep_days between 1 and 90)
);
insert into public.tc_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.tc_teachers (
  email text primary key check (email = lower(email)),
  name text not null check (char_length(name) between 1 and 60),
  active boolean not null default true
);

create table if not exists public.tc_checks (
  id uuid primary key default gen_random_uuid(),
  -- a closed account leaves its row with no owner, so the clean-up still finds the videos and deletes them
  user_id uuid references auth.users(id) on delete set null,
  first_name text not null default '' check (char_length(first_name) <= 60),
  note text not null default '' check (char_length(note) <= 500),
  -- one payment starts one check, whatever phone it is used from
  payment_id text not null unique check (char_length(payment_id) between 3 and 120),
  adult_ok_at timestamptz not null,
  send_ok_at timestamptz not null,
  status text not null default 'uploading' check (status in ('uploading','waiting','reviewing','sent','reported')),
  -- the student's video and the teacher's reply, as Mux names them
  upload_id text, asset_id text, playback_id text, secs numeric, ratio numeric,
  r_upload_id text, r_asset_id text, r_playback_id text, r_secs numeric, r_ratio numeric,
  video_error text,
  message text not null default '' check (char_length(message) <= 4000),
  teacher text references public.tc_teachers(email) on update cascade,
  created_at timestamptz not null default now(),
  due_at timestamptz, sent_at timestamptz, opened_at timestamptz,
  delete_after timestamptz,          -- the videos go on or after this moment
  mailed jsonb not null default '{}'::jsonb,   -- which emails have gone, and when
  videos_deleted_at timestamptz,
  report_reason text check (report_reason is null or char_length(report_reason) <= 500)
);
create index if not exists tc_checks_user on public.tc_checks (user_id, created_at);
create index if not exists tc_checks_open on public.tc_checks (status, due_at);

create table if not exists public.tc_notes (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null references public.tc_checks(id) on delete cascade,
  a numeric check (a is null or a between 0 and 400),
  b numeric,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  shapes jsonb not null default '[]'::jsonb check (jsonb_typeof(shapes) = 'array' and jsonb_array_length(shapes) <= 40 and octet_length(shapes::text) <= 200000),
  done_at timestamptz,
  created_at timestamptz not null default now(),
  constraint tc_notes_section check (b is null or (a is not null and b > a and b <= 400)),
  constraint tc_notes_whole check (a is not null or jsonb_array_length(shapes) = 0)
);
create index if not exists tc_notes_check on public.tc_notes (check_id, a);

create table if not exists public.tc_replies (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.tc_notes(id) on delete cascade,
  sender text not null check (sender in ('teacher','student')),
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists tc_replies_note on public.tc_replies (note_id, created_at);

do $$ declare t text; begin
  foreach t in array array['tc_settings','tc_teachers','tc_checks','tc_notes','tc_replies'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- ---------- who is asking (not callable from the app) ----------
create or replace function public.tc_teacher() returns text language sql stable security definer set search_path = '' as $$
  select t.email from public.tc_teachers t where t.active and t.email = lower((select auth.jwt()) ->> 'email') $$;

-- the check, if this person may open it: 'student' for its owner, 'teacher' for a teacher once the video is in
create or replace function public.tc_side(p_check uuid) returns text language sql stable security definer set search_path = '' as $$
  select case when c.user_id = (select auth.uid()) then 'student'
              when public.tc_teacher() is not null and c.status in ('waiting','reviewing','sent') and c.user_id is not null then 'teacher' end
  from public.tc_checks c where c.id = p_check $$;

-- a teacher may write on a check nobody else has started, while its video is there
create or replace function public.tc_writable(p_check uuid) returns void language plpgsql stable security definer set search_path = '' as $$
declare me text := public.tc_teacher(); c public.tc_checks; begin
  select * into c from public.tc_checks where id = p_check;
  if me is null or c.id is null or c.user_id is null or c.status not in ('waiting','reviewing','sent') then raise exception 'tc: not yours' using errcode = '42501'; end if;
  if c.teacher is not null and c.teacher <> me then raise exception 'tc: another teacher has this one' using errcode = '42501'; end if;
  if c.videos_deleted_at is not null or c.delete_after <= now() then raise exception 'tc: the video is deleted'; end if;
end $$;

create or replace function public.tc_notes_of(p_check uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'a', n.a, 'b', n.b, 'text', n.body, 'shapes', n.shapes, 'done', n.done_at is not null, 'at', n.created_at,
    'replies', (select coalesce(jsonb_agg(jsonb_build_object('by', r.sender, 'text', r.body) order by r.created_at), '[]'::jsonb) from public.tc_replies r where r.note_id = n.id))
    order by n.a nulls first, n.created_at), '[]'::jsonb)
  from public.tc_notes n where n.check_id = p_check $$;

-- ---------- for everyone signed in ----------
create or replace function public.tc_me() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('teacher', public.tc_teacher() is not null, 'on_sale', s.on_sale, 'replies', s.student_replies, 'keep_days', s.keep_days) from public.tc_settings s $$;

-- the student's own checks. The feedback is in it only once it has been sent.
create or replace function public.tc_mine() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'status', c.status, 'note', c.note, 'secs', c.secs, 'ratio', c.ratio, 'created_at', c.created_at, 'due_at', c.due_at,
      'sent_at', c.sent_at, 'opened', c.opened_at is not null, 'error', c.video_error, 'delete_after', c.delete_after,
      'gone', c.videos_deleted_at is not null or coalesce(c.delete_after <= now(), false) or c.status = 'reported')
    || case when c.sent_at is null then '{}'::jsonb else jsonb_build_object('message', c.message, 'reply', c.r_playback_id is not null, 'reply_secs', c.r_secs, 'reply_ratio', c.r_ratio,
      'teacher', (select t.name from public.tc_teachers t where t.email = c.teacher), 'notes', public.tc_notes_of(c.id)) end
    order by c.created_at desc), '[]'::jsonb)
  from public.tc_checks c where c.user_id = (select auth.uid()) $$;

create or replace function public.tc_opened(p_check uuid) returns void language sql security definer set search_path = '' as $$
  update public.tc_checks set opened_at = now() where id = p_check and user_id = (select auth.uid()) and sent_at is not null and opened_at is null $$;

create or replace function public.tc_note_done(p_note uuid, p_on boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.tc_notes n set done_at = case when p_on then now() end from public.tc_checks c
    where n.id = p_note and c.id = n.check_id and c.user_id = (select auth.uid()) and c.sent_at is not null;
  if not found then raise exception 'tc: not yours' using errcode = '42501'; end if;
end $$;

-- the student deletes the videos: hidden from this moment, removed from Mux by the next clean-up
create or replace function public.tc_delete_video(p_check uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.tc_checks set delete_after = now() where id = p_check and user_id = (select auth.uid()) and videos_deleted_at is null;
  if not found then raise exception 'tc: not yours' using errcode = '42501'; end if;
  update public.tc_notes set shapes = '[]'::jsonb where check_id = p_check;
end $$;

create or replace function public.tc_reply(p_note uuid, p_text text) returns void language plpgsql security definer set search_path = '' as $$
declare v_check uuid; v_side text; begin
  select check_id into v_check from public.tc_notes where id = p_note; v_side := public.tc_side(v_check);
  if v_side = 'teacher' then perform public.tc_writable(v_check);
  elsif v_side = 'student' then
    if not (select student_replies from public.tc_settings) or (select sent_at from public.tc_checks where id = v_check) is null then raise exception 'tc: replies are off' using errcode = '42501'; end if;
  else raise exception 'tc: not yours' using errcode = '42501'; end if;
  if (select count(*) from public.tc_replies where note_id = p_note) >= 20 then raise exception 'tc: too many replies'; end if;
  insert into public.tc_replies (note_id, sender, body) values (p_note, v_side, btrim(p_text));
end $$;

-- ---------- for teachers ----------
create or replace function public.tc_queue() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare me text := public.tc_teacher(); begin
  if me is null then raise exception 'tc: teachers only' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(x order by x->>'sent_at' nulls first, x->>'due_at'), '[]'::jsonb) from (
    select jsonb_build_object('id', c.id, 'name', c.first_name, 'note', c.note, 'secs', c.secs, 'status', c.status, 'due_at', c.due_at, 'sent_at', c.sent_at, 'mine', coalesce(c.teacher = me, false),
      'new_replies', (select count(*) from public.tc_notes n join public.tc_replies r on r.note_id = n.id where n.check_id = c.id and r.sender = 'student')) x
    from public.tc_checks c where c.status in ('waiting','reviewing','sent') and c.user_id is not null and (c.teacher is null or c.teacher = me) and (c.sent_at is not null or coalesce(c.delete_after > now(), true)) and (c.sent_at is null or c.sent_at > now() - interval '90 days')) q);
end $$;

create or replace function public.tc_open(p_check uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.tc_writable(p_check);
  update public.tc_checks set teacher = public.tc_teacher(), status = case when status = 'waiting' then 'reviewing' else status end where id = p_check;
  return (select jsonb_build_object('id', c.id, 'name', c.first_name, 'note', c.note, 'secs', c.secs, 'ratio', c.ratio, 'status', c.status, 'due_at', c.due_at, 'sent_at', c.sent_at, 'message', c.message,
    'reply', c.r_playback_id is not null, 'reply_secs', c.r_secs, 'reply_ratio', c.r_ratio, 'reply_uploading', c.r_upload_id is not null and c.r_playback_id is null, 'notes', public.tc_notes_of(c.id)) from public.tc_checks c where c.id = p_check);
end $$;

create or replace function public.tc_note_save(p_check uuid, p_note uuid, p_a numeric, p_b numeric, p_text text, p_shapes jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; begin
  perform public.tc_writable(p_check);
  if p_note is null then
    if (select count(*) from public.tc_notes where check_id = p_check) >= 100 then raise exception 'tc: too many comments'; end if;
    insert into public.tc_notes (check_id, a, b, body, shapes) values (p_check, p_a, p_b, btrim(p_text), coalesce(p_shapes, '[]'::jsonb)) returning id into v;
  else
    update public.tc_notes set a = p_a, b = p_b, body = btrim(p_text), shapes = coalesce(p_shapes, '[]'::jsonb) where id = p_note and check_id = p_check returning id into v;
    if v is null then raise exception 'tc: that comment is gone'; end if;
  end if;
  return v;
end $$;

create or replace function public.tc_note_remove(p_note uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v uuid; begin
  select check_id into v from public.tc_notes where id = p_note; perform public.tc_writable(v);
  delete from public.tc_notes where id = p_note;
end $$;

create or replace function public.tc_message_save(p_check uuid, p_text text) returns void language plpgsql security definer set search_path = '' as $$
begin perform public.tc_writable(p_check); update public.tc_checks set message = coalesce(p_text, '') where id = p_check; end $$;

create or replace function public.tc_reply_video_remove(p_check uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.tc_writable(p_check);
  insert into public.tc_trash (asset_id, upload_id) select r_asset_id, r_upload_id from public.tc_checks where id = p_check and coalesce(r_asset_id, r_upload_id) is not null;
  update public.tc_checks set r_upload_id = null, r_asset_id = null, r_playback_id = null, r_secs = null, r_ratio = null where id = p_check;
end $$;

-- the first send starts the 90 days; sending again after a change does not start them over
create or replace function public.tc_send(p_check uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.tc_checks; begin
  perform public.tc_writable(p_check); select * into c from public.tc_checks where id = p_check;
  if btrim(c.message) = '' then raise exception 'tc: write a message first'; end if;
  if c.r_upload_id is not null and c.r_playback_id is null then raise exception 'tc: the reply video is still being prepared'; end if;
  if c.r_playback_id is null and not exists (select 1 from public.tc_notes where check_id = p_check) then raise exception 'tc: add a comment or a video first'; end if;
  update public.tc_checks set status = 'sent', sent_at = coalesce(sent_at, now()), teacher = public.tc_teacher(),
    delete_after = coalesce(delete_after, now() + make_interval(days => (select keep_days from public.tc_settings))) where id = p_check;
end $$;

-- something is wrong with the video (a child in it, for one): nobody can open it from this moment. It is
-- deleted a day later, which leaves Adzup a day to read the report and refund the student.
create or replace function public.tc_report(p_check uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.tc_writable(p_check);
  update public.tc_checks set status = 'reported', teacher = public.tc_teacher(), report_reason = left(coalesce(p_reason, ''), 500), delete_after = least(coalesce(delete_after, 'infinity'), now() + interval '1 day') where id = p_check;
end $$;

-- ---------- for the n8n job only (the server key) ----------
create table if not exists public.tc_trash (id bigint generated always as identity primary key, asset_id text, upload_id text, created_at timestamptz not null default now());
alter table public.tc_trash enable row level security;
revoke all on public.tc_trash from public, anon, authenticated;
grant all on public.tc_trash to service_role;

-- a paid check. The same payment gives back the same check, never a second one, and only to its own buyer.
create or replace function public.tc_start(p_user uuid, p_name text, p_note text, p_payment text, p_adult boolean, p_send boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.tc_checks; begin
  if not (select on_sale from public.tc_settings) then raise exception 'tc: not open yet'; end if;
  if p_adult is distinct from true or p_send is distinct from true then raise exception 'tc: both boxes must be ticked'; end if;
  insert into public.tc_checks (user_id, first_name, note, payment_id, adult_ok_at, send_ok_at) values (p_user, left(coalesce(p_name, ''), 60), left(coalesce(p_note, ''), 500), p_payment, now(), now())
    on conflict (payment_id) do nothing returning * into c;
  if c.id is null then select * into c from public.tc_checks where payment_id = p_payment; if c.user_id is distinct from p_user then raise exception 'tc: that payment is used'; end if; end if;
  return jsonb_build_object('id', c.id, 'status', c.status, 'upload_id', c.upload_id);
end $$;

-- the student's paid check still waiting for its video, so a second try never needs a second payment
create or replace function public.tc_waiting_upload(p_user uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.tc_checks where user_id = p_user and status = 'uploading' and coalesce(delete_after > now(), true) order by created_at limit 1 $$;

-- of these payments, the ones that have not started a check
create or replace function public.tc_unused(p_payments text[]) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (select distinct x from unnest(p_payments) x where x <> '' and not exists (select 1 from public.tc_checks c where c.payment_id = x)) q $$;

-- the emails due now. Only the n8n job can read this: it holds addresses.
create or replace function public.tc_mail() returns jsonb language sql stable security definer set search_path = '' as $$
  with live as (select c.*, u.email as student, (select t.name from public.tc_teachers t where t.email = c.teacher) as teacher_name from public.tc_checks c join auth.users u on u.id = c.user_id where c.videos_deleted_at is null and coalesce(c.delete_after > now(), true)),
  due as (
    select 'teacher_new' as kind, l.*, (select jsonb_agg(t.email) from public.tc_teachers t where t.active) as send_to from live l where l.status = 'waiting'
    union all select 'teacher_due', l.*, case when l.teacher is not null then jsonb_build_array(l.teacher) else (select jsonb_agg(t.email) from public.tc_teachers t where t.active) end from live l where l.status in ('waiting','reviewing') and l.due_at < now() + interval '1 day'
    union all select 'student_ready', l.*, jsonb_build_array(l.student) from live l where l.status = 'sent'
    union all select 'student_warn', l.*, jsonb_build_array(l.student) from live l where l.status = 'sent' and l.delete_after < now() + interval '7 days')
  select coalesce(jsonb_agg(jsonb_build_object('check', d.id, 'kind', d.kind, 'to', d.send_to, 'name', d.first_name, 'due_at', d.due_at, 'delete_after', d.delete_after, 'teacher', d.teacher_name) || case when d.kind = 'student_ready' then jsonb_build_object('message', d.message, 'comments', (select count(*) from public.tc_notes n where n.check_id = d.id), 'reply', d.r_playback_id is not null) else '{}'::jsonb end), '[]'::jsonb)
  from due d where d.send_to is not null and not d.mailed ? d.kind $$;
create or replace function public.tc_mailed(p_check uuid, p_kind text) returns void language sql security definer set search_path = '' as $$
  update public.tc_checks set mailed = mailed || jsonb_build_object(p_kind, now()) where id = p_check $$;

-- who may play what, for the signed link: a video id, or nothing
create or replace function public.tc_playable(p_user uuid, p_email text, p_check uuid, p_which text) returns text language sql stable security definer set search_path = '' as $$
  select case when p_which = 'reply' then c.r_playback_id else c.playback_id end from public.tc_checks c
  where c.id = p_check and c.videos_deleted_at is null and coalesce(c.delete_after > now(), true) and c.status <> 'reported' and c.user_id is not null
    and ((c.user_id = p_user and (p_which <> 'reply' or c.sent_at is not null))
      or exists (select 1 from public.tc_teachers t where t.active and t.email = lower(p_email) and (c.teacher is null or c.teacher = t.email) and c.status in ('waiting','reviewing','sent'))) $$;

-- may this teacher upload a reply video for this check?
create or replace function public.tc_can_reply_video(p_email text, p_check uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tc_checks c join public.tc_teachers t on t.active and t.email = lower(p_email) and c.teacher = t.email
    where c.id = p_check and c.user_id is not null and c.status in ('reviewing','sent') and c.videos_deleted_at is null and coalesce(c.delete_after > now(), true)) $$;

create or replace function public.tc_upload_set(p_check uuid, p_which text, p_upload text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_which = 'reply' then
    insert into public.tc_trash (asset_id, upload_id) select r_asset_id, r_upload_id from public.tc_checks where id = p_check and coalesce(r_asset_id, r_upload_id) is not null;
    update public.tc_checks set r_upload_id = p_upload, r_asset_id = null, r_playback_id = null, r_secs = null, r_ratio = null where id = p_check;
  else
    if (select status from public.tc_checks where id = p_check) is distinct from 'uploading' then raise exception 'tc: this check already has its video'; end if;
    insert into public.tc_trash (asset_id, upload_id) select asset_id, upload_id from public.tc_checks where id = p_check and coalesce(asset_id, upload_id) is not null;
    update public.tc_checks set upload_id = p_upload, asset_id = null, video_error = null where id = p_check;
  end if;
end $$;

-- Mux says a video is ready (or failed). Safe to hear twice. A video nobody is waiting for goes in the trash.
create or replace function public.tc_video_ready(p_upload text, p_asset text, p_playback text, p_secs numeric, p_ratio numeric, p_error text) returns text language plpgsql security definer set search_path = '' as $$
declare c public.tc_checks; reply boolean; bad text := p_error; begin
  select * into c from public.tc_checks where upload_id = p_upload or r_upload_id = p_upload for update;
  if c.id is null then if p_asset is not null and not exists (select 1 from public.tc_trash where asset_id = p_asset) then insert into public.tc_trash (asset_id, upload_id) values (p_asset, p_upload); end if; return 'unknown'; end if;
  reply := c.r_upload_id = p_upload;
  if bad is null and p_secs > 310 then bad := 'too_long'; end if;
  if bad is not null then
    if p_asset is not null then insert into public.tc_trash (asset_id, upload_id) values (p_asset, p_upload); end if;
    if reply then update public.tc_checks set r_upload_id = null, r_asset_id = null where id = c.id;
    else update public.tc_checks set video_error = bad, upload_id = null, asset_id = null where id = c.id and status = 'uploading'; end if;
    return bad;
  end if;
  if reply then update public.tc_checks set r_asset_id = p_asset, r_playback_id = p_playback, r_secs = p_secs, r_ratio = p_ratio where id = c.id;
  else update public.tc_checks set asset_id = p_asset, playback_id = p_playback, secs = p_secs, ratio = p_ratio, video_error = null,
    status = case when status = 'uploading' then 'waiting' else status end,
    due_at = coalesce(due_at, now() + make_interval(days => (select due_days from public.tc_settings))) where id = c.id; end if;
  return case when reply then 'reply' else 'video' end;
end $$;

-- the clean-up: every video whose time is up, whose owner closed the account, or that was replaced
create or replace function public.tc_to_delete() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'checks', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'assets', array_remove(array[c.asset_id, c.r_asset_id], null), 'uploads', array_remove(array[c.upload_id, c.r_upload_id], null))), '[]'::jsonb)
      from public.tc_checks c where c.videos_deleted_at is null and (c.delete_after <= now() or c.user_id is null)),
    'trash', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'asset', t.asset_id, 'upload', t.upload_id)), '[]'::jsonb) from public.tc_trash t),
    -- paid for and never answered: never deleted quietly, always raised
    'late', (select coalesce(jsonb_agg(c.id), '[]'::jsonb) from public.tc_checks c where c.user_id is not null and c.sent_at is null and c.status <> 'reported' and c.delete_after is null
      and coalesce(c.due_at, c.created_at + interval '2 days') < now())) $$;
-- called only after Mux has confirmed the videos are gone
create or replace function public.tc_deleted(p_check uuid) returns void language sql security definer set search_path = '' as $$
  update public.tc_notes set shapes = '[]'::jsonb where check_id = p_check;
  update public.tc_checks set videos_deleted_at = now(), asset_id = null, playback_id = null, upload_id = null, r_asset_id = null, r_playback_id = null, r_upload_id = null where id = p_check $$;

create or replace function public.tc_trash_done(p_id bigint) returns void language sql security definer set search_path = '' as $$ delete from public.tc_trash where id = p_id $$;

-- what each function is for: the app's own list, and nothing else
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'tc\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.n = any (array['tc_me','tc_mine','tc_opened','tc_note_done','tc_delete_video','tc_reply','tc_queue','tc_open','tc_note_save','tc_note_remove','tc_message_save','tc_reply_video_remove','tc_send','tc_report'])
      then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

-- Check: tables 6, all with row level security; functions open to signed-in people 14; on_sale false.
select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'tc\_%' and relrowsecurity) as tables,
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like 'tc\_%' and has_function_privilege('authenticated', oid, 'execute')) as app_functions,
  (select on_sale from public.tc_settings) as on_sale;
