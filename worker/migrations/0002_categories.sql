-- More categories. SQLite cannot change a CHECK, and rebuilding a table that others reference would cascade and
-- delete rows, so everything is copied into new tables. The old ones are left exactly as they are, as a fallback.
-- The Worker uses the _v2 tables from now on; erasing everything empties both.
-- category is one or two words of letters, so the next category needs no migration. Which words is checked by the Worker.
CREATE TABLE accounts_v2 (
  id TEXT PRIMARY KEY CHECK (length(id) = 36 AND id NOT GLOB '*[^0-9a-fA-F-]*'),
  bank TEXT NOT NULL CHECK (bank IN ('HDFC', 'ICICI', 'SBI', 'Axis', 'Kotak', 'Other'))
) STRICT;

CREATE TABLE imports_v2 (
  id TEXT PRIMARY KEY CHECK (length(id) = 36 AND id NOT GLOB '*[^0-9a-f-]*'),
  account_id TEXT NOT NULL REFERENCES accounts_v2 (id) ON DELETE CASCADE,
  period_start TEXT NOT NULL CHECK (period_start IS date(period_start)),
  period_end TEXT NOT NULL CHECK (period_end IS date(period_end) AND period_end >= period_start),
  reconciled INTEGER NOT NULL CHECK (reconciled IN (0, 1)),
  imported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    CHECK (imported_at GLOB '????-??-??T??:??:??.???Z' AND imported_at NOT GLOB '*[^0-9TZ:.-]*')
) STRICT;
CREATE INDEX imports_v2_account ON imports_v2 (account_id);

CREATE TABLE transactions_v2 (
  id TEXT PRIMARY KEY
    CHECK (id = account_id || '|' || date || '|' || amount_paise || '|' || direction || '|' || seq),
  account_id TEXT NOT NULL REFERENCES accounts_v2 (id) ON DELETE CASCADE,
  date TEXT NOT NULL CHECK (date IS date(date)),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  category TEXT NOT NULL CHECK (length(category) BETWEEN 3 AND 14 AND category GLOB '[A-Z][a-z]*[a-z]'
    AND substr(category, 2) NOT GLOB '*[^a-z ]*' AND category NOT GLOB '* * *'),
  seq INTEGER NOT NULL CHECK (seq BETWEEN 0 AND 999)
) STRICT, WITHOUT ROWID;

-- Which imports contain a transaction. Statements overlap, so undoing one must keep what another still covers.
CREATE TABLE import_rows_v2 (
  import_id TEXT NOT NULL REFERENCES imports_v2 (id) ON DELETE CASCADE,
  txn_id TEXT NOT NULL REFERENCES transactions_v2 (id) ON DELETE CASCADE,
  PRIMARY KEY (import_id, txn_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX import_rows_v2_txn ON import_rows_v2 (txn_id);

INSERT INTO accounts_v2 (id, bank) SELECT id, bank FROM accounts;
INSERT INTO imports_v2 (id, account_id, period_start, period_end, reconciled, imported_at)
  SELECT id, account_id, period_start, period_end, reconciled, imported_at FROM imports;
INSERT INTO transactions_v2 (id, account_id, date, amount_paise, direction, category, seq)
  SELECT id, account_id, date, amount_paise, direction, category, seq FROM transactions;
INSERT INTO import_rows_v2 (import_id, txn_id) SELECT import_id, txn_id FROM import_rows;
