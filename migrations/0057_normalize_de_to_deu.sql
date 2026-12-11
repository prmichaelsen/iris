-- Normalize ISO 639-2 two-letter code 'de' to ISO 639-3 three-letter code 'deu'.
-- One production user had target_lang_code='de' (German) from an early version
-- of the app that used two-letter codes.  All other code paths use 'deu'.
-- This normalises that row to match the rest of the system.
UPDATE users
SET target_lang_code = 'deu', target_lang_name = 'Deutsch', target_lang_english = 'German'
WHERE target_lang_code = 'de';
