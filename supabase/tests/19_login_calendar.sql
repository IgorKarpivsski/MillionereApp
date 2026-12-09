-- Login calendar (30 days): claim once a day, advance each visit day, a gap does NOT reset; VIP days prize.
begin;
update public.app_config set value = jsonb_set(value, '{lucky,chance}', '0') where key = 'login.streak';
create temp table ids as select test.new_user() as a;
grant select on ids to authenticated;
set local role authenticated;
do $$
declare a uuid := (select ids.a from ids); s jsonb; r jsonb;
begin
  perform test.login(a);
  s := public.login_state();
  perform test.assert((s ->> 'day')::int = 0 and (s ->> 'claimable')::boolean, 'day 1 waiting');
  r := public.login_claim();
  perform test.assert((select w.coins from public.wallets w) = 200, 'day 1 paid');
  perform test.assert(not (public.login_state() ->> 'claimable')::boolean, 'claimed today');
  perform test.assert_raises($q$select public.login_claim()$q$, 'already claimed', 'once a day');
end $$;
reset role;
update public.user_login_calendar set last_claim = public.israel_today() - 1 where user_id = (select a from ids);
set local role authenticated;
do $$
declare a uuid := (select ids.a from ids); r jsonb;
begin
  perform test.login(a);
  r := public.login_claim();
  perform test.assert((r ->> 'day')::int = 1 and r #>> '{reward,kind}' = 'gems', 'consecutive day advances');
end $$;
reset role;
update public.user_login_calendar set last_claim = public.israel_today() - 3 where user_id = (select a from ids);
set local role authenticated;
do $$
declare a uuid := (select ids.a from ids);
begin
  perform test.login(a);
  perform test.assert((public.login_state() ->> 'day')::int = 2, 'a gap keeps going: day 3 next');
end $$;
reset role;
-- day 21: three VIP days
update public.user_login_calendar set day_index = 19, last_claim = public.israel_today() - 1 where user_id = (select a from ids);
set local role authenticated;
do $$
declare a uuid := (select ids.a from ids); r jsonb;
begin
  perform test.login(a);
  r := public.login_claim();
  perform test.assert((r ->> 'day')::int = 20 and r #>> '{reward,kind}' = 'vip_days', 'day 21 is VIP');
end $$;
reset role;
select test.assert((select vip_until from public.user_entitlements where user_id = (select a from ids)) > now() + interval '2 days', 'VIP extended');
-- after day 30 the month starts again
update public.user_login_calendar set day_index = 29, last_claim = public.israel_today() - 1 where user_id = (select a from ids);
set local role authenticated;
do $$
begin
  perform test.login((select ids.a from ids));
  perform test.assert((public.login_state() ->> 'day')::int = 0, 'after day 30: day 1');
end $$;
rollback;
