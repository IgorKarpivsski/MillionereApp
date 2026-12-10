-- 0.4.1: five new knowledge worlds. The questions arrive through the kids import
-- (content/kids/batches/2026-12-new-worlds.jsonl): new questions plus questions moved here
-- from science, culture, israel, history, geography and people with their ids kept.
insert into public.question_categories (slug, name_he, sort, world) values
  ('body', 'גוף האדם', 116, 'body'),
  ('hebrew', 'עברית ושפה', 117, 'hebrew'),
  ('inventions', 'המצאות', 118, 'inventions'),
  ('transport', 'תחבורה', 119, 'transport'),
  ('english', 'אנגלית', 120, 'english')
on conflict (slug) do update set world = excluded.world, name_he = excluded.name_he;

update public.app_config
   set value = value || '[{"slug": "body", "name": "גוף האדם", "icon": "heart", "color": "#F2546B", "levels": 10, "active": true},
                          {"slug": "hebrew", "name": "עברית ושפה", "icon": "aleph", "color": "#18B5A8", "levels": 12, "active": true},
                          {"slug": "inventions", "name": "המצאות", "icon": "bulb", "color": "#F2A81D", "levels": 6, "active": true},
                          {"slug": "transport", "name": "תחבורה", "icon": "car", "color": "#2D9CDB", "levels": 8, "active": true},
                          {"slug": "english", "name": "אנגלית", "icon": "abc", "color": "#3A5BE0", "levels": 8, "active": true}]'::jsonb
 where key = 'worlds' and not value @> '[{"slug": "body"}]';
