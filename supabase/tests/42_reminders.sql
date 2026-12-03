-- Reminder pushes: a streak in danger, the day-2 gift, 3 days away, a special world opening; one a day at most.
begin;
update public.app_config set value = '{"enabled": true, "project": "x", "quiet_from": 24, "quiet_to": 0}'::jsonb where key = 'push';
update public.app_config set value = value || jsonb_build_object('daily', true, 'hour', extract(hour from now() at time zone 'Asia/Jerusalem')::int) where key = 'push.reminders';
update public.app_config set value = jsonb_build_object('enabled', true, 'coins_mult', 2,
  'special', jsonb_build_array(jsonb_build_object('world', 'hanukkah', 'from', now() - interval '10 minutes', 'to', now() + interval '8 days')))
 where key = 'event';
create temp table ids as select test.new_user() as streaky, test.new_user() as fresh, test.new_user() as idle, test.new_user() as busy;
insert into public.devices (user_id, push_token, platform) select x, md5(x::text) || md5(x::text), 'android'
  from ids, unnest(array[streaky, fresh, idle, busy]) x;
-- streaky: claimed yesterday, 5-day streak
insert into public.user_login_calendar (user_id, day_index, last_claim, streak, best, run_start)
select streaky, 0, public.israel_today() - 1, 5, 5, public.israel_today() - 5 from ids;
-- fresh: joined yesterday
update auth.users set created_at = now() - interval '1 day' where id = (select fresh from ids);
-- idle: joined long ago, last game 3 days ago; busy: same but played today
update auth.users set created_at = now() - interval '20 days' where id in (select idle from ids union select busy from ids);
insert into public.quiz_runs (user_id, started_at) select idle, now() - interval '3 days' from ids;
insert into public.quiz_runs (user_id, started_at) select busy, now() from ids;

select test.assert(public.push_reminders() >= 7, 'event to all 4 + 3 reminders');
select test.assert((select count(*) from public.push_outbox where kind = 'event:hanukkah') = 4, 'event once to each');
select test.assert((select kind from public.push_outbox where user_id = (select streaky from ids) and kind like 'remind:%') = 'remind:streak', 'streak');
select test.assert((select body from public.push_outbox where kind = 'remind:streak') like '5 ימים%', 'streak count in text');
select test.assert((select kind from public.push_outbox where user_id = (select fresh from ids) and kind like 'remind:%') = 'remind:day2', 'day 2');
select test.assert((select kind from public.push_outbox where user_id = (select idle from ids) and kind like 'remind:%') = 'remind:idle3', 'idle 3');
select test.assert(not exists (select 1 from public.push_outbox where user_id = (select busy from ids) and kind like 'remind:%'), 'played today: nothing');
-- a second run the same hour sends nothing new
select test.assert(public.push_reminders() = 0, 'once a day, event once');
rollback;
