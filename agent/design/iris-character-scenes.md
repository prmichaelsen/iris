<!-- @scry.entry
id: design.iris-character-scenes~71f1748a
kind: design
status: draft
weight: 0.8
tags:
  - "topic:iris-character-scenes"
  - "iris-character-scenes"
  - "topic:tts"
  - "tts"
  - "topic:widget"
  - "widget"
  - "scope:iris"
  - "iris"
summary: >
  Design for iris character scenes: example dialogues voiced by a
  recurring cast, watched by the learner as omniscient observer (not
  participant). Five-character Berlin ensemble (Ben, Leila, Felix,
  Renate, Florian). Scenes rendered as a widget card — one bubble per
  line, name + accent color, per-line playback. All audio pre-generated
  via ElevenLabs, cached in R2. Goethe-chapter-anchored vocabulary for
  A1-A2; free for B1. Weblab iris-character-scenes, default off.
  Distinct from quest characters (who face the learner); these
  characters face each other. Also: character scenes, example dialogue,
  ensemble cast, recurring characters, scene widget, TTS pre-generate,
  R2 audio cache, scene_characters, scene_lines, start_character_scene
  tool, iris-character-scenes weblab, omniscient observer mode, German
  dialogue example.
rationale: >
  When a learner asks for an example conversation, Iris currently
  answers in a single text bubble voiced by Iris alone — all lines
  formatted as "Anna: ... / Ben: ..." but spoken as a monologue. This
  design makes example dialogues a real feature: distinct voices per
  character, line-by-line playback, and word-tap lookup, so the learner
  gets genuine listening practice, not just reading practice.
applies: >
  building the character scenes feature, dispatching the
  iris-character-scenes build directive, adding new cast members,
  extending the scene widget for new interaction modes, reviewing TTS
  caching strategy for iris
seeded_questions:
  - "What are the iris character scene cast members?"
  - "How does the scene widget render in chat?"
  - "What ElevenLabs voices should each character use?"
  - "How is scene audio cached?"
  - "How does Iris decide which scene to generate?"
  - "iris character scenes design"
  - "omniscient observer dialogue iris"
  - "scene_characters table"
  - "iris character scenes weblab key"
@scry.entry.end -->

# Iris Character Scenes — Design

**Status:** draft — waiting for originator mock selection before build.
**Weblab key:** `iris-character-scenes` (default off)
**Originator concept (verbatim, voice-dictated 2026-12-11):** See inbox
message `2026-12-11T14-19-59Z-iris-design-only-...` for full quote.

---

## 1  What this feature is

A learner asks Iris for an example dialogue. Instead of a text block
voiced by Iris alone, Iris generates a short scene: a fixed cast of
recurring characters act out the situation in German, one line per
character, each in their own voice. The learner watches from the
outside — an omniscient observer, not a participant.

**Contrast with quests:** In a quest (Karl the baker, Jule the stage
tech) the learner is IN the conversation — the character talks TO them.
In a character scene the learner watches characters talk TO EACH OTHER.
These are different interaction modes and different cast roles.

---

## 2  The cast

The character scenes cast is a **new ensemble**, separate from the
existing quest characters. Rationale: quest characters are defined by
their relationship to the learner; scene characters are defined by
their relationship to each other. Sharing the cast would blend these
roles and constrain both. The two worlds share Berlin but their casts
do not cross directly. (Ben, the central character, is a regular at a
bakery on the corner — an implicit nod to Karl, without Karl appearing
in scenes.)

### Central character — Ben Weber

| Field          | Value                                            |
|----------------|--------------------------------------------------|
| `scene_char_id`| `sc_ben`                                         |
| Name           | Ben Weber                                        |
| Age            | 28                                               |
| Job            | Product designer, early-stage Berlin startup     |
| City           | Berlin-Mitte                                     |
| Personality    | Curious, slightly anxious, earnest. Tries to do  |
|                | the right thing but often over-explains himself. |
| Speech traits  | Standard Hochdeutsch; occasional filler words     |
|                | ("Also...", "Genau."). Formal register with       |
|                | strangers, relaxed with friends.                 |
| Story arc      | Ben recently relocated from Munich and is still  |
|                | learning to navigate Berlin's rhythms.           |

### Friend — Leila Öztürk

