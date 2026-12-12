-- Clear stale cached word_definitions entry for "kennenlernen".
-- The entry had an incorrect example sentence: "Ich möchte deine Freunde
-- kennenzulernen." — wrong because after a modal verb (möchten), the
-- plain infinitive is required, not the zu-infinitive.
-- Deleting the row causes the next lookup to regenerate with the
-- corrected prompt (word-lookup.ts now includes German grammar rules).
DELETE FROM word_definitions
WHERE lemma = 'kennenlernen' AND target_lang_code = 'de';
