<!-- @scry.entry
id: design.iris-character-scenes~5f4d59d5
kind: design
status: draft
weight: 0.7
tags:
  - "scope:iris"
  - "iris"
  - "topic:character-scenes"
  - "character-scenes"
  - "topic:tts"
  - "tts"
  - "topic:widget"
  - "widget"
  - "topic:cast"
  - "cast"
summary: >
  Design for iris character scenes: example conversations acted out by a
  recurring cast of five Berlin characters (Lena, Max, Sophie, Tobias,
  Anna). The learner watches from the outside — not a participant — while
  characters exchange lines in their own voices. New widget type
  `character-scene`. Distinct from quests (interactive). Behind new weblab
  `iris-character-scenes`. Pre-authored for A1–A2; Claude-generated for
  B1+. Also: character scenes, example conversation, recurring cast,
  multi-speaker TTS, scene widget, scene card, dialogue viewer, Berlin
  cast, witness mode, omniscient learner, example dialog, voiced scene.
rationale: >
  The originator observed (2026-12-11) that when asked for an example
  conversation, Iris narrates a dialogue as a text block in a single
  voice. This design turns that into a first-class feature: distinct
  voices, a persistent cast, a scene card UI, and cached audio for
  replay.
applies: >
  building the character-scene widget, adding a new weblab feature key,
  designing a recurring cast for iris, designing multi-speaker TTS flows,
  reviewing iris widget system
seeded_questions:
  - "How does iris show example conversations with multiple speakers?"
  - "What is the iris character-scenes cast?"
  - "How does the character-scene widget work?"
  - "How is character-scene audio generated and cached?"
  - "What is the difference between a character scene and a quest?"
  - "iris character scene widget type"
  - "iris cast of characters for example dialogues"
@scry.entry.end -->

# Iris Character Scenes — Design

**Status:** draft (2026-12-11)
**Weblab:** `iris-character-scenes` (default off)
**Deliverable:** design doc only. No build until the control session
produces a mock and the originator picks a direction.

---

## Motivation

When a beginner learner asks "Can you show me two people meeting?" Iris
currently writes a text block in a single bubble, voiced by Iris alone:

    Anna: Hallo! Ich heiße Anna. Wie heißt du?
    Ben: Hallo Anna! Ich heiße Ben. Freut mich!

This design turns that into a widget: each line plays in its own voice,
characters are consistent across sessions, and the learner watches as
an observer rather than a participant.

---

## 1. The Cast

Five characters based in or near Berlin. They share a world with Karl,
Mila, and Jule (the quest characters) but are a distinct social circle —
they may visit Karl's bakery or run into Jule at a venue, but they are
not quest hosts themselves (see Q4).

### Lena — central character

| Field           | Value                                       |
|-----------------|---------------------------------------------|
| Age             | 29                                          |
| Job             | Product manager at a Berlin SaaS startup    |
| Lives           | Prenzlauer Berg                             |
| Personality     | Curious, warm, quietly ambitious. Asks good |
|                 | questions. Comfortable in Standard German   |
|                 | but softens to colloquial when relaxed.     |
| Relationship    | Central — all other characters orbit her   |
| Speech traits   | Standard German, modern register, the      |
|                 | natural "normal" anchor for learners        |
| Voice target    | Female, 28–32, warm, clear, unhurried      |

Ongoing story thread: Lena is settling into her first leadership role
after a promotion. The team is half-remote; she navigates the tension
between being friendly and being decisive.

### Max — close friend

| Field           | Value                                       |
|-----------------|---------------------------------------------|
| Age             | 31                                          |
| Job             | Secondary school teacher, Neukölln          |
| Lives           | Neukölln                                    |
| Personality     | Relaxed, funny, slightly cynical about      |
|                 | institutions. Talks more than he listens.   |
| Relationship    | Lena's oldest friend; they met at uni       |
| Speech traits   | Colloquial, youth-adjacent slang (nicht     |
|                 | mehr ganz jung aber so tut er), drops       |
|                 | sentence subjects: "Ist total verrückt."    |
| Voice target    | Male, 29–34, relaxed, slightly warm        |

Thread: Max started dating someone new. He is unusually reluctant to
introduce them to Lena, which is new behavior.

### Sophie — flatmate