| Field          | Value                                            |
|----------------|--------------------------------------------------|
| `scene_char_id`| `sc_leila`                                       |
| Name           | Leila Öztürk                                     |
| Age            | 30                                               |
| Job            | Yoga instructor + part-time bookkeeper           |
| City           | Berlin-Prenzlauer Berg                           |
| Personality    | Warm, opinionated, quick to laugh, makes         |
|                | decisions fast.                                  |
| Speech traits  | Mix of colloquial and standard; occasionally     |
|                | slips to English when excited and catches        |
|                | herself ("— wait, auf Deutsch: ...").            |
| Story arc      | Ben's closest friend since university in Munich. |
|                | Grew up bilingual (German/Turkish), sometimes    |
|                | uses Turkish endearments Ben doesn't understand. |

### Coworker — Felix Brandt

| Field          | Value                                            |
|----------------|--------------------------------------------------|
| `scene_char_id`| `sc_felix`                                       |
| Name           | Felix Brandt                                     |
| Age            | 34                                               |
| Job            | Tech lead at Ben's startup                       |
| City           | Berlin-Friedrichshain                            |
| Personality    | Precise, calm, slightly dry. Formal in work      |
|                | contexts; relaxed after the second beer.         |
| Speech traits  | Tends toward longer, well-constructed sentences. |
|                | Uses technical vocabulary in context. The kind   |
|                | of person who says "das heißt" instead of        |
|                | "also".                                          |
| Story arc      | Has been at the company since founding; quietly  |
|                | mentors Ben through the startup's growing pains. |

### Family — Renate Weber (Ben's mother)

| Field          | Value                                            |
|----------------|--------------------------------------------------|
| `scene_char_id`| `sc_renate`                                      |
| Name           | Renate Weber                                     |
| Age            | 60                                               |
| Job            | Retired teacher; occasional volunteer at a       |
|                | community library in Potsdam                     |
| City           | Potsdam                                          |
| Personality    | Affectionate but prone to worrying. High          |
|                | standards for grammar. Always asks if Ben has    |
|                | eaten enough.                                    |
| Speech traits  | Formal, careful, slightly old-fashioned phrasing.|
|                | Uses "Sie" with strangers longer than necessary. |
| Story arc      | Calls Ben on Sundays. Skeptical about Berlin but |
|                | coming around.                                   |

### Family — Florian Weber (Ben's younger brother)

| Field          | Value                                            |
|----------------|--------------------------------------------------|
| `scene_char_id`| `sc_florian`                                     |
| Name           | Florian Weber                                    |
| Age            | 23                                               |
| Job            | Architecture student, TU Berlin                  |
| City           | Berlin-Neukölln                                  |
| Personality    | Energetic, teases Ben, overly confident.         |
| Speech traits  | Heavy youth slang: "krass", "Alter", "läuft";    |
|                | occasionally drops sentence structure in rapid   |
|                | speech. Good counterpoint to Renate's formality. |
| Story arc      | Recently moved to Berlin for university; Ben     |
|                | feels simultaneously responsible for and         |
|                | outpaced by him.                                 |

---

## 3  When Iris uses it

**Triggers (Iris chooses one):**

a. The learner explicitly requests an example:
   "Can you give me an example conversation?"  /  "Wie sagt man das?"
   / "Show me how that sounds in a real exchange."

b. Iris judges that a scene would illustrate the current vocabulary
   point more effectively than prose. Heuristic: the word or phrase is
   commonly used in social context (not purely formal or technical),
   and the learner has just seen it for the first time in a chapter.

**Iris picks characters and situation as follows:**

1. Select 2–3 characters from the cast that fit the scenario naturally
   (e.g. phone call → Ben + Renate; office → Ben + Felix; café →
   Ben + Leila).
2. Anchor vocabulary to the learner's current Goethe chapter (A1-A2)
   or free-pick for B1.
3. Keep scenes ≤ 8 lines for A1, ≤ 12 for A2-B1.
4. Each line must be speakable in under 10 seconds (the chunked TTS
   model works best on short utterances).

Iris generates the scene via the `start_character_scene` tool call
(new, to be specced). The tool payload includes: situation summary,
CEFR level, vocabulary anchor (chapter_id), and an array of lines
(character_id, text_de, text_en).

