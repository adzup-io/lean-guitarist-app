-- F9: coach notes (Supabase project leanguitar, xoyatbnihfnbovnstewu).
-- DRAFT: not run yet. It is run once in the SQL editor when F9 is built, after F8 is live
-- (docs/004-f9-coach-notes-plan.md, "What waits"). Safe to run again: it replaces the
-- policy and leaves the rows alone. It adds one table and changes nothing that exists.
--
-- One row per note written by the AI model (PRD section 4: "coach_notes: the note written
-- after an exercise, written by n8n"). The id is the id of the measurement the note is about,
-- so a note asked for twice is stored once. Only the n8n job writes (with the server key);
-- a player on the buyer list reads their own notes and can change nothing.
-- The row holds no sound, no name and no email: the exercise's kind and label (a chord pair
-- or a chord name), the note and the day.

create table if not exists public.coach_notes (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  -- the day the note was written (UTC)
  day date not null,
  kind text not null,
  -- the chord pair ('G-C') or the chord ('G'); empty for strum timing
  label text not null default '',
  note text not null,
  -- 'ai': written by the model through n8n. 'rules' is kept for a later version that also
  -- stores the notes the phone writes by its own rules.
  source text not null default 'ai',
  model text,
  created_at timestamptz not null default now(),
  constraint coach_notes_kind_ok check (kind in ('drill','strum','chordcheck')),
  constraint coach_notes_label_ok check (char_length(label) <= 40),
  constraint coach_notes_note_ok check (char_length(note) between 20 and 280 and note !~ '[\r\n\t<>]'),
  constraint coach_notes_source_ok check (source in ('ai','rules')),
  constraint coach_notes_model_ok check (model is null or char_length(model) <= 60)
);

create index if not exists coach_notes_user_created on public.coach_notes (user_id, created_at);

alter table public.coach_notes enable row level security;

revoke all on public.coach_notes from anon, authenticated;
grant select on public.coach_notes to authenticated;
grant all on public.coach_notes to service_role;

drop policy if exists "coach_notes: read own rows" on public.coach_notes;
create policy "coach_notes: read own rows" on public.coach_notes
  for select to authenticated using (user_id = (select auth.uid()) and exists (select 1 from public.access a where a.email = lower((select auth.jwt()) ->> 'email')));

-- Check: policies 1, rls true.
select
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'coach_notes') as policies,
  (select relrowsecurity from pg_class where oid = 'public.coach_notes'::regclass) as rls;
