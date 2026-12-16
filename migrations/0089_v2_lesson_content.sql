-- 0089: A1 grammar topic 4 (V2 word order) content update.
--
-- Source: originator in-app feedback 2026-12-15T23:54Z (conversation
-- YfAToQDIAlUFDRF3): "they kind of explain this, like, verb second rule
-- ... it should be structured and built into the textbook, not just
-- like a one-off that we discovered."
--
-- Adds what the 0082 text left out: inversion after a fronted object
-- (not only a time phrase), the subject moving behind the verb, and a
-- one-sentence preview of verb-final clauses after weil/dass. Examples
-- bold the conjugated verb. Practice items gain a fronted-object item
-- and a two-verb error item taken from the learner's own mistake.
-- Explanation stays at 4 sentences and 3 examples (design §2 format).
-- Content only: no schema change. Rule checked against
-- https://en.wikipedia.org/wiki/V2_word_order (see REFERENCES.md).

UPDATE grammar_lessons
SET
  explanation_en = 'In a German statement, the conjugated verb is always the second element, whatever comes first. If you start with a time phrase or an object, the verb stays second and the subject moves behind it: "Heute gehe ich", never "Heute ich gehe". Questions with a question word (wer, was, wo, wann, warum) also keep the verb second, but yes/no questions put the verb first: "Gehst du mit?" Later you will meet clauses after weil and dass, where the verb goes to the end instead.',
  examples_json = '[{"de":"Heute **gehe** ich ins Kino.","en":"Today I am going to the cinema."},{"de":"Den Kaffee **trinke** ich ohne Milch.","en":"I drink the coffee without milk."},{"de":"**Gehst** du mit?","en":"Are you coming along?"}]',
  drills_json = '[{"item_id":"v2_1","kind":"multiple-choice","prompt":"Which sentence has correct V2 word order?","options":["Heute ich gehe ins Kino.","Heute gehe ich ins Kino.","Ich heute gehe ins Kino.","Ins Kino ich heute gehe."],"correct_index":1},{"item_id":"v2_2","kind":"multiple-choice","prompt":"Which yes/no question is correct?","options":["Du kommst mit?","Kommst du mit?","Mit du kommst?","Du mit kommst?"],"correct_index":1},{"item_id":"v2_3","kind":"multiple-choice","prompt":"Wo ___ du? (Where do you live?)","options":["wohnst","du wohnst","wohne","wohnen"],"correct_index":0},{"item_id":"v2_4","kind":"multiple-choice","prompt":"Morgen ___ wir Deutsch. (Tomorrow we learn German.)","options":["wir lernen","lernen","lernst","lernt"],"correct_index":1},{"item_id":"v2_5","kind":"multiple-choice","prompt":"___ du Kaffee? (Do you drink coffee?)","options":["Du trinkst","Trinkst","Trinkt","Trinken"],"correct_index":1},{"item_id":"v2_6","kind":"multiple-choice","prompt":"Den Kaffee ___ ich ohne Milch. (I drink the coffee without milk.)","options":["ich trinke","trinke","trinkt","trinken"],"correct_index":1},{"item_id":"v2_7","kind":"multiple-choice","prompt":"Which sentence is correct? (Today I am drinking coffee in the café.)","options":["Heute bin ich trinke Kaffee im Café.","Heute ich trinke Kaffee im Café.","Heute trinke ich Kaffee im Café.","Heute trinke Kaffee ich im Café."],"correct_index":2}]',
  updated_at = unixepoch()
WHERE id = 'gl_v2_word_order';
