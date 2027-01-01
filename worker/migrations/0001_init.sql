-- Holds only the fields in src/contract.ts. No column is free text: each is pinned to a fixed set
-- or shape, so names, numbers and statement text have nowhere to be stored.
-- Dates use IS, not =, because date() gives NULL for bad input and a NULL check passes.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY CHECK (length(id) = 36 AND id NOT GLOB '*[^0-9a-fA-F-]*'),
  bank TEXT NOT NULL CHECK (bank IN ('HDFC', 'ICICI', 'SBI', 'Axis', 'Kotak', 'Other'))
) STRICT;

CREATE TABLE imports (
  id TEXT PRIMARY KEY CHECK (length(id) = 36 AND id NOT GLOB '*[^0-9a-f-]*'),
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  period_start TEXT NOT NULL CHECK (period_start IS date(period_start)),
  period_end TEXT NOT NULL CHECK (period_end IS date(period_end) AND period_end >= period_start),
  reconciled INTEGER NOT NULL CHECK (reconciled IN (0, 1)),
  imported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    CHECK (imported_at GLOB '????-??-??T??:??:??.???Z' AND imported_at NOT GLOB '*[^0-9TZ:.-]*')
) STRICT;
CREATE INDEX imports_account ON imports (account_id);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY
    CHECK (id = account_id || '|' || date || '|' || amount_paise || '|' || direction || '|' || seq),
  account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  date TEXT NOT NULL CHECK (date IS date(date)),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  category TEXT NOT NULL CHECK (category IN (
    'Food', 'Groceries', 'Travel', 'Fuel', 'Healthcare', 'Shopping', 'Bills', 'Rent', 'Entertainment',
    'Education', 'Insurance', 'Investments', 'Cash', 'Transfers', 'Income', 'Other')),
  seq INTEGER NOT NULL CHECK (seq BETWEEN 0 AND 999)
) STRICT, WITHOUT ROWID;

-- Which imports contain a transaction. Statements overlap, so undoing one must keep what another still covers.
CREATE TABLE import_rows (
  import_id TEXT NOT NULL REFERENCES imports (id) ON DELETE CASCADE,
  txn_id TEXT NOT NULL REFERENCES transactions (id) ON DELETE CASCADE,
  PRIMARY KEY (import_id, txn_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX import_rows_txn ON import_rows (txn_id);
