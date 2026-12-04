-- =====================================================================
-- Seed: 6 divisions, one parameter-driven product each, options, tiers, templates.
-- Run after 0001_init.sql. Prices in paise (₹1 = 100 paise).
-- =====================================================================

insert into public.divisions (slug, name, tagline, sort_order) values
  ('labels-stickers', 'Labels & Stickers',     'Any size, any shape, from 10 pieces', 1),
  ('race-numbers',    'Race & Event Numbers',  'Personalised bibs from your entry CSV', 2),
  ('mtb-boards',      'MTB Boards',            'Tough number boards for every rider', 3),
  ('stamps',          'Stamps',                'Self-inking stamps, crisp every time', 4),
  ('trophies',        'Trophies',              'Engraved acrylic awards', 5),
  ('laser-cut',       'Laser-Cut Work',        'Signs and shapes cut to the millimetre', 6);

-- Products ------------------------------------------------------------
insert into public.products
  (division_id, slug, name, description, pricing_model, base_price_paise, price_per_cm2_paise,
   min_width_mm, max_width_mm, min_height_mm, max_height_mm, default_width_mm, default_height_mm,
   min_qty, bleed_mm, dpi, supports_csv)
select d.id, p.slug, p.name, p.description, p.model::public.pricing_model, p.base, p.rate,
       p.min_w, p.max_w, p.min_h, p.max_h, p.def_w, p.def_h, p.min_qty, p.bleed, 300, p.csv
from (values
  ('labels-stickers', 'custom-labels',   'Custom Labels & Stickers', 'Die-cut or kiss-cut labels in any size.',      'area',  200,  8,  20, 300,  20, 300,  50,  50, 10, 2, false),
  ('race-numbers',    'race-bibs',       'Race Bibs',                'Tear-proof bibs, personalised per runner.',    'area', 1500,  5, 100, 300, 100, 250, 210, 148, 20, 3, true),
  ('mtb-boards',      'mtb-number-board','MTB Number Boards',        'Rigid boards with cable-tie holes.',           'area', 9000, 20, 150, 300, 120, 250, 200, 180, 10, 3, true),
  ('stamps',          'self-inking-stamp','Self-inking Stamp',       'Custom text and logo stamp.',                  'unit',45000,  0,  20,  80,  10,  40,  47,  18,  1, 0, false),
  ('trophies',        'acrylic-trophy',  'Acrylic Trophy',           'Clear acrylic award with printed artwork.',    'unit',89900,  0,  80, 200, 150, 250, 120, 200,  1, 0, false),
  ('laser-cut',       'acrylic-sign',    'Laser-cut Acrylic Sign',   'Signs cut and engraved from acrylic or wood.', 'area', 5000, 60,  50, 600,  50, 600, 300, 200,  1, 0, false)
) as p(division_slug, slug, name, description, model, base, rate, min_w, max_w, min_h, max_h, def_w, def_h, min_qty, bleed, csv)
join public.divisions d on d.slug = p.division_slug;

-- Option groups -------------------------------------------------------
insert into public.option_groups (product_id, key, label, sort_order)
select pr.id, g.key, g.label, g.sort_order
from (values
  ('custom-labels',     'material', 'Material',     1),
  ('custom-labels',     'finish',   'Finish',       2),
  ('race-bibs',         'material', 'Material',     1),
  ('mtb-number-board',  'material', 'Board',        1),
  ('self-inking-stamp', 'ink',      'Ink colour',   1),
  ('self-inking-stamp', 'mount',    'Stamp size',   2),
  ('acrylic-trophy',    'height',   'Height',       1),
  ('acrylic-trophy',    'print',    'Artwork print',2),
  ('acrylic-sign',      'material', 'Material',     1)
) as g(product_slug, key, label, sort_order)
join public.products pr on pr.slug = g.product_slug;

-- Option values (multiplier, or flat paise per unit) -------------------
insert into public.option_values (group_id, label, modifier_type, modifier_value, is_default, sort_order)
select og.id, v.label, v.mtype::public.modifier_type, v.mval, v.is_default, v.sort_order
from (values
  ('custom-labels',     'material', 'White vinyl',          'multiplier', 1.000, true,  1),
  ('custom-labels',     'material', 'Clear vinyl',          'multiplier', 1.150, false, 2),
  ('custom-labels',     'material', 'Chrome',               'multiplier', 1.600, false, 3),
  ('custom-labels',     'material', 'Paper',                'multiplier', 0.800, false, 4),
  ('custom-labels',     'finish',   'Gloss',                'flat',       0,     true,  1),
  ('custom-labels',     'finish',   'Matte lamination',     'flat',       50,    false, 2),
  ('race-bibs',         'material', 'Tyvek',                'multiplier', 1.000, true,  1),
  ('race-bibs',         'material', 'Waterproof synthetic', 'multiplier', 1.250, false, 2),
  ('mtb-number-board',  'material', '1 mm PVC',             'multiplier', 1.000, true,  1),
  ('mtb-number-board',  'material', '2 mm polypropylene',   'multiplier', 1.300, false, 2),
  ('self-inking-stamp', 'ink',      'Black',                'flat',       0,     true,  1),
  ('self-inking-stamp', 'ink',      'Blue',                 'flat',       0,     false, 2),
  ('self-inking-stamp', 'ink',      'Red',                  'flat',       0,     false, 3),
  ('self-inking-stamp', 'mount',    'Small (38 x 14 mm)',   'flat',       0,     true,  1),
  ('self-inking-stamp', 'mount',    'Medium (47 x 18 mm)',  'flat',       10000, false, 2),
  ('self-inking-stamp', 'mount',    'Large (58 x 22 mm)',   'flat',       20000, false, 3),
  ('acrylic-trophy',    'height',   '150 mm',               'flat',       0,     true,  1),
  ('acrylic-trophy',    'height',   '200 mm',               'flat',       30000, false, 2),
  ('acrylic-trophy',    'height',   '250 mm',               'flat',       60000, false, 3),
  ('acrylic-trophy',    'print',    'Single colour',        'flat',       0,     true,  1),
  ('acrylic-trophy',    'print',    'Full colour',          'flat',       15000, false, 2),
  ('acrylic-sign',      'material', '3 mm acrylic',         'multiplier', 1.000, true,  1),
  ('acrylic-sign',      'material', '5 mm acrylic',         'multiplier', 1.400, false, 2),
  ('acrylic-sign',      'material', '6 mm plywood',         'multiplier', 0.900, false, 3)
) as v(product_slug, group_key, label, mtype, mval, is_default, sort_order)
join public.products pr on pr.slug = v.product_slug
join public.option_groups og on og.product_id = pr.id and og.key = v.group_key;

