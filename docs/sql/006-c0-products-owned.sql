-- C0: every purchase on the buyer list (docs/002-ccf-course-in-app.md, sections 3 and 4).
-- Run once in the Supabase SQL editor (project xoyatbnihfnbovnstewu). Safe to run again.
-- It adds one column, a key check (c0_product_keys_ok, used by the column's constraint) and two
-- ownership functions. It changes no row: every buyer keeps the access they have.
--
-- access.product_keys: what this buyer owns, one key per product, written by the n8n copy job
--   "LEA112 | App - buyer access list from Baserow (every 30 min)" from Baserow Events (table 858):
--   core-chord-formula, finger-autopilot, rhythm-range-system, same-day-guitarist, 1-on-1-coaching,
--   and a new key for any product sold later (its name in lower case with dashes). An order
--   refunded in full gives nothing. The club is not a product: club access stays club_until.
-- public.owns_product('finger-autopilot'): does the signed-in player own this product?
-- public.my_products(): every product the signed-in player owns (empty when none).
-- Both functions are for signed-in players only: an anonymous call is refused with a permission error.

alter table public.access add column if not exists product_keys text[] not null default '{}';

-- every key on its own: lower case words joined by dashes; no blank, no null, no comma inside a key
create or replace function public.c0_product_keys_ok(p_keys text[])
returns boolean language sql immutable set search_path = public as $$
  select coalesce(bool_and(k is not null and k ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), true) from unnest(p_keys) as k;
$$;
alter table public.access drop constraint if exists access_product_keys_ok;
alter table public.access add constraint access_product_keys_ok check (public.c0_product_keys_ok(product_keys));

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
                    and lower(trim(p_product)) = any (a.product_keys));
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
    (select a.product_keys from public.access a
      where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))), '{}'::text[]) end;
$$;
revoke all on function public.my_products() from public, anon;
grant execute on function public.my_products() to authenticated;

-- Check (one row: column 1, functions 2, buyers = the rows on the list today, owners 0 until the
-- copy job's next run writes them):
select
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'access' and column_name = 'product_keys') as column_added,
  (select count(*) from pg_proc where proname in ('owns_product', 'my_products')) as functions,
  (select count(*) from public.access) as buyers,
  (select count(*) from public.access where cardinality(product_keys) > 0) as owners;
