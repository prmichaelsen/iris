-- Migration: Gate Jule's quest as hidden until originator verifies.
-- Applied 2026-12-06. Quest was seeded with is_hidden=0 in 0041 before
-- the character was wired; set to 1 so Iris won't surface it to users.
-- To release: UPDATE quests SET is_hidden = 0 WHERE id = 'erster_tag_beim_aufbau';
UPDATE quests SET is_hidden = 1 WHERE id = 'erster_tag_beim_aufbau';
