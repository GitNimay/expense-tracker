-- How many rows somebody has sent today (UTC, days since 1970), so that one person cannot use up what everybody shares.
ALTER TABLE users ADD COLUMN imported_day INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN imported_rows INTEGER NOT NULL DEFAULT 0;
