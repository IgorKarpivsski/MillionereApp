-- Offer bundles: hidden from old clients, shown from day 2 / inside the holiday window, granted once, then gone.
begin;
create temp table ids as select test.new_user() as a, test.new_user() as b;
grant select on ids to authenticated;
-- the Hanukkah window is now for this test
update public.app_config set value = (select jsonb_agg(case when e ->> 'sku' = 'hanukkah_pack'
   then e || jsonb_build_object('from', now() - interval '1 hour', 'until', now() + interval '1 day') else e end)
   from jsonb_array_elements(value) e) where key = 'store.products';
update auth.users set created_at = now() - interval '2 days' where id = (select a from ids);

set local role authenticated;
do $$
declare a uuid := (select ids.a from ids); b uuid := (select ids.b from ids); s jsonb;
begin
  perform test.login(a);
  s := public.store_state();
  perform test.assert(not jsonb_path_exists(s, '$.products[*] ? (@.kind == "bundle")'), 'old clients: no bundles');
  s := public.store_state(true);
  perform test.assert(jsonb_path_exists(s, '$.products[*] ? (@.sku == "starter_pack")'), 'day 2: starter shown');
  perform test.assert(jsonb_path_exists(s, '$.products[*] ? (@.sku == "hanukkah_pack")'), 'holiday: hanukkah shown');
  perform test.login(b);
  s := public.store_state(true);
  perform test.assert(not jsonb_path_exists(s, '$.products[*] ? (@.sku == "starter_pack")'), 'first day: no starter yet');
end $$;
reset role;

do $$
declare a uuid := (select ids.a from ids); r jsonb;
begin
  r := public.grant_purchase(a, 'starter_pack', 'tok-s', 'GPA.S', '{}');
  perform test.assert((r ->> 'granted')::boolean, 'granted');
  perform test.assert((select coins from public.wallets where user_id = a) = 3000 and (select gems from public.wallets where user_id = a) >= 60, 'coins and gems');
  perform test.assert((select count from public.user_pack_tokens where user_id = a and pack = 'gold') = 1, 'gold pack');
  r := public.grant_purchase(a, 'starter_pack', 'tok-s', 'GPA.S', '{}');
  perform test.assert((r ->> 'duplicate')::boolean and (select coins from public.wallets where user_id = a) = 3000, 'same token once');
end $$;

set local role authenticated;
do $$
begin
  perform test.login((select ids.a from ids));
  perform test.assert(not jsonb_path_exists(public.store_state(true), '$.products[*] ? (@.sku == "starter_pack")'), 'bought: gone');
end $$;
rollback;