---

## 4  What the learner sees and hears

### The scene card

A new widget type (`scene`) rendered as a card in the chat stream,
reusing the existing widget card container (`widget-card` CSS class).
Inside the card:

```
┌──────────────────────────────────────────────┐
│  Szene: Am Telefon                           │
│  Level: A1 · Thema: Familie                  │
├──────────────────────────────────────────────┤
│  [Renate]  "Ben! Hast du schon gegessen?"    │
│            [▶] [EN]                          │
│                                              │
│  [Ben]     "Ja, Mama. Alles gut."            │
│            [▶] [EN]  ← line in progress      │
│                                              │
│  [Renate]  "Bist du sicher? Du klingst       │
│             müde."                           │
│            [▶] [EN]                          │
├──────────────────────────────────────────────┤
│  [▶ Alles abspielen]  [0.75×]  [EN aus]     │
└──────────────────────────────────────────────┘
```

- **Character name** shown as a small label above each line, with an
  accent colour per character. Colour values to be decided in mock
  (avoid red/green for accessibility). No emoji as icons — Lucide
  icons only.
- **Per-line playback button** (Lucide `Play` icon, 24px minimum).
  Tapping replays that one line's audio.
- **Per-line translation toggle** (`EN` button): shows/hides the
  `text_en` for that line only.
- **Global controls** (bottom bar of card):
  - `▶ Alles abspielen` — plays all lines in order.
  - `0.75×` slow button — applies to current and subsequent playback
    for this card (same affordance as the dictation widget).
  - `EN aus / EN an` — global show/hide English for the card.
- **Word tap**: tapping any German word opens the existing word-hover
  popover (`WordHoverText`).

Iris's own commentary (what triggered the scene, a follow-up question,
vocabulary note) appears as a regular Iris text bubble **above** the
card, not inside it. The card is purely the scene.

---

## 5  Voices

Provider: **ElevenLabs Multilingual v2** (already in use for Iris).

Recommended voice IDs for German (all tested against German):

| Character | Voice character       | Suggested search / placeholder          |
|-----------|-----------------------|-----------------------------------------|
| Ben       | Young male, Hochdeutsch, neutral   | `adam` or similar M neutral |
| Leila     | Young female, warm, slightly quick | `rachel` or similar F warm  |
| Felix     | Adult male, measured, slightly dry | `arnold` or similar M clear |
| Renate    | Older female, careful, warm       | `dorothy` or similar F mature|
| Florian   | Young male, energetic, casual     | `josh` or similar M casual  |

**Voice IDs must be confirmed by listening to German samples before
building.** The originator or worker should use the ElevenLabs voice
library filtered to German (`language: de`) to pick and lock IDs, then
write them to `worker/characters/scene-characters.ts` (pattern: see
`worker/characters/jule.ts`).

### Cost per scene

- Average scene: 8 lines, ~8 words each, ~50 characters per line.
- ElevenLabs Multilingual v2: ~$0.00018/character ($0.18/1000 chars).
- 8 lines × 50 chars = 400 chars × $0.00018 = **~$0.072 per scene**.
- Cached after first generation (see §6); replay costs $0.

### Latency and generation strategy

**A1–A2 (≤8 lines):** Generate all lines before showing the card.
Batch 8 TTS calls in parallel (all independent). Expected total latency
at ElevenLabs: ~2–4 s. Show a brief "preparing scene..." loading state.
This matches the learner's expectation that scene = prepared content.

**B1 (>8 lines):** Stream line-by-line: show each line as its TTS
resolves, playing in arrival order. Use the `ChunkReorderBuffer`
pattern already proven in lesson `lesson.concurrent-decode-reorder~bee05cd9`
to avoid out-of-order playback.

### Caching for replay

Generated audio is stored in Cloudflare R2 under a deterministic key:

    scenes/<scene_id>/line_<n>.mp3

`scene_id` is derived from a stable hash of (character_ids, text_de
array) so identical scenes hit the cache on re-generation. This covers
the case where Iris generates the same scene twice in different sessions
(A1 learners will get similar scenes often).

The Worker sets `Cache-Control: max-age=86400` on R2 reads. No audio
is served directly to the client — the Worker fetches from R2 and
streams to the client over the existing audio delivery path.

