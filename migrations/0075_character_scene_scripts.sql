-- Character scene scripts — pre-authored A1-A2 and generated B1+ scene
-- scripts for the iris-character-scenes feature (weblab: iris-character-scenes).
--
-- Each row holds a full scene: title, cast, cefr_level, chapter reference,
-- and the JSON array of lines (speaker_id, text_de, text_en).
--
-- Relationships:
--   scene_scripts.chapter_id → lessons(chapter_id)  (NULL = level-only gate)
--
-- A published scene (is_published=1) may appear in Iris's tool call.
-- Unpublished scenes (is_published=0) are staged for review.

CREATE TABLE character_scene_scripts (
  script_id    TEXT PRIMARY KEY,
  title_de     TEXT NOT NULL,
  title_en     TEXT NOT NULL,
  cefr_level   TEXT NOT NULL CHECK (cefr_level IN ('A1','A2','B1','B2','C1')),
  where_de     TEXT NOT NULL DEFAULT '', -- scene location in German
  chapter_id   INTEGER REFERENCES lessons(chapter_id),
  characters   TEXT NOT NULL, -- JSON array: ["lena","max","sophie"]
  lines        TEXT NOT NULL, -- JSON array of {speaker_id,text_de,text_en}
  tags         TEXT,          -- JSON array of topic tags, e.g. ["greetings","cafe"]
  is_published INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX idx_scene_scripts_level ON character_scene_scripts (cefr_level);
CREATE INDEX idx_scene_scripts_chapter ON character_scene_scripts (chapter_id)
  WHERE chapter_id IS NOT NULL;
CREATE INDEX idx_scene_scripts_published ON character_scene_scripts (is_published);
