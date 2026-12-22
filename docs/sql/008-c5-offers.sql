-- C5: the app as the one place to cross-sell (docs/002-ccf-course-in-app.md, feature C5).
-- Run once in the Supabase SQL editor, after 007-c2-course-shelves.sql. Safe to run again.
-- It adds one table and one function, and changes no existing row or table.
--
-- public.offers holds the Lean Guitarist offers the app shows: one row per Baserow Offers list row
-- (table 812) with "In the app" ticked. The n8n job "LEA112 | App - offers from Baserow (every 30 min)"
-- replaces the whole set through offers_sync(). No price is ever typed into the app: a card whose row
-- is not here does not show (Framework/Product_Delivery/Members_Hub.md section 3).
--
--   key           the offer's key in the app, lower case with dashes. A course or bump uses its product
--                 key (core-chord-formula, finger-autopilot, rhythm-range-system, the same keys as
--                 access.product_keys), so an owner sees it open; club = the Lean Guitarist Club
--   row_id        the Offers list row it came from
--   name, line    the card's name and its one line
--   button        the button's words with the price filled in by the job ("Get it · $67")
--   note          a second short line under the button, or null ("Then $19 a month.")
--   price         the Offers list price, for the record and the offer check
--   checkout_url  where the button goes (https only)
--   picture_url   the card's picture (https only), or null
--   sort          the order on the screen

create table if not exists public.offers (
  key text primary key,
  row_id integer not null,
  name text not null,
  line text not null,
  button text not null,
  note text,
  price numeric(10,2) not null,
  currency text not null default 'USD',
  checkout_url text not null,
  picture_url text,
  sort integer not null default 100,
  updated_at timestamptz not null default now()
);
alter table public.offers drop constraint if exists offers_ok;
alter table public.offers add constraint offers_ok check (
  key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  and length(name) between 1 and 80 and length(line) between 1 and 200
  and length(button) between 1 and 40 and (note is null or length(note) <= 120)
  and name || line || button || coalesce(note, '') !~ '[<>]'
  and price > 0 and currency = 'USD'
  and checkout_url ~ '^https://[^\s"''<>`]+$' and length(checkout_url) <= 500
  and (picture_url is null or (picture_url ~ '^https://[^\s"''<>`]+$' and length(picture_url) <= 500))
);

-- Any signed-in player reads every offer (they are the brand's public prices); nobody signed out, and
-- nobody but the job writes.
alter table public.offers enable row level security;
revoke all on public.offers from public, anon, authenticated;
grant select on public.offers to authenticated;
grant all on public.offers to service_role;
drop policy if exists "offers: signed-in players read" on public.offers;
create policy "offers: signed-in players read" on public.offers for select to authenticated using (true);

-- The copy from Baserow. p_rows is the whole set: every row sent is written, every row not sent is
-- removed, in one step. An empty or broken list changes nothing.
create or replace function public.offers_sync(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb; v_keys text[] := '{}'; v_key text; n integer := 0; n_gone integer := 0;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'offers_sync: p_rows must be an array'; end if;
  if jsonb_array_length(p_rows) = 0 then raise exception 'offers_sync: no offers sent, so nothing was changed'; end if;
  if jsonb_array_length(p_rows) > 40 then raise exception 'offers_sync: % offers sent; at most 40, so nothing was changed', jsonb_array_length(p_rows); end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_key := r->>'key';
    if v_key is null or v_key = any(v_keys) then raise exception 'offers_sync: an offer has no key, or a key twice: %', v_key; end if;
    v_keys := v_keys || v_key;
    insert into public.offers as o (key, row_id, name, line, button, note, price, currency, checkout_url, picture_url, sort, updated_at)
    values (v_key, (r->>'row_id')::integer, r->>'name', r->>'line', r->>'button', nullif(r->>'note', ''),
            (r->>'price')::numeric, coalesce(nullif(r->>'currency', ''), 'USD'), r->>'checkout_url',
            nullif(r->>'picture_url', ''), coalesce((r->>'sort')::integer, 100), now())
    on conflict (key) do update set
      row_id = excluded.row_id, name = excluded.name, line = excluded.line, button = excluded.button,
      note = excluded.note, price = excluded.price, currency = excluded.currency,
      checkout_url = excluded.checkout_url, picture_url = excluded.picture_url, sort = excluded.sort,
      updated_at = case when (o.row_id, o.name, o.line, o.button, o.note, o.price, o.currency, o.checkout_url, o.picture_url, o.sort)
                          is not distinct from
                         (excluded.row_id, excluded.name, excluded.line, excluded.button, excluded.note, excluded.price,
                          excluded.currency, excluded.checkout_url, excluded.picture_url, excluded.sort)
                        then o.updated_at else now() end;
    n := n + 1;
  end loop;
  delete from public.offers where not (key = any(v_keys));
  get diagnostics n_gone = row_count;
  return jsonb_build_object('ok', true, 'offers', n, 'removed', n_gone);
end;
$$;
revoke all on function public.offers_sync(jsonb) from public, anon, authenticated;
grant execute on function public.offers_sync(jsonb) to service_role;

-- Check (one row): table 1, function 1, policy 1, offers = 0 until the job's first run.
select
  (select count(*) from pg_tables where schemaname = 'public' and tablename = 'offers') as tables,
  (select count(*) from pg_proc where proname = 'offers_sync') as functions,
  (select count(*) from pg_policies where tablename = 'offers') as policies,
  (select count(*) from public.offers) as offers;
