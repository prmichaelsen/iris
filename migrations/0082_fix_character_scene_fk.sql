-- Fix: character_scene_scripts.chapter_id referenced lessons(chapter_id) which
-- does not exist (lessons has column `id`, not `chapter_id`). With FK
-- enforcement on (D1 default), every INSERT into character_scene_scripts threw
-- an FK error, including INSERT OR IGNORE, so seedPreAuthoredScripts threw on
-- every call and crashed every show_scene turn.
--
-- This migration:
--   1. Rebuilds character_scene_scripts without the broken FK column.
--   2. Copies any existing rows into the new table.
--   3. Seeds the 9 pre-authored A1-A2 scripts (INSERT OR IGNORE so re-runs
--      are safe). Scripts are seeded here, not at tool-call time.

ALTER TABLE character_scene_scripts RENAME TO character_scene_scripts_v1;

CREATE TABLE character_scene_scripts (
  script_id    TEXT PRIMARY KEY,
  title_de     TEXT NOT NULL,
  title_en     TEXT NOT NULL,
  cefr_level   TEXT NOT NULL CHECK (cefr_level IN ('A1','A2','B1','B2','C1')),
  where_de     TEXT NOT NULL DEFAULT '',
  chapter_id   INTEGER,       -- soft reference to lessons.id; NULL = level-only gate
  characters   TEXT NOT NULL, -- JSON array: ["lena","max","sophie"]
  lines        TEXT NOT NULL, -- JSON array of {line_id,speaker_id,text_de,text_en}
  tags         TEXT,          -- JSON array of topic tags
  is_published INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Indexes were renamed with the table; drop before recreating on new table.
DROP INDEX IF EXISTS idx_scene_scripts_level;
DROP INDEX IF EXISTS idx_scene_scripts_chapter;
DROP INDEX IF EXISTS idx_scene_scripts_published;

CREATE INDEX idx_scene_scripts_level ON character_scene_scripts (cefr_level);
CREATE INDEX idx_scene_scripts_chapter ON character_scene_scripts (chapter_id)
  WHERE chapter_id IS NOT NULL;
CREATE INDEX idx_scene_scripts_published ON character_scene_scripts (is_published);

-- Copy any existing rows from the old table
INSERT OR IGNORE INTO character_scene_scripts
  (script_id, title_de, title_en, cefr_level, where_de, chapter_id,
   characters, lines, tags, is_published, created_at)
  SELECT script_id, title_de, title_en, cefr_level, where_de, chapter_id,
         characters, lines, tags, is_published, created_at
  FROM character_scene_scripts_v1;

DROP TABLE character_scene_scripts_v1;

-- Seed the 9 pre-authored scripts (idempotent — INSERT OR IGNORE)
INSERT OR IGNORE INTO character_scene_scripts
  (script_id, title_de, title_en, cefr_level, where_de, chapter_id, characters, lines, tags, is_published)
VALUES
  (
    'scene_lena_max_sophie_a1_intro',
    'Lena stellt Sophie vor',
    'Lena Introduces Sophie',
    'A1',
    'ein Café in Prenzlauer Berg',
    NULL,
    '["lena","max","sophie"]',
    '[{"line_id":"scene_intro_0","speaker_id":"lena","text_de":"Hallo Max! Das ist Sophie, meine Mitbewohnerin.","text_en":"Hi Max! This is Sophie, my flatmate."},{"line_id":"scene_intro_1","speaker_id":"max","text_de":"Hallo Sophie! Ich bin Max. Freut mich!","text_en":"Hi Sophie! I''m Max. Nice to meet you!"},{"line_id":"scene_intro_2","speaker_id":"sophie","text_de":"Freut mich auch! Woher kommst du?","text_en":"Nice to meet you too! Where are you from?"},{"line_id":"scene_intro_3","speaker_id":"max","text_de":"Ich komme aus Hamburg. Und du?","text_en":"I''m from Hamburg. And you?"},{"line_id":"scene_intro_4","speaker_id":"sophie","text_de":"Ich komme aus Köln. Aber ich wohne jetzt in Berlin.","text_en":"I''m from Cologne. But I live in Berlin now."},{"line_id":"scene_intro_5","speaker_id":"lena","text_de":"Kommt, wir holen Brötchen bei Karl!","text_en":"Come on, let''s get bread rolls at Karl''s!"}]',
    '["greetings","introductions","cafe"]',
    1
  ),
  (
    'scene_lena_max_a1_first_meet',
    'Erstes Treffen',
    'First Meeting',
    'A1',
    'die U-Bahn',
    NULL,
    '["lena","max"]',
    '[{"line_id":"scene_meet_0","speaker_id":"lena","text_de":"Hallo! Ich heiße Lena. Wie heißt du?","text_en":"Hello! My name is Lena. What''s your name?"},{"line_id":"scene_meet_1","speaker_id":"max","text_de":"Ich heiße Max. Schön, dich kennenzulernen!","text_en":"My name is Max. Nice to meet you!"},{"line_id":"scene_meet_2","speaker_id":"lena","text_de":"Fährst du auch nach Mitte?","text_en":"Are you going to Mitte too?"},{"line_id":"scene_meet_3","speaker_id":"max","text_de":"Ja, ich arbeite dort. Und du?","text_en":"Yes, I work there. And you?"},{"line_id":"scene_meet_4","speaker_id":"lena","text_de":"Ich auch. Was für eine Arbeit machst du?","text_en":"Me too. What kind of work do you do?"},{"line_id":"scene_meet_5","speaker_id":"max","text_de":"Ich bin Softwareentwickler. Du?","text_en":"I''m a software developer. You?"},{"line_id":"scene_meet_6","speaker_id":"lena","text_de":"Ich bin Produktmanagerin.","text_en":"I''m a product manager."}]',
    '["greetings","introductions"]',
    1
  ),
  (
    'scene_lena_max_a1_cafe_order',
    'Bestellung im Café',
    'Ordering at the Café',
    'A1',
    'Karls Bäckerei, Prenzlauer Berg',
    NULL,
    '["lena","max"]',
    '[{"line_id":"scene_cafe_0","speaker_id":"max","text_de":"Was nimmst du, Lena?","text_en":"What are you having, Lena?"},{"line_id":"scene_cafe_1","speaker_id":"lena","text_de":"Ich nehme einen Kaffee und ein Croissant. Und du?","text_en":"I''ll have a coffee and a croissant. And you?"},{"line_id":"scene_cafe_2","speaker_id":"max","text_de":"Ich möchte einen Tee und ein Brötchen, bitte.","text_en":"I''d like a tea and a bread roll, please."},{"line_id":"scene_cafe_3","speaker_id":"lena","text_de":"Ist der Kaffee hier gut?","text_en":"Is the coffee good here?"},{"line_id":"scene_cafe_4","speaker_id":"max","text_de":"Ja, sehr gut! Karl macht immer frischen Kaffee.","text_en":"Yes, very good! Karl always makes fresh coffee."}]',
    '["cafe","bakery","ordering","food"]',
    1
  ),
  (
    'scene_lena_sophie_a1_flat',
    'Zu Hause in der Wohnung',
    'At Home in the Flat',
    'A1',
    'die Wohnung in Prenzlauer Berg',
    NULL,
    '["lena","sophie"]',
    '[{"line_id":"scene_flat_0","speaker_id":"sophie","text_de":"Lena, wo ist die Küche?","text_en":"Lena, where is the kitchen?"},{"line_id":"scene_flat_1","speaker_id":"lena","text_de":"Die Küche ist links, neben dem Wohnzimmer.","text_en":"The kitchen is on the left, next to the living room."},{"line_id":"scene_flat_2","speaker_id":"sophie","text_de":"Und das Badezimmer?","text_en":"And the bathroom?"},{"line_id":"scene_flat_3","speaker_id":"lena","text_de":"Das Badezimmer ist geradeaus, am Ende des Flurs.","text_en":"The bathroom is straight ahead, at the end of the hall."},{"line_id":"scene_flat_4","speaker_id":"sophie","text_de":"Danke! Die Wohnung ist wirklich schön.","text_en":"Thank you! The flat is really nice."},{"line_id":"scene_flat_5","speaker_id":"lena","text_de":"Ja, ich bin sehr glücklich hier.","text_en":"Yes, I''m very happy here."}]',
    '["flat","household","home"]',
    1
  ),
  (
    'scene_max_sophie_a1_directions',
    'Nach dem Weg fragen',
    'Asking for Directions',
    'A1',
    'eine Straße in Berlin-Mitte',
    NULL,
    '["max","sophie"]',
    '[{"line_id":"scene_dir_0","speaker_id":"max","text_de":"Entschuldigung! Wo ist der Bahnhof?","text_en":"Excuse me! Where is the train station?"},{"line_id":"scene_dir_1","speaker_id":"sophie","text_de":"Der Bahnhof? Der ist geradeaus und dann links.","text_en":"The train station? Go straight ahead and then turn left."},{"line_id":"scene_dir_2","speaker_id":"max","text_de":"Ist es weit?","text_en":"Is it far?"},{"line_id":"scene_dir_3","speaker_id":"sophie","text_de":"Nein, nur fünf Minuten zu Fuß.","text_en":"No, just five minutes on foot."},{"line_id":"scene_dir_4","speaker_id":"max","text_de":"Super, danke schön!","text_en":"Great, thank you very much!"},{"line_id":"scene_dir_5","speaker_id":"sophie","text_de":"Kein Problem. Gute Reise!","text_en":"No problem. Have a good journey!"}]',
    '["directions","city"]',
    1
  ),
  (
    'scene_lena_max_a2_weekend',
    'Pläne fürs Wochenende',
    'Weekend Plans',
    'A2',
    'das Büro',
    NULL,
    '["lena","max"]',
    '[{"line_id":"scene_wknd_0","speaker_id":"max","text_de":"Was machst du am Wochenende, Lena?","text_en":"What are you doing this weekend, Lena?"},{"line_id":"scene_wknd_1","speaker_id":"lena","text_de":"Ich gehe am Samstag in den Park. Und am Sonntag besuche ich meine Familie.","text_en":"I''m going to the park on Saturday. And on Sunday I''m visiting my family."},{"line_id":"scene_wknd_2","speaker_id":"max","text_de":"Schön! Ich spiele am Samstag Fußball mit Freunden.","text_en":"Nice! I''m playing football with friends on Saturday."},{"line_id":"scene_wknd_3","speaker_id":"lena","text_de":"Klasse! Und am Sonntag?","text_en":"Great! And on Sunday?"},{"line_id":"scene_wknd_4","speaker_id":"max","text_de":"Am Sonntag entspanne ich mich zu Hause. Vielleicht lese ich ein Buch.","text_en":"On Sunday I''ll relax at home. Maybe I''ll read a book."},{"line_id":"scene_wknd_5","speaker_id":"lena","text_de":"Was für ein Buch liest du gerade?","text_en":"What book are you reading at the moment?"},{"line_id":"scene_wknd_6","speaker_id":"max","text_de":"Einen Kriminalroman. Er ist sehr spannend!","text_en":"A crime novel. It''s very exciting!"}]',
    '["plans","weekend","activities"]',
    1
  ),
  (
    'scene_lena_sophie_a2_shopping',
    'Einkaufen im Supermarkt',
    'Shopping at the Supermarket',
    'A2',
    'der Supermarkt',
    NULL,
    '["lena","sophie"]',
    '[{"line_id":"scene_shop_0","speaker_id":"sophie","text_de":"Lena, ich gehe einkaufen. Brauchst du etwas?","text_en":"Lena, I''m going shopping. Do you need anything?"},{"line_id":"scene_shop_1","speaker_id":"lena","text_de":"Ja! Kannst du Milch, Brot und Eier mitbringen?","text_en":"Yes! Can you bring milk, bread and eggs?"},{"line_id":"scene_shop_2","speaker_id":"sophie","text_de":"Klar. Wie viel Milch?","text_en":"Sure. How much milk?"},{"line_id":"scene_shop_3","speaker_id":"lena","text_de":"Einen Liter, bitte. Und sechs Eier.","text_en":"One litre, please. And six eggs."},{"line_id":"scene_shop_4","speaker_id":"sophie","text_de":"OK. Ich kaufe auch Orangen. Die sehen frisch aus.","text_en":"OK. I''ll also buy oranges. They look fresh."},{"line_id":"scene_shop_5","speaker_id":"lena","text_de":"Super Idee! Danke, Sophie.","text_en":"Great idea! Thanks, Sophie."}]',
    '["shopping","food","household"]',
    1
  ),
  (
    'scene_lena_max_a2_work',
    'Gespräch über die Arbeit',
    'Talking About Work',
    'A2',
    'ein Mittagessen in der Nähe des Büros',
    NULL,
    '["lena","max"]',
    '[{"line_id":"scene_work_0","speaker_id":"max","text_de":"Wie war dein Morgen, Lena?","text_en":"How was your morning, Lena?"},{"line_id":"scene_work_1","speaker_id":"lena","text_de":"Stressig! Wir hatten drei Meetings hintereinander.","text_en":"Stressful! We had three meetings in a row."},{"line_id":"scene_work_2","speaker_id":"max","text_de":"Oh, das klingt anstrengend. Worum ging es?","text_en":"Oh, that sounds tiring. What was it about?"},{"line_id":"scene_work_3","speaker_id":"lena","text_de":"Um das neue Projekt. Wir starten nächste Woche.","text_en":"About the new project. We start next week."},{"line_id":"scene_work_4","speaker_id":"max","text_de":"Bist du aufgeregt?","text_en":"Are you excited?"},{"line_id":"scene_work_5","speaker_id":"lena","text_de":"Ja, ein bisschen nervös, aber vor allem aufgeregt!","text_en":"Yes, a little nervous, but mostly excited!"}]',
    '["work","professional","daily-life"]',
    1
  ),
  (
    'scene_lena_sophie_max_a1_goodbye',
    'Auf Wiedersehen sagen',
    'Saying Goodbye',
    'A1',
    'vor dem Café',
    NULL,
    '["lena","max","sophie"]',
    '[{"line_id":"scene_bye_0","speaker_id":"lena","text_de":"So, ich muss jetzt gehen. Es war schön!","text_en":"Right, I have to go now. It was nice!"},{"line_id":"scene_bye_1","speaker_id":"max","text_de":"Ja, sehr schön! Wir machen das wieder.","text_en":"Yes, very nice! We''ll do this again."},{"line_id":"scene_bye_2","speaker_id":"sophie","text_de":"Auf Wiedersehen, Max! Bis zum nächsten Mal.","text_en":"Goodbye, Max! Until next time."},{"line_id":"scene_bye_3","speaker_id":"max","text_de":"Tschüss! Bis bald!","text_en":"Bye! See you soon!"},{"line_id":"scene_bye_4","speaker_id":"lena","text_de":"Tschüss, Max! Schönen Tag noch!","text_en":"Bye, Max! Have a nice day!"}]',
    '["greetings","goodbyes"]',
    1
  );