| Field           | Value                                       |
|-----------------|---------------------------------------------|
| Age             | 27                                          |
| Job             | Bookseller at an independent Buchhandlung   |
| Lives           | Prenzlauer Berg (same flat as Lena)         |
| Personality     | Earnest, reads constantly, slightly anxious |
|                 | about money, secretly planning to open her  |
|                 | own bookshop.                               |
| Relationship    | Lena's flatmate, close but newer friend     |
| Speech traits   | Slightly more formal register than Lena,    |
|                 | precise vocabulary, quotes books             |
| Voice target    | Female, 25–30, slightly earnest, clear      |

Thread: Sophie found a potential lease for her bookshop but the rent
requires a co-signer. She hasn't asked Lena yet.

### Tobias — coworker

| Field           | Value                                       |
|-----------------|---------------------------------------------|
| Age             | 34                                          |
| Job             | Engineering lead at Lena's startup          |
| Lives           | Friedrichshain                              |
| Personality     | Practical, dry humor, allergic to ambiguity,|
|                 | secretly competitive. Trusts Lena but needs |
|                 | convincing on new ideas.                    |
| Relationship    | Lena's colleague and closest work ally      |
| Speech traits   | Professional-casual, Anglicisms from        |
|                 | startup culture ("das macht Sinn", "der     |
|                 | Rollout", "ein Update schicken"), short     |
|                 | sentences, rarely jokes                     |
| Voice target    | Male, 32–37, measured, slightly clipped     |

Thread: Tobias is quietly applying for jobs elsewhere. He doesn't know
that Lena has noticed.

### Anna — Lena's mother

| Field           | Value                                       |
|-----------------|---------------------------------------------|
| Age             | 59                                          |
| Job             | Retired nurse, volunteers at a Potsdam      |
|                 | community garden                            |
| Lives           | Potsdam (calls on video chat)               |
| Personality     | Warm, slightly worried, tells long          |
|                 | stories. Loves asking questions. Gives      |
|                 | unsolicited advice lovingly.                |
| Relationship    | Lena's mother                               |
| Speech traits   | Slightly more formal/traditional German,    |
|                 | uses idioms ("das ist nicht von schlechten  |
|                 | Eltern"), slower pace than Lena             |
| Voice target    | Female, 55–65, warm, unhurried, maternal   |

Thread: Anna thinks Lena works too much. She keeps suggesting Lena
visit Potsdam. She still uses "Sie" with Lena's colleagues when asking
about them.

---

## 2. Shared world vs. quest characters

Recommended: **shared universe, distinct social circles.** Scene
characters may incidentally visit Karl's bakery or Jule's venue in
scene scripts, which makes the Berlin world feel coherent. But scene
characters are never quest hosts — the learner never speaks to them
directly. The two systems are operationally independent.

---

## 3. When Iris uses it

Two triggers, both guarded by the `iris-character-scenes` weblab:

**Explicit request.** The learner asks for a dialogue, example
conversation, or scene ("Zeig mir, wie zwei Leute sich vorstellen",
"Can you show me an example?"). Iris responds with a commentary
message first, then emits a `character-scene` widget.

**Iris-initiated.** When Iris judges that a scene would illustrate the
current vocabulary or grammar point better than a prose example, it
calls the `show_scene` tool. Heuristic: use a scene when the teaching
point involves turn-taking, greetings, register differences, or social
context — things that read better in dialogue.

**Scene selection logic:**

- Iris picks characters appropriate for the situation type:
  - Social / friendship: Lena + Max or Lena + Sophie
  - Work / professional: Lena + Tobias
  - Family / phone call: Lena + Anna
  - Multi-character scene: any three-way combination
- Scene vocabulary drawn from the learner's active Goethe chapter
  (FK from `scene_scripts.chapter_id` to `lessons`). At A1-A2 this
  is enforced; at B1+ the script may range freely.
- Level gating via `cefr_level` on each scene script. Iris does not
  show a B1 scene to an A1 learner.

---

## 4. What the learner sees and hears

### Scene card (new widget type: `character-scene`)

The scene renders in a single card, inline in chat, using the existing
widget card container styles. Layout sketch:

    ┌─────────────────────────────────────────────────┐
    │  "Lena trifft Sophie im Flur"                   │
    │  A1 · 4 lines · Prenzlauer Berg                 │
    ├─────────────────────────────────────────────────┤
    │  Lena  [►]  Hallo! Ich bin gerade               │
    │             nach Hause gekommen.                 │
    │                                                  │
    │  Sophie [►] Oh, schon? War es ein               │
    │             langer Tag?                          │
    │                                                  │
    │  Lena  [►]  Ja, ziemlich. Und bei dir?          │
    │                                                  │
    │  Sophie [►] Gut. Ich habe heute ein             │
    │             neues Buch bekommen.                 │
    ├─────────────────────────────────────────────────┤
    │  [Show translation]  [Replay all]               │
    └─────────────────────────────────────────────────┘

Details:

- **Name label** in the character's accent color (a fixed palette
  per character, TBD by mock). No emoji or unicode icons.
- **Per-line play button** (Lucide `play` icon, 44px tap target) —
  replays that line in the character's voice.
- **Auto-play.** On first render the scene plays through in order,
  with a brief pause between lines (~0.4 s).
- **Show translation** toggle (bottom bar) — reveals the English
  gloss for every line simultaneously. Per-line toggle is a secondary
  option; see Q5.
- **Replay all** button — restarts the auto-play sequence from the
  top.
- **Tap a word** — taps any word in a line to open the existing word
  popover (WordHoverText or equivalent), showing definition and audio.
- **Iris's commentary** lives in the message bubble above the widget,
  not inside the card. The card is the scene; Iris narrates context
  ("Lena hat einen langen Tag gehabt…") and then the widget appears.
- After the scene completes (auto-play finishes or learner scrolls
  past), Iris may follow with a comprehension question or vocab note.
  This is Iris's normal next turn, not part of the widget.

---

## 5. Voices

Each character needs a distinct ElevenLabs voice. The TTS model is
the existing ElevenLabs Multilingual v2 stack (same as Karl, Mila,
Jule, Iris). Language: `de` (German); scene lines are always German,
the learner's native language is never used in the audio.

**Voice characteristics needed (specific IDs require audition):**

| Character | Target characteristics                         |
|-----------|------------------------------------------------|
| Lena      | Female, 28–32, warm, clear, unhurried, natural |
|           | Standard German. No strong dialect.            |
| Max       | Male, 29–34, relaxed, slightly warm, Berlin    |
|           | colloquial. Not as gruff or fast as Karl.      |
| Sophie    | Female, 25–30, slightly earnest, precise,      |
|           | quieter energy than Mila.                      |
| Tobias    | Male, 32–37, measured, professional-casual,    |
|           | controlled. Not as extreme as Karl's pace.     |
| Anna      | Female, 55–65, warm, unhurried, maternal,      |
|           | slightly more formal register.                 |

The existing characters (Karl: `1WBHU5WUOkvCxWX1Cjgt`, Mila:
`EXAVITQu4vr4xnSDxMaL`, Jule: `GZ4Drf4xrXoZUqMkEBj3`, Iris:
`XB0fDUnXU5powFXDhCwa`) must not be reused for scene characters.

**Audition process:** follow the same procedure used for Jule
(2026-12-06) — generate 3–5 candidate voice samples using the
existing `/api/tts` endpoint, collect in `agent/design/mocks/
character-scenes-voice-samples/`, and report candidates to the
originator for a pick.

### Cost per scene

Estimate: 5 speakers × 4 lines × 60 chars per line = 1,200 chars
≈ 1,200 characters of TTS. At ElevenLabs Multilingual v2 pricing
(~$0.18/1,000 chars), one scene costs ~$0.22 in audio generation.

**Caching is required.** Cache key: `{voice_id}:{hash(text_de)}`.
Pre-authored A1–A2 scripts are pre-generated at deploy time (via a
script analogous to the existing TTS pre-warm). Generated (B1+)
scripts are generated on-demand and cached in DO ephemeral storage
or CF KV (TTL: 7 days). Re-using a scene the learner already heard
costs $0.

**Latency.** Pre-authored scenes: all audio pre-fetched, instant
play. Generated scenes: lines 1–2 sent while lines 3–N are
generating concurrently (similar to current streaming TTS). The card
renders immediately with text; audio arrives per line.

---

## 6. Data model and persistence

### New table: `character_scene_scripts`

```sql
CREATE TABLE character_scene_scripts (
  script_id    TEXT PRIMARY KEY,  -- e.g. "scene_lena_sophie_a1_greet"
  title_de     TEXT NOT NULL,
  title_en     TEXT NOT NULL,
  cefr_level   TEXT NOT NULL,     -- 'A1' | 'A2' | 'B1'
  chapter_id   INTEGER REFERENCES lessons(chapter_id),
  characters   TEXT NOT NULL,     -- JSON: ["lena","sophie"]
  lines        TEXT NOT NULL,     -- JSON array (see below)
  is_published INTEGER DEFAULT 0
);
```

Each entry in `lines`:

```json
{
  "speaker_id": "lena",
  "text_de": "Hallo! Ich bin gerade nach Hause gekommen.",
  "text_en": "Hi! I just got home.",
  "audio_key": "sha256-of-voice_id+text_de"
}
```

### Widget type: `character-scene`

Extends the existing `Widget` discriminated union:

```typescript
interface SceneLine {
  line_id: string
  speaker_id: string   // 'lena' | 'max' | 'sophie' | 'tobias' | 'anna'
  text_de: string
  text_en: string
  audio_url?: string   // pre-signed URL or DO ephemeral, present on delivery
}

interface CharacterSceneWidget extends WidgetBase {
  type: 'character-scene'
  script_id: string
  title_de: string
  title_en: string
  cefr_level: string
  lines: SceneLine[]
}
```

No learner response is captured — this is an observation widget, not
an exercise. Status transitions: `active` (auto-playing or paused) →
`completed` (learner dismissed or Iris moved on). Persisted via the
existing `widget_sessions` table with `widget_type = 'character-scene'`
and no `widget_answers` rows.

### New table: `character_scene_tts_cache`

```sql
CREATE TABLE character_scene_tts_cache (
  cache_key    TEXT PRIMARY KEY,  -- sha256(voice_id + text_de)
  voice_id     TEXT NOT NULL,
  text_de      TEXT NOT NULL,
  audio_url    TEXT NOT NULL,     -- CF R2 or KV URL
  generated_at INTEGER NOT NULL,
  expires_at   INTEGER           -- NULL = permanent (pre-authored)
);
```

---

## 7. Weblab

Feature key: `iris-character-scenes`
Default treatment: `control` (off for all users)
Default off: add to `FEATURE_KEYS_FOR_CLIENT` in `worker/weblab.ts`
so the originator can flip it to `on` per-email at `/admin/weblabs`.

The `show_scene` tool is only registered in the Claude tool list when
`iris-character-scenes` resolves to a non-control treatment. When it
is off, Iris falls back to its current text-block behavior.

---

## 8. Open questions for the originator

**Q1. Shared world with quest characters?**

Recommendation: **yes — shared universe.** Scene characters may visit
Karl's bakery or cross paths with Jule. Keeps Berlin coherent.

a) Yes, shared universe.
s) No, keep them fully separate.

