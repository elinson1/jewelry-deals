-- A group of stones can be weighed one stone at a time or all together.
-- weight is the number that was typed: of one stone ('each') or of the whole group ('group').
ALTER TABLE stones RENAME COLUMN weight_each TO weight;
ALTER TABLE stones ADD COLUMN weight_for TEXT NOT NULL DEFAULT 'each' CHECK (weight_for IN ('each', 'group'));