---

## 6  Data model and persistence

### New tables

```sql
-- Canonical character list for scenes
CREATE TABLE scene_characters (
  id           TEXT PRIMARY KEY,  -- e.g. 'sc_ben'
  name         TEXT NOT NULL,
  voice_id     TEXT NOT NULL,     -- ElevenLabs voice ID
  color_hex    TEXT NOT NULL,     -- UI accent color
  description  TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Scenes (each = one widget_sessions row + detail here)
CREATE TABLE scene_sessions (
  id              TEXT PRIMARY KEY,  -- matches widget_sessions.id
  user_id         TEXT NOT NULL,
  situation       TEXT NOT NULL,     -- human-readable, e.g. "Am Telefon"
  cefr_level      TEXT NOT NULL,     -- 'A1' | 'A2' | 'B1'
  chapter_id      INTEGER,           -- nullable; links to lessons table
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Individual lines within a scene
CREATE TABLE scene_lines (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  scene_session_id TEXT NOT NULL
                   REFERENCES scene_sessions(id),
  line_index      INTEGER NOT NULL,  -- 0-based ordering
  character_id    TEXT NOT NULL
                   REFERENCES scene_characters(id),
  text_de         TEXT NOT NULL,
  text_en         TEXT NOT NULL,
  audio_r2_key    TEXT,              -- set after TTS generation
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
```

The scene is attached to the chat history via `widget_sessions`
(`widget_type = 'scene'`, `payload` = scene_session_id). On reload,
the client requests the scene_session and its lines via a new API
endpoint `GET /api/scene/:id`. Audio is re-fetched from R2 (cached);
no re-generation occurs.

---

## 7  Weblab

Feature key: `iris-character-scenes`
Default state: `rollout_state = 'off'`, `ramp_bp = 0`, `kill_switch = 0`
Client visibility: add `'iris-character-scenes'` to
`FEATURE_KEYS_FOR_CLIENT` in `worker/weblab.ts` so the originator can
test via `/admin/weblabs` email override.

The `start_character_scene` tool is only called when the feature
evaluates to a non-null treatment. The Client widget only renders when
`features['iris-character-scenes']?.treatment !== null`.

---

## 8  Open questions for the originator

**Q1 — New cast vs. reuse existing cast**
Recommended: **new ensemble** (sc_ben, sc_leila, sc_felix, sc_renate,
sc_florian), distinct from quest characters (Karl, Mila, Thomas etc.).
Rationale: quest characters face the learner; scene characters face
each other. Mixing the two would constrain both.

Options:
  a) New cast (recommended)
  b) Scene characters drawn from existing quest cast
  c) Mix — some existing, some new

**Q2 — Audio generation timing**
Recommended: **all lines pre-generated before card shows** (A1-A2),
line-by-line streaming for B1.
Options:
  a) Pre-generate all lines (adds 2–4 s before card appears)
  b) Stream line by line (card appears faster, plays as it arrives)
  c) Pre-generate always, regardless of level

**Q3 — Slow playback button**
Recommended: **yes** — a 0.75× speed toggle in the card bottom bar,
same as the dictation widget.
Options:
  a) Yes, include slow playback
  b) No, omit for now

**Q4 — Vocabulary anchoring**
Recommended: **Goethe-chapter-anchored** for A1-A2 (scenes draw
vocabulary from the learner's current chapter); **free** for B1.
Options:
  a) Always chapter-anchored
  b) Chapter-anchored for A1-A2, free for B1 (recommended)
  c) Always free — Iris picks vocabulary naturally for the situation

---

## 9  Constraints for the eventual build

- Icons: Lucide or hand-rolled SVG only. No emoji or unicode symbols
  as icons anywhere in the scene card or controls.
- Every form control (button, toggle) is at least 16px tall.
- Reuse the existing widget card container class; do not create a new
  card wrapper style.
- The WordHoverText popover is the existing word-tap popover — do not
  build a new one.

---

## 10  What comes next (not part of this document)

1. Originator picks answers to Q1–Q4.
2. Control session turns this design into 2–3 interactive mocks for
   the scene card UI.
3. Originator picks a mock.
4. Build directive dispatched to iris-worker with the mock as spec.

No build work in this wake.