---

**Q2. Pre-authored A1–A2 vs. Claude-generated scenes at all levels?**

Recommendation: **pre-authored for A1–A2, Claude-generated for B1+.**
Controlled vocabulary matters most at A1 (learners cannot recover from
an out-of-level word). At B1+ the learner can handle natural variation.

a) Pre-authored A1–A2 + generated B1+. (Recommended)
s) Generated at all levels (simpler system, less curation work).
d) Pre-authored at all levels (most reliable, most authoring effort).

---

**Q3. Replay a scene after first play?**

Recommendation: **yes — keep "Replay all" always visible** at the
bottom of the card.

a) Yes, always-visible Replay all button.
s) No auto-replay; per-line replay only.

---

**Q4. Can scene characters become quest hosts eventually?**

Recommendation: **defer.** No build commitment now.

a) Defer — scene-only for now.
s) Yes — design them as future quest hosts from the start (adds
   grading_weights and relationship_tier fields to the data model now).

---

**Q5. Translation: per-scene toggle or per-line toggle?**

Recommendation: **per-scene toggle.** One "Show translation" button
at the bottom reveals all lines at once — simpler UI, matches how
subtitles work.

a) Per-scene toggle (one button reveals all). (Recommended)
s) Per-line toggle (each line has its own toggle).
d) Both — per-scene primary, per-line secondary.

---

**Q6. Five characters, or start smaller?**

The design proposes five characters (Lena, Max, Sophie, Tobias, Anna).
Launching all five at once means five voice auditions and five voice
costs. An alternative is launching with three (Lena, Max, Sophie) and
adding the work and family characters later.

Recommendation: **three to start** (Lena, Max, Sophie). Cover the
most common learner scenario (young adults, friends, city life) and
save Tobias and Anna for a follow-up.

a) Three to start: Lena, Max, Sophie. (Recommended)
s) All five from launch.
