-- 0.3.2: offer bundles in the shop — a one-time starter pack (from the second day) and a Hanukkah pack
-- (only during the holiday). Each can be bought once per account. Old app versions call store_state()
-- and never see them (their product list doesn't know the 'bundle' kind); 0.3.2 calls store_state(true).

update public.app_config set value = (
  select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(value) e where e ->> 'kind' <> 'bundle'
) || '[
  {"sku": "starter_pack", "kind": "bundle", "amount": 0, "title": "חבילת פתיחה", "badge": "פעם אחת בלבד",
   "once": true, "min_days": 1,
   "rewards": [{"kind": "coins", "amount": 3000}, {"kind": "gems", "amount": 60}, {"kind": "pack", "pack": "gold", "amount": 1}]},
  {"sku": "hanukkah_pack", "kind": "bundle", "amount": 0, "title": "חבילת חנוכה", "badge": "רק בחנוכה",
   "once": true, "from": "2026-12-04T14:00:00Z", "until": "2026-12-12T22:00:00Z",
   "rewards": [{"kind": "coins", "amount": 5000}, {"kind": "gems", "amount": 100}, {"kind": "pack", "pack": "legendary", "amount": 1}]}
]'::jsonb
where key = 'store.products';

/** The products this player can see now: bundles only for new clients, once, in their window, after min_days. */
create or replace function public.store_products_for(p_user uuid, p_bundles boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(e order by ord), '[]'::jsonb)
    from public.app_config c, jsonb_array_elements(c.value) with ordinality as x(e, ord)
   where c.key = 'store.products'
     and (e ->> 'kind' <> 'bundle' or (
          p_bundles
          and (e ->> 'from' is null or (e ->> 'from')::timestamptz <= now())
          and (e ->> 'until' is null or (e ->> 'until')::timestamptz > now())
          and (e ->> 'min_days' is null or exists (
                select 1 from auth.users u where u.id = p_user
                   and u.created_at <= now() - make_interval(days => (e ->> 'min_days')::int)))
          and not (coalesce((e ->> 'once')::boolean, false)
                   and exists (select 1 from public.purchases p where p.user_id = p_user and p.sku = e ->> 'sku'))))
$$;
revoke all on function public.store_products_for(uuid, boolean) from public, anon, authenticated;

create or replace function public.store_state(p_bundles boolean) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := public.require_user();
  v_e   public.user_entitlements;
begin
  select * into v_e from public.user_entitlements where user_id = v_uid;
  return jsonb_build_object(
    'products', public.store_products_for(v_uid, coalesce(p_bundles, false)),
    'no_ads', coalesce(v_e.no_ads, false),
    'vip_until', v_e.vip_until,
    'free_pack_today', not exists (select 1 from public.ad_claims where user_id = v_uid and kind = 'free_pack' and ref = public.israel_today()::text),
    'vip_daily_today', not exists (select 1 from public.ad_claims where user_id = v_uid and kind = 'vip_daily' and ref = public.israel_today()::text),
    'ad_free', public.has_ad_free(v_uid),
    'sub', case when v_e.sub_sku is not null then jsonb_build_object(
      'sku', v_e.sub_sku,
      'state', case v_e.sub_state
                 when 'SUBSCRIPTION_STATE_ACTIVE' then 'active'
                 when 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD' then 'grace'
                 when 'SUBSCRIPTION_STATE_ON_HOLD' then 'on_hold'
                 when 'SUBSCRIPTION_STATE_PAUSED' then 'paused'
                 when 'SUBSCRIPTION_STATE_CANCELED' then 'canceled'
                 else 'expired' end,
      'expires_at', v_e.sub_expires_at,
      'auto_renew', coalesce(v_e.sub_auto_renew, v_e.sub_state = 'SUBSCRIPTION_STATE_ACTIVE')) end);
end $$;
revoke all on function public.store_state(boolean) from public, anon;
grant execute on function public.store_state(boolean) to authenticated;

-- old clients: same answer as before, without bundles
create or replace function public.store_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.store_state(false)
$$;
revoke all on function public.store_state() from public, anon;
grant execute on function public.store_state() to authenticated;

create or replace function public.grant_purchase(p_user uuid, p_sku text, p_token text, p_order text, p_raw jsonb, p_expiry timestamptz default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_p     jsonb;
  v_prev  public.purchases;
  v_x     jsonb;
  i       integer := 0;
begin
  select e into v_p from public.app_config c, jsonb_array_elements(c.value) e where c.key = 'store.products' and e ->> 'sku' = p_sku;
  if v_p is null then raise exception 'invalid_input: sku' using errcode = '22023'; end if;
  select * into v_prev from public.purchases where purchase_token = p_token;
  if found then
    if v_prev.user_id <> p_user then raise exception 'not_authorized' using errcode = '42501'; end if;
    if v_p ->> 'kind' = 'vip' then
      perform public.sub_apply(p_user, p_sku, p_token, p_order, coalesce(p_raw ->> 'subscriptionState', 'SUBSCRIPTION_STATE_ACTIVE'), p_expiry,
        (p_raw -> 'lineItems' -> 0 -> 'autoRenewingPlan' ->> 'autoRenewEnabled')::boolean);
    end if;
    return jsonb_build_object('granted', false, 'duplicate', true);
  end if;

  insert into public.purchases (user_id, sku, purchase_token, order_id, raw) values (p_user, p_sku, p_token, p_order, p_raw);
  insert into public.user_entitlements (user_id) values (p_user) on conflict (user_id) do nothing;

  case v_p ->> 'kind'
    when 'coins' then
      perform public.ledger_apply(p_user, 'coins', (v_p ->> 'amount')::bigint, 'purchase', 'purchase', p_token, 'iap:' || p_token);
    when 'gems' then
      perform public.ledger_apply(p_user, 'gems', (v_p ->> 'amount')::bigint, 'purchase', 'purchase', p_token, 'iap:' || p_token);
    when 'no_ads' then
      update public.user_entitlements set no_ads = true, updated_at = now() where user_id = p_user;
    when 'vip' then
      perform public.sub_apply(p_user, p_sku, p_token, p_order, coalesce(p_raw ->> 'subscriptionState', 'SUBSCRIPTION_STATE_ACTIVE'),
        coalesce(p_expiry, now() + interval '30 days'),
        (p_raw -> 'lineItems' -> 0 -> 'autoRenewingPlan' ->> 'autoRenewEnabled')::boolean);
    when 'bundle' then
      for v_x in select x from jsonb_array_elements(coalesce(v_p -> 'rewards', '[]')) x loop
        i := i + 1;
        perform public.grant_reward(p_user, v_x, 'iap:' || p_token || ':' || i);
      end loop;
    else
      raise exception 'invalid_input: kind' using errcode = '22023';
  end case;
  return jsonb_build_object('granted', true, 'sku', p_sku);
end $$;
revoke all on function public.grant_purchase(uuid, text, text, text, jsonb, timestamptz) from public, anon, authenticated;
