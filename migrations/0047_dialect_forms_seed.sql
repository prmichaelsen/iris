-- Seeds Berlin dialect forms.
-- Sources: Karl's character (characters/karl.ts) + common Berlinerisch vocabulary.
-- Karl's dialect forms: ick/dit/wat/keen/nee/ooch/jetz
-- Extended list: icke/det/nich/jut/janz/jeld/sach/kieken/wa/ne
INSERT OR IGNORE INTO dialect_forms (form, standard_lemma, region, note) VALUES
  ('ick',    'ich',       'berlin', 'ick: Berlinerisch for ich'),
  ('icke',   'ich',       'berlin', 'icke: Berlinerisch for ich'),
  ('dit',    'das',       'berlin', 'dit: Berlinerisch for das'),
  ('det',    'das',       'berlin', 'det: Berlinerisch for das'),
  ('wat',    'was',       'berlin', 'wat: Berlinerisch for was'),
  ('nich',   'nicht',     'berlin', 'nich: Berlinerisch for nicht'),
  ('keen',   'kein',      'berlin', 'keen: Berlinerisch for kein'),
  ('keene',  'keine',     'berlin', 'keene: Berlinerisch for keine'),
  ('jut',    'gut',       'berlin', 'jut: Berlinerisch for gut'),
  ('janz',   'ganz',      'berlin', 'janz: Berlinerisch for ganz'),
  ('ooch',   'auch',      'berlin', 'ooch: Berlinerisch for auch'),
  ('jeld',   'geld',      'berlin', 'Jeld: Berlinerisch for Geld'),
  ('sach',   'sagen',     'berlin', 'sach: Berlinerisch for sage/sagen'),
  ('kieken', 'gucken',    'berlin', 'kieken: Berlinerisch for gucken'),
  ('nee',    'nein',      'berlin', 'nee: Berlinerisch for nein'),
  ('jetz',   'jetzt',     'berlin', 'jetz: Berlinerisch for jetzt');
