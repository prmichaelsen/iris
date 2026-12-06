-- dialect_forms: maps Berlin dialect/vernacular forms to standard German equivalents.
-- Used by word-lookup step 0: when a user taps a dialect form (e.g. "dit"),
-- the popover shows the standard word's definition with a note (e.g. "dit: Berlinerisch for das").
CREATE TABLE IF NOT EXISTS dialect_forms (
  form           TEXT NOT NULL,
  standard_lemma TEXT NOT NULL,
  region         TEXT NOT NULL DEFAULT 'berlin',
  note           TEXT,
  PRIMARY KEY (form, region)
);
