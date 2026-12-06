-- Migration: Add Jule character and Quest 1
-- Character: Jule, Beleuchtungstechnikerin, Berlin
-- Quest: Erster Tag beim Aufbau (first load-in, B1-B2)
-- NOTE: voice_id in worker/characters/jule.ts has been set (GZ4Drf4xrXoZUqMkEBj3,
--       saved permanently 2026-12-06). Quest starts hidden (is_hidden=1) so
--       Iris won't surface it to users until originator approves. Activate
--       via direct quest ID 'erster_tag_beim_aufbau'. Flip is_hidden=0 to release.

-- ============================================================
-- CHARACTER: Jule
-- ============================================================

INSERT INTO characters (id, name, age, region_id, personality_description, specialty, unlock_requirements, grading_weights)
VALUES (
  'char_jule_lighting_tech',
  'Jule',
  32,
  'region_berlin',
  'Direct, dry-humored Berlin stage tech with years of concert venues and festival tours. Fast under time pressure, patient when explaining kit. Friendly once you prove you can follow instructions without tripping over the cables.',
  'Technical Vocabulary & Workflow',
  '{"tier": 1, "subquest": null}',
  '{"vocabulary": 0.25, "comprehension": 0.25, "fluency": 0.15, "confidence": 0.15, "grammar": 0.10, "cultural_awareness": 0.05, "pronunciation": 0.05}'
);

-- ============================================================
-- QUEST 1: Erster Tag beim Aufbau
-- ============================================================

INSERT INTO quests (
  id, name_de, name_en, description_de, description_en,
  category, badge_skill, tier_thresholds, points_reward,
  is_repeatable, is_hidden, character_id, success_criteria
)
VALUES (
  'erster_tag_beim_aufbau',
  'Erster Tag beim Aufbau',
  'First Day Load-In',
  'Folge Jules Anweisungen beim ersten Aufbau und zeige, dass du auf der Bühne mithelfen kannst',
  'Follow Jule''s instructions on your first load-in day and prove you can hold your own on stage',
  'cultural',
  NULL,
  '[1]',
  150,
  0,
  1,
  'char_jule_lighting_tech',
  '{"max_timeouts": 3, "timer_seconds": 8, "success_condition": "Complete load-in without 3 timeouts. Use at least 2 technical stage terms correctly."}'
);
