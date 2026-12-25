-- Core Chord Formula is included for Lean Guitarist Club members while they are members
-- (Cliff, 25 Dec 2026: "it's included while they're a member. If they leave, they buy it to keep it.").
-- Run once in the Supabase SQL editor (project xoyatbnihfnbovnstewu), after 006 and 007. Safe to run again.
-- Undo: 011-club-core-chord-formula-undo.sql.
--
-- It replaces the two ownership functions of 006-c0-products-owned.sql and changes no row.
-- A signed-in player owns Core Chord Formula when it is in their product_keys (they bought it: theirs for
-- good, in the Club or not) or while club_until is later than now (the Club). product_keys is never touched,
-- so what came with the Club ends with it and a purchase does not. No other product comes with the Club.
-- A founder (founder) or a library opened by hand (library_granted) is not a Club member here.
-- The course's lessons, videos and files follow by themselves: they all ask owns_product (007).

create or replace function public.owns_product(p_product text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and p_product is not null
     and exists (select 1 from public.access a
                  where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
                    and (lower(trim(p_product)) = any (a.product_keys)
                         or (lower(trim(p_product)) = 'core-chord-formula' and a.club_until > now())));
$$;
revoke all on function public.owns_product(text) from public, anon;
grant execute on function public.owns_product(text) to authenticated;

create or replace function public.my_products()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select case when auth.uid() is null then '{}'::text[] else coalesce(
    (select case when a.club_until > now() and not ('core-chord-formula' = any (a.product_keys))
                 then array_append(a.product_keys, 'core-chord-formula') else a.product_keys end
       from public.access a
      where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))), '{}'::text[]) end;
$$;
revoke all on function public.my_products() from public, anon;
grant execute on function public.my_products() to authenticated;

-- Check (one row: both functions 2; members and members_without are the people it opens the course for):
select
  (select count(*) from pg_proc where proname in ('owns_product', 'my_products') and prosrc like '%club_until%') as functions,
  (select count(*) from public.access where club_until > now()) as members,
  (select count(*) from public.access where club_until > now() and not ('core-chord-formula' = any (product_keys))) as members_without,
  (select count(*) from public.access where 'core-chord-formula' = any (product_keys)) as owners;
