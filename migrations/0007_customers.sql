-- Customer cards (2026-12-23). A deal points at its customer and at whoever brought them, instead of keeping their names as text.
-- Every name in the existing deals, the recycle bin included, becomes one card. Names that differ stay apart and can be merged by hand.
CREATE TABLE customer_sources (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'customer_source' CHECK (kind = 'customer_source'),
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  position INTEGER NOT NULL,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kind, normalized_name)
);
INSERT INTO customer_sources (id, name, normalized_name, position, is_system) VALUES
  ('source-referral', 'הפניה', 'הפניה', 0, 1),
  ('source-instagram', 'אינסטגרם', 'אינסטגרם', 1, 0),
  ('source-facebook', 'פייסבוק', 'פייסבוק', 2, 0),
  ('source-google', 'גוגל', 'גוגל', 3, 0),
  ('source-personal', 'היכרות אישית', 'היכרות אישית', 4, 0),
  ('source-other', 'אחר', 'אחר', 5, 0);

-- Two different people may have the same name, so it is not unique.
CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  source_id TEXT REFERENCES customer_sources (id),
  details_waived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
-- Written once and read from both sides, so the two cards always match.
CREATE TABLE customer_referrals (
  customer_id TEXT NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  referrer_id TEXT NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (customer_id, referrer_id),
  CHECK (customer_id <> referrer_id)
);
CREATE INDEX referrals_by_referrer ON customer_referrals (referrer_id);
ALTER TABLE deals ADD COLUMN customer_id TEXT REFERENCES customers (id);
ALTER TABLE deals ADD COLUMN referrer_id TEXT REFERENCES customers (id);

-- Every name with its comparison key: the same rules as normalizeName in shared/model.ts, for the letters SQLite knows.
CREATE TABLE deal_names (deal_id TEXT NOT NULL, role TEXT NOT NULL, name TEXT NOT NULL, key TEXT NOT NULL, at TEXT NOT NULL, card_id TEXT);
INSERT INTO deal_names (deal_id, role, name, key, at)
  SELECT id, 'customer', customer_name, customer_name, created_at FROM deals
  UNION ALL SELECT id, 'referrer', referrer_name, referrer_name, created_at FROM deals WHERE referrer_name <> '';
UPDATE deal_names SET key = lower(replace(replace(replace(replace(replace(replace(replace(replace(replace(key,
  char(1523), ''''), char(8216), ''''), char(8217), ''''), char(96), ''''), char(180), ''''),
  char(1524), '"'), char(8220), '"'), char(8221), '"'), char(8222), '"'));
INSERT INTO customers (id, name, created_at, updated_at)
  SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-8' || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
    name, min(at), min(at) FROM deal_names GROUP BY key;
UPDATE deal_names SET card_id = (SELECT c.id FROM customers AS c JOIN deal_names AS n ON n.name = c.name WHERE n.key = deal_names.key LIMIT 1);
UPDATE deals SET
  customer_id = (SELECT card_id FROM deal_names WHERE deal_id = deals.id AND role = 'customer'),
  referrer_id = (SELECT card_id FROM deal_names WHERE deal_id = deals.id AND role = 'referrer');
DROP TABLE deal_names;

-- The first deal that names who brought the customer decides the card. Others stay in their deals only.
INSERT INTO customer_referrals (customer_id, referrer_id, created_at)
  SELECT customer_id, referrer_id, created_at FROM (
    SELECT customer_id, referrer_id, created_at, row_number() OVER (PARTITION BY customer_id ORDER BY deal_date, created_at, id) AS place
    FROM deals WHERE referrer_id IS NOT NULL AND referrer_id <> customer_id
  ) WHERE place = 1;
UPDATE customers SET source_id = 'source-referral' WHERE id IN (SELECT customer_id FROM customer_referrals);

ALTER TABLE deals DROP COLUMN customer_name;
ALTER TABLE deals DROP COLUMN referrer_name;
CREATE INDEX deals_by_customer ON deals (customer_id);
CREATE INDEX deals_by_referrer ON deals (referrer_id);
