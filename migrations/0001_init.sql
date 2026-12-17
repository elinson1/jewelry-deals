-- Amounts: agorot or cents. Gold: 1/100 gram. Stones: 1/1000 carat. Rate: x 10,000.
CREATE TABLE list_values (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('jewelry_type', 'stone_type', 'shape')),
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  position INTEGER NOT NULL,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kind, normalized_name)
);

CREATE TABLE deals (
  id TEXT PRIMARY KEY,
  deal_date TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  is_part_of_larger_deal INTEGER NOT NULL DEFAULT 0,
  price_amount INTEGER NOT NULL CHECK (price_amount >= 0),
  price_currency TEXT NOT NULL CHECK (price_currency IN ('ILS', 'USD')),
  cost_mode TEXT NOT NULL CHECK (cost_mode IN ('breakdown', 'total')),
  total_cost_amount INTEGER CHECK (total_cost_amount >= 0),
  total_cost_currency TEXT CHECK (total_cost_currency IN ('ILS', 'USD')),
  gold_cost_amount INTEGER CHECK (gold_cost_amount >= 0),
  gold_cost_currency TEXT CHECK (gold_cost_currency IN ('ILS', 'USD')),
  stones_cost_amount INTEGER CHECK (stones_cost_amount >= 0),
  stones_cost_currency TEXT CHECK (stones_cost_currency IN ('ILS', 'USD')),
  labor_cost_amount INTEGER CHECK (labor_cost_amount >= 0),
  labor_cost_currency TEXT CHECK (labor_cost_currency IN ('ILS', 'USD')),
  extra_cost_amount INTEGER CHECK (extra_cost_amount >= 0),
  extra_cost_currency TEXT CHECK (extra_cost_currency IN ('ILS', 'USD')),
  extra_cost_details TEXT NOT NULL DEFAULT '',
  usd_rate INTEGER NOT NULL CHECK (usd_rate > 0),
  usd_rate_date TEXT,
  usd_rate_source TEXT NOT NULL CHECK (usd_rate_source IN ('boi', 'manual')),
  jewelry_type_id TEXT NOT NULL REFERENCES list_values (id),
  description TEXT NOT NULL DEFAULT '',
  gold_weight INTEGER NOT NULL CHECK (gold_weight > 0),
  gold_karat INTEGER NOT NULL,
  gold_color TEXT NOT NULL,
  has_certificate INTEGER NOT NULL DEFAULT 0,
  certificate_number TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK ((cost_mode = 'total') = (total_cost_amount IS NOT NULL))
);
CREATE INDEX deals_by_date ON deals (deal_date);

CREATE TABLE stones (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL REFERENCES deals (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  stone_type_id TEXT NOT NULL REFERENCES list_values (id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  weight_each INTEGER NOT NULL CHECK (weight_each > 0),
  origin TEXT NOT NULL,
  shape_id TEXT NOT NULL REFERENCES list_values (id),
  color TEXT NOT NULL DEFAULT '',
  clarity TEXT NOT NULL DEFAULT '',
  cut TEXT NOT NULL DEFAULT ''
);
CREATE INDEX stones_by_deal ON stones (deal_id);

INSERT INTO list_values (id, kind, name, normalized_name, position, is_system) VALUES
  ('type-ring', 'jewelry_type', 'טבעת', 'טבעת', 0, 0),
  ('type-necklace', 'jewelry_type', 'שרשרת', 'שרשרת', 1, 0),
  ('type-earrings', 'jewelry_type', 'עגילים', 'עגילים', 2, 0),
  ('type-bracelet', 'jewelry_type', 'צמיד', 'צמיד', 3, 0),
  ('stone-diamond', 'stone_type', 'יהלום', 'יהלום', 0, 1),
  ('stone-sapphire', 'stone_type', 'ספיר', 'ספיר', 1, 0),
  ('stone-emerald', 'stone_type', 'אמרלד', 'אמרלד', 2, 0),
  ('stone-ruby', 'stone_type', 'רובי', 'רובי', 3, 0),
  ('shape-round', 'shape', 'עגול', 'עגול', 0, 0),
  ('shape-princess', 'shape', 'פרינסס', 'פרינסס', 1, 0),
  ('shape-oval', 'shape', 'אובל', 'אובל', 2, 0),
  ('shape-cushion', 'shape', 'קושן', 'קושן', 3, 0),
  ('shape-emerald', 'shape', 'אמרלד', 'אמרלד', 4, 0),
  ('shape-pear', 'shape', 'טיפה', 'טיפה', 5, 0),
  ('shape-marquise', 'shape', 'מרקיזה', 'מרקיזה', 6, 0),
  ('shape-radiant', 'shape', 'רדיאנט', 'רדיאנט', 7, 0),
  ('shape-asscher', 'shape', 'אשר', 'אשר', 8, 0),
  ('shape-heart', 'shape', 'לב', 'לב', 9, 0);
