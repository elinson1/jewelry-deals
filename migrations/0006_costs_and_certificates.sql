-- Second round of fixes (2026-12-23).
-- Certificate types become a fourth list. Gold cost can be per gram, stones are priced per group, and a referral cost is added.
-- Labor cost is removed with its values. A stones cost entered for the whole deal moves to its first stone group,
-- or to the extra costs when the deal has no stones, so no deal changes its total cost except by the labor cost.
-- Certificate types are a list like the others, in a table of their own: the kinds of list_values are fixed by a CHECK,
-- and SQLite can change it only by building that table again, which the deals that refer to it do not allow.
CREATE TABLE certificate_types (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'certificate_type' CHECK (kind = 'certificate_type'),
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  position INTEGER NOT NULL,
  is_hidden INTEGER NOT NULL DEFAULT 0,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (kind, normalized_name)
);
INSERT INTO certificate_types (id, name, normalized_name, position) VALUES
  ('cert-gia', 'GIA', 'gia', 0),
  ('cert-igi', 'IGI', 'igi', 1),
  ('cert-hrd', 'HRD', 'hrd', 2),
  ('cert-grs', 'GRS', 'grs', 3);

ALTER TABLE deals ADD COLUMN certificate_type_id TEXT REFERENCES certificate_types (id);
-- 'per_gram': gold_cost is the price of one gram, and the cost is that times gold_weight.
ALTER TABLE deals ADD COLUMN gold_cost_basis TEXT NOT NULL DEFAULT 'total' CHECK (gold_cost_basis IN ('total', 'per_gram'));
-- Paid to whoever brought the customer: an amount, or a percent of the price (x 100, so 1050 is 10.5%).
ALTER TABLE deals ADD COLUMN referral_basis TEXT NOT NULL DEFAULT 'amount' CHECK (referral_basis IN ('amount', 'percent'));
ALTER TABLE deals ADD COLUMN referral_cost_amount INTEGER CHECK (referral_cost_amount >= 0);
ALTER TABLE deals ADD COLUMN referral_cost_currency TEXT CHECK (referral_cost_currency IN ('ILS', 'USD'));
ALTER TABLE deals ADD COLUMN referral_percent INTEGER CHECK (referral_percent BETWEEN 0 AND 10000);
ALTER TABLE deals ADD COLUMN referrer_name TEXT NOT NULL DEFAULT '';

-- 'per_carat': cost is the price of one carat, and the group's cost is that times the group's total weight.
ALTER TABLE stones ADD COLUMN cost_amount INTEGER CHECK (cost_amount >= 0);
ALTER TABLE stones ADD COLUMN cost_currency TEXT CHECK (cost_currency IN ('ILS', 'USD'));
ALTER TABLE stones ADD COLUMN cost_basis TEXT NOT NULL DEFAULT 'total' CHECK (cost_basis IN ('total', 'per_carat'));
ALTER TABLE stones ADD COLUMN has_certificate INTEGER NOT NULL DEFAULT 0;
ALTER TABLE stones ADD COLUMN certificate_type_id TEXT REFERENCES certificate_types (id);
ALTER TABLE stones ADD COLUMN certificate_number TEXT NOT NULL DEFAULT '';

UPDATE stones SET cost_amount = d.stones_cost_amount, cost_currency = d.stones_cost_currency
  FROM deals AS d
  WHERE d.id = stones.deal_id AND d.stones_cost_amount IS NOT NULL
    AND stones.position = (SELECT min(position) FROM stones AS s WHERE s.deal_id = d.id);

UPDATE deals SET
  extra_cost_amount = CASE
    WHEN extra_cost_amount IS NULL OR extra_cost_currency = stones_cost_currency THEN coalesce(extra_cost_amount, 0) + stones_cost_amount
    WHEN stones_cost_currency = 'USD' THEN extra_cost_amount + CAST(round(stones_cost_amount * usd_rate / 10000.0) AS INTEGER)
    ELSE extra_cost_amount + CAST(round(stones_cost_amount * 10000.0 / usd_rate) AS INTEGER) END,
  extra_cost_currency = coalesce(extra_cost_currency, stones_cost_currency),
  extra_cost_details = CASE WHEN extra_cost_details = '' THEN 'עלות אבנים' ELSE extra_cost_details || ', עלות אבנים' END
  WHERE stones_cost_amount IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stones WHERE stones.deal_id = deals.id);

ALTER TABLE deals DROP COLUMN labor_cost_amount;
ALTER TABLE deals DROP COLUMN labor_cost_currency;
ALTER TABLE deals DROP COLUMN stones_cost_amount;
ALTER TABLE deals DROP COLUMN stones_cost_currency;