-- Volume discounts: global from 100 units, trophies have their own ------
insert into public.quantity_tiers (product_id, min_qty, discount_pct) values
  (null, 100, 10), (null, 250, 15), (null, 500, 20);

insert into public.quantity_tiers (product_id, min_qty, discount_pct)
select id, t.min_qty, t.pct from public.products,
  (values (10, 5), (25, 10), (50, 15)) as t(min_qty, pct)
where slug = 'acrylic-trophy';

-- Templates: print areas (mm from trim top-left) + placeholders ----------
insert into public.templates (product_id, name, width_mm, height_mm, print_area, placeholders, is_default)
select pr.id, t.name, t.w, t.h, t.area::jsonb, t.ph::jsonb, true
from (values
  ('custom-labels', 'Round-corner label', 50, 50,
   '{"x":3,"y":3,"w":44,"h":44}',
   '[{"id":"title","type":"text","x":5,"y":18,"w":40,"h":14,"text":"Your brand","font":"Inter-Bold","sizePt":20,"color":"#111111","align":"center","rotation":0,"fit":{"mode":"shrink","minPt":8,"maxPt":28,"minTrackingPt":-0.5}}]'),
  ('race-bibs', 'A5 race bib', 210, 148,
   '{"x":10,"y":10,"w":190,"h":128}',
   '[{"id":"number","type":"text","x":15,"y":30,"w":180,"h":70,"text":"1234","font":"Oswald-Bold","sizePt":180,"color":"#111111","align":"center","rotation":0,"placeholderKey":"number","fit":{"mode":"shrink","minPt":60,"maxPt":200,"minTrackingPt":-4}},
     {"id":"name","type":"text","x":15,"y":104,"w":180,"h":22,"text":"RUNNER NAME","font":"Inter-Bold","sizePt":36,"color":"#111111","align":"center","rotation":0,"placeholderKey":"name","fit":{"mode":"shrink","minPt":12,"maxPt":40,"minTrackingPt":-1}}]'),
  ('mtb-number-board', 'Standard MTB board', 200, 180,
   '{"x":15,"y":25,"w":170,"h":140}',
   '[{"id":"number","type":"text","x":20,"y":50,"w":160,"h":90,"text":"77","font":"Oswald-Bold","sizePt":220,"color":"#111111","align":"center","rotation":0,"placeholderKey":"number","fit":{"mode":"shrink","minPt":80,"maxPt":260,"minTrackingPt":-4}}]'),
  ('self-inking-stamp', 'Rectangular stamp', 47, 18,
   '{"x":1.5,"y":1.5,"w":44,"h":15}',
   '[{"id":"line1","type":"text","x":2,"y":3,"w":43,"h":6,"text":"COMPANY NAME","font":"Inter-Bold","sizePt":12,"color":"#111111","align":"center","rotation":0,"fit":{"mode":"shrink","minPt":6,"maxPt":14,"minTrackingPt":-0.3}},
     {"id":"line2","type":"text","x":2,"y":10,"w":43,"h":5,"text":"Pune, Maharashtra","font":"Inter-Regular","sizePt":8,"color":"#111111","align":"center","rotation":0,"fit":{"mode":"shrink","minPt":5,"maxPt":10,"minTrackingPt":-0.3}}]'),
  ('acrylic-trophy', 'Award plate', 120, 200,
   '{"x":10,"y":40,"w":100,"h":120}',
   '[{"id":"award","type":"text","x":12,"y":60,"w":96,"h":20,"text":"CHAMPION","font":"Oswald-Bold","sizePt":40,"color":"#111111","align":"center","rotation":0,"fit":{"mode":"shrink","minPt":16,"maxPt":48,"minTrackingPt":-1}}]'),
  ('acrylic-sign', 'Shop sign', 300, 200,
   '{"x":15,"y":15,"w":270,"h":170}',
   '[{"id":"sign","type":"text","x":20,"y":75,"w":260,"h":50,"text":"OPEN","font":"Inter-Bold","sizePt":96,"color":"#111111","align":"center","rotation":0,"fit":{"mode":"shrink","minPt":24,"maxPt":120,"minTrackingPt":-2}}]')
) as t(product_slug, name, w, h, area, ph)
join public.products pr on pr.slug = t.product_slug;

-- ---------------------------------------------------------------------
-- Admin user: sign up as admin@test.dh in the app first, then run:
--   update public.profiles set role = 'admin'
--   where id = (select id from auth.users where email = 'admin@test.dh');
-- ---------------------------------------------------------------------
