-- Undo of 011-club-core-chord-formula.sql: the two ownership functions exactly as 006-c0-products-owned.sql
-- made them. A Club member who did not buy Core Chord Formula stops seeing it; no row changes.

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
