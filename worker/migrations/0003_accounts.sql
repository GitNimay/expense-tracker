-- People (docs/accounts.md). Every table that holds history now starts with user_id, in its primary key and in every
-- foreign key, so an id that belongs to somebody else names nothing. Copied into new tables for the reasons in 0002.
-- The Worker uses the _v3 tables from now on; the _v2 ones are left exactly as they are, as a fallback.
CREATE TABLE users (
  id TEXT PRIMARY KEY CHECK (length(id) = 36 AND id NOT GLOB '*[^0-9a-f-]*'),
  -- Only the placeholder below has none.
  email TEXT UNIQUE CHECK (length(email) <= 254 AND email = lower(email) AND email NOT GLOB '*[^!-~]*'
    AND email GLOB '?*@?*.?*' AND email NOT GLOB '*@*@*'),
  salt TEXT NOT NULL CHECK (length(salt) = 32 AND salt NOT GLOB '*[^0-9a-f]*'),
  key_hash TEXT NOT NULL CHECK (length(key_hash) = 64 AND key_hash NOT GLOB '*[^0-9a-f]*'),
  recovery_hash TEXT NOT NULL CHECK (length(recovery_hash) = 64 AND recovery_hash NOT GLOB '*[^0-9a-f]*'),
  -- Wrong answers in a row, and until when (Unix seconds) no more are taken.
  failed INTEGER NOT NULL DEFAULT 0 CHECK (failed BETWEEN 0 AND 10),
  locked_until INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    CHECK (created_at GLOB '????-??-??T??:??:??.???Z' AND created_at NOT GLOB '*[^0-9TZ:.-]*'),
  CHECK ((email IS NULL) = (id = '00000000-0000-0000-0000-000000000000'))
) STRICT;

-- The placeholder. It holds the history from before accounts until somebody claims it, and is never deleted: an attempt
-- to sign in with an unknown address is counted on it, so that it takes the same work. No HMAC is all zeros.
INSERT INTO users (id, email, salt, key_hash, recovery_hash) VALUES (
  '00000000-0000-0000-0000-000000000000', NULL, '00000000000000000000000000000000',
  '0000000000000000000000000000000000000000000000000000000000000000',
  '0000000000000000000000000000000000000000000000000000000000000000');

-- Whom the old access key opens. One row at most; none once that account is deleted.
CREATE TABLE before_accounts (
  only_row INTEGER PRIMARY KEY CHECK (only_row = 1),
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE
) STRICT;
INSERT INTO before_accounts VALUES (1, '00000000-0000-0000-0000-000000000000');

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY CHECK (length(token_hash) = 64 AND token_hash NOT GLOB '*[^0-9a-f]*'),
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE accounts_v3 (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK (length(id) = 36 AND id NOT GLOB '*[^0-9a-fA-F-]*'),
  bank TEXT NOT NULL CHECK (bank IN ('HDFC', 'ICICI', 'SBI', 'Axis', 'Kotak', 'Other')),
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;

CREATE TABLE imports_v3 (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL CHECK (length(id) = 36 AND id NOT GLOB '*[^0-9a-f-]*'),
  account_id TEXT NOT NULL,
  period_start TEXT NOT NULL CHECK (period_start IS date(period_start)),
  period_end TEXT NOT NULL CHECK (period_end IS date(period_end) AND period_end >= period_start),
  reconciled INTEGER NOT NULL CHECK (reconciled IN (0, 1)),
  imported_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    CHECK (imported_at GLOB '????-??-??T??:??:??.???Z' AND imported_at NOT GLOB '*[^0-9TZ:.-]*'),
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, account_id) REFERENCES accounts_v3 (user_id, id) ON DELETE CASCADE
) STRICT, WITHOUT ROWID;
CREATE INDEX imports_v3_account ON imports_v3 (user_id, account_id);

CREATE TABLE transactions_v3 (
  user_id TEXT NOT NULL,
  id TEXT NOT NULL
    CHECK (id = account_id || '|' || date || '|' || amount_paise || '|' || direction || '|' || seq),
  account_id TEXT NOT NULL,
  date TEXT NOT NULL CHECK (date IS date(date)),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  category TEXT NOT NULL CHECK (length(category) BETWEEN 3 AND 14 AND category GLOB '[A-Z][a-z]*[a-z]'
    AND substr(category, 2) NOT GLOB '*[^a-z ]*' AND category NOT GLOB '* * *'),
  seq INTEGER NOT NULL CHECK (seq BETWEEN 0 AND 999),
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, account_id) REFERENCES accounts_v3 (user_id, id) ON DELETE CASCADE
) STRICT, WITHOUT ROWID;

-- Which imports contain a transaction. Statements overlap, so undoing one must keep what another still covers.
CREATE TABLE import_rows_v3 (
  user_id TEXT NOT NULL,
  import_id TEXT NOT NULL,
  txn_id TEXT NOT NULL,
  PRIMARY KEY (user_id, import_id, txn_id),
  FOREIGN KEY (user_id, import_id) REFERENCES imports_v3 (user_id, id) ON DELETE CASCADE,
  FOREIGN KEY (user_id, txn_id) REFERENCES transactions_v3 (user_id, id) ON DELETE CASCADE
) STRICT, WITHOUT ROWID;
CREATE INDEX import_rows_v3_txn ON import_rows_v3 (user_id, txn_id);

INSERT INTO accounts_v3 (user_id, id, bank)
  SELECT '00000000-0000-0000-0000-000000000000', id, bank FROM accounts_v2;
INSERT INTO imports_v3 (user_id, id, account_id, period_start, period_end, reconciled, imported_at)
  SELECT '00000000-0000-0000-0000-000000000000', id, account_id, period_start, period_end, reconciled, imported_at FROM imports_v2;
INSERT INTO transactions_v3 (user_id, id, account_id, date, amount_paise, direction, category, seq)
  SELECT '00000000-0000-0000-0000-000000000000', id, account_id, date, amount_paise, direction, category, seq FROM transactions_v2;
INSERT INTO import_rows_v3 (user_id, import_id, txn_id)
  SELECT '00000000-0000-0000-0000-000000000000', import_id, txn_id FROM import_rows_v2;
