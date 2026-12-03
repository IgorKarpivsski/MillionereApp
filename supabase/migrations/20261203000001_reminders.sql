-- 0.3.2: reminder notifications that bring players back. Run every hour by pg_cron; each player gets at most
-- one reminder a day, only in the early evening (Israel), and only if they allow notifications on the device.
--   streak  - claimed yesterday, not today, streak of 2+ days: "your streak is in danger"
--   day2    - joined yesterday, hasn't played today: "today's gift is waiting"
--   idle3   - last game exactly 3 days ago: a question to come back to
--   event   - a special world (app_config 'event' -> special) opened in the last hour: one note to everyone
-- Texts live in app_config 'push.reminders' so they can change without a release.
-- The phone already schedules its own streak / gift / come-back reminders (features/reminders/plan.ts), so the
-- daily kinds here stay off ("daily": false) to avoid doubles; only the event note is sent from the server.

insert into public.app_config (key, value, is_public) values ('push.reminders', '{
  "enabled": true,
  "daily": false,
  "hour": 17,
  "streak": {"title": "🔥 הרצף שלך בסכנה!", "body": "{n} ימים ברצף – עוד כניסה אחת היום והרצף ממשיך, עם פרס בדרך."},
  "day2":   {"title": "🎁 המתנה של היום השני מחכה", "body": "העצלן שמר לך פרס כניסה. בוא לשחק סיבוב ולפתוח אותו!"},
  "idle3":  {"title": "🦥 שאלה קטנה בשבילך", "body": "איזה בעל חיים ישן הכי הרבה שעות ביממה? התשובה מחכה במשחק."},
  "event":  {"title": "🕎 עולם חנוכה נפתח!", "body": "8 ימים של מטבעות כפולים וטבלת אלופים מיוחדת. מי יהיה האלוף של חנוכה?"}
}'::jsonb, false)
on conflict (key) do nothing;

create or replace function public.push_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_cfg   jsonb := (select value from public.app_config where key = 'push.reminders');
  v_now   timestamp := now() at time zone 'Asia/Jerusalem';
  v_today date := (now() at time zone 'Asia/Jerusalem')::date;
  v_sent  integer := 0;
  r       record;
  v_ev    jsonb;
begin
  if v_cfg is null or not coalesce((v_cfg ->> 'enabled')::boolean, false) then return 0; end if;

  -- a special world that opened within the last hour: once per world, to every player with a device
  for v_ev in select e from jsonb_array_elements(coalesce((select value -> 'special' from public.app_config where key = 'event'), '[]')) e
               where (e ->> 'from')::timestamptz between now() - interval '1 hour' and now() loop
    for r in select distinct d.user_id from public.devices d
              where not exists (select 1 from public.push_outbox o where o.user_id = d.user_id and o.kind = 'event:' || (v_ev ->> 'world')) loop
      perform public.push_enqueue(r.user_id, 'event:' || (v_ev ->> 'world'), v_cfg -> 'event' ->> 'title', v_cfg -> 'event' ->> 'body',
                                  jsonb_build_object('route', '/world/' || (v_ev ->> 'world')));
      v_sent := v_sent + 1;
    end loop;
  end loop;

  if not coalesce((v_cfg ->> 'daily')::boolean, false) or extract(hour from v_now) <> coalesce((v_cfg ->> 'hour')::int, 17) then
    return v_sent;
  end if;

  for r in
    with players as (
      select d.user_id,
             (u.created_at at time zone 'Asia/Jerusalem')::date as joined,
             c.last_claim, c.streak,
             (select max((q.started_at at time zone 'Asia/Jerusalem')::date) from public.quiz_runs q where q.user_id = d.user_id) as last_play
        from (select distinct user_id from public.devices) d
        join auth.users u on u.id = d.user_id
        left join public.user_login_calendar c on c.user_id = d.user_id
       where not exists (select 1 from public.push_outbox o
                          where o.user_id = d.user_id and o.kind like 'remind:%'
                            and (o.created_at at time zone 'Asia/Jerusalem')::date = v_today)
    )
    select user_id,
           case
             when last_claim = v_today - 1 and streak >= 2 then 'streak'
             when joined = v_today - 1 and coalesce(last_play, joined) < v_today then 'day2'
             when last_play = v_today - 3 and coalesce(last_claim, last_play) < v_today then 'idle3'
           end as kind,
           streak
      from players
  loop
    continue when r.kind is null;
    perform public.push_enqueue(r.user_id, 'remind:' || r.kind,
      v_cfg -> r.kind ->> 'title',
      replace(v_cfg -> r.kind ->> 'body', '{n}', coalesce(r.streak, 0)::text),
      jsonb_build_object('route', case r.kind when 'streak' then '/streak' else '/' end));
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end $$;
revoke all on function public.push_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('push-reminders') where exists (select 1 from cron.job where jobname = 'push-reminders');
    perform cron.schedule('push-reminders', '5 * * * *', 'select public.push_reminders()');
  end if;
end $$;
