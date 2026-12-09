-- 0.4.0: the login calendar becomes a 30-day month of prizes that grow toward the end
-- (days 7, 14, 21 and 30 are the big ones). A missed day no longer starts over: the next
-- visit simply opens the next square. After day 30 it starts again from day 1.
-- New reward kind 'vip_days' (VIP extended by N days) for the calendar's top prizes.

update public.app_config set value = '[
  {"kind": "coins", "amount": 200},
  {"kind": "gems", "amount": 10},
  {"kind": "pack", "pack": "silver", "amount": 1},
  {"kind": "coins", "amount": 400},
  {"kind": "tickets", "amount": 3},
  {"kind": "gems", "amount": 20},
  {"kind": "pack", "pack": "gold", "amount": 1},
  {"kind": "coins", "amount": 500},
  {"kind": "pack", "pack": "silver", "amount": 1},
  {"kind": "gems", "amount": 25},
  {"kind": "tickets", "amount": 5},
  {"kind": "coins", "amount": 800},
  {"kind": "pack", "pack": "gold", "amount": 1},
  {"kind": "pack", "pack": "legendary", "amount": 1},
  {"kind": "coins", "amount": 1000},
  {"kind": "gems", "amount": 30},
  {"kind": "pack", "pack": "gold", "amount": 1},
  {"kind": "tickets", "amount": 5},
  {"kind": "coins", "amount": 1200},
  {"kind": "gems", "amount": 40},
  {"kind": "vip_days", "amount": 3},
  {"kind": "coins", "amount": 1500},
  {"kind": "pack", "pack": "gold", "amount": 1},
  {"kind": "gems", "amount": 50},
  {"kind": "tickets", "amount": 8},
  {"kind": "coins", "amount": 2000},
  {"kind": "pack", "pack": "legendary", "amount": 1},
  {"kind": "gems", "amount": 75},
  {"kind": "pack", "pack": "gold", "amount": 2},
  {"kind": "vip_days", "amount": 7}
]'::jsonb
where key = 'login.calendar';

alter table public.user_login_calendar drop constraint if exists user_login_calendar_day_index_check;
alter table public.user_login_calendar add constraint user_login_calendar_day_index_check check (day_index between 0 and 59);

create or replace function public.grant_reward(p_user uuid, p_r jsonb, p_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_amt integer := coalesce((p_r ->> 'amount')::int, 1);
begin
  case p_r ->> 'kind'
    when 'coins' then perform public.ledger_apply(p_user, 'coins', v_amt, 'reward', 'reward', p_key, p_key || ':c');
    when 'gems'  then perform public.ledger_apply(p_user, 'gems', v_amt, 'reward', 'reward', p_key, p_key || ':g');
    when 'dust'  then perform public.ledger_apply(p_user, 'dust', v_amt, 'reward', 'reward', p_key, p_key || ':d');
    when 'pack'  then perform public.grant_pack_token(p_user, p_r ->> 'pack', v_amt);
    when 'tickets' then perform public.energy_add(p_user, v_amt);
    when 'boost' then perform public.boost_add(p_user, p_r ->> 'boost', v_amt);
    when 'cosmetic' then
      insert into public.user_cosmetics (user_id, item, source) values (p_user, p_r ->> 'item', p_key) on conflict do nothing;
    when 'vip_days' then
      insert into public.user_entitlements as e (user_id, vip_until) values (p_user, now() + make_interval(days => v_amt))
        on conflict (user_id) do update
          set vip_until = greatest(coalesce(e.vip_until, now()), now()) + make_interval(days => v_amt), updated_at = now();
    else raise exception 'invalid_input: reward kind' using errcode = '22023';
  end case;
end $$;
revoke all on function public.grant_reward(uuid, jsonb, text) from public, anon, authenticated;

create or replace function public.login_state() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid   uuid := public.require_user();
  v_today date := public.israel_today();
  v_row   public.user_login_calendar;
  v_days  jsonb := (select value from public.app_config where key = 'login.calendar');
  v_n     integer := greatest(jsonb_array_length(coalesce(v_days, '[]'::jsonb)), 1);
  v_next  smallint;
begin
  select * into v_row from public.user_login_calendar where user_id = v_uid;
  if not found or v_row.last_claim is null then
    v_next := 0;                                  -- first visit: day 1
  elsif v_row.last_claim = v_today then
    v_next := v_row.day_index;                    -- already claimed today
  else
    v_next := (v_row.day_index + 1) % v_n;        -- any later day: the next square, no reset
  end if;
  return jsonb_build_object(
    'days', v_days,
    'day', v_next,
    'claimable', coalesce(v_row.last_claim, v_today - 1) <> v_today);
end $$;
revoke all on function public.login_state() from public, anon;
grant execute on function public.login_state() to authenticated;
