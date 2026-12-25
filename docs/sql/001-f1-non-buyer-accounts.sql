-- A copy, for the record: this function has been live since 20 Nov 2026 and is not run again from here.
-- Compared with the live one in Supabase (Database > Functions) on 26 Dec 2026: the body is the same.
-- Needs confirmation: "stable", the search_path and the revoke and grant lines are from the build session's log of
-- 20 Nov 2026 and were not compared with the live database.
--
-- Who uses it: the n8n job "LEA112 | App - remove non-buyer accounts (daily)" (8ORmvGr3C0IJV5E0), at 3:20am
-- Brisbane. It deletes every account listed here, and deletes nothing when more than 100 are listed.
--
-- An account is listed only when all four are true:
--   it was made more than 1 day ago;
--   its email has no row in public.access;
--   it has no row in public.progress (the app makes one at the first save after a successful sign-in);
--   public.access holds at least 500 rows, so a failed buyer list never empties the app.
-- So a member whose access ends keeps the account and its progress, and finds both again on coming back.

create or replace function public.non_buyer_accounts() returns table (id uuid, created_at timestamptz)
language sql stable security definer set search_path = public, auth as $$
  select u.id, u.created_at from auth.users u
  where u.created_at < now() - interval '1 day'
    and not exists (select 1 from public.access a where a.email = lower(u.email))
    and not exists (select 1 from public.progress p where p.user_id = u.id)
    and (select count(*) from public.access) >= 500
  order by u.created_at limit 200
$$;
revoke all on function public.non_buyer_accounts() from public, anon, authenticated;
grant execute on function public.non_buyer_accounts() to service_role;
