<!-- @scry.entry
id: design.iris-scene-transcript-lines~3b9c2639
kind: design
status: active
weight: 0.9
tags:
  - "topic:iris-character-scenes"
  - "iris-character-scenes"
  - "topic:transcript"
  - "transcript"
  - "scope:iris"
  - "iris"
  - "topic:scene"
  - "scene"
summary: >
  Design for iris character scenes as transcript lines (start_scene /
  end_scene markers + per-line character messages). Each scene line
  becomes an ordinary assistant message row in D1 with
  character='lena'|'max'|'sophie' and a SceneLineBlock content block,
  bracketed by __scene_start__ and __scene_end__ sentinel rows that
  carry the scene bar payload. Replaces the single-widget-block approach
  that had to re-implement GermanText, speaker labels, PlayButton,
  translate-swap, and auto-scroll inside a growing item. Also: scene
  lines as turns, scene transcript redesign, start_scene end_scene,
  scene_id grouping, Karl pattern scenes, SceneLineBlock, scene bar
  row, cancel-fill progress bugs, clip_duration_ms, model history note,
  scene reload, existing widget migration.
rationale: >
  The current CharacterSceneWidget is a single growing Virtuoso item.
  Every transcript feature (GermanText, speaker labels, PlayButton,
  translate-swap, auto-scroll) had to be rebuilt inside the widget,
  and each one was missing or broken until individually fixed. The
  per-line architecture dissolves the problem: standard turn bubbles
  inherit every transcript feature for free.
applies: >
  building the iris-scene-transcript-lines feature,
  reviewing iris scene architecture,
  understanding start_scene end_scene message shape,
  diagnosing scene cancel-fill or auto-scroll bugs
seeded_questions:
  - "How should character scene lines be stored in D1?"
  - "What is the start_scene end_scene marker row shape?"
  - "How does the scene bar render with the new architecture?"
  - "What do scene lines look like in model history?"
  - "How should the cancel-fill progress bugs be fixed?"
  - "iris scene lines as turns design"
  - "SceneLineBlock content block"
  - "scene_id D1 column"
@scry.entry.end -->

# Design: iris scene lines as transcript turns

**Date:** 2026-12-12
**Author:** iris-worker
**Status:** design only — no code changed

---

## Perspective

The proposal is correct and I'd take it further: this is the fix the
scene feature needed from the start. The current `CharacterSceneWidget`
is a single growing Virtuoso item, so every transcript capability has
to be reimplemented inside it. Word popovers, speaker labels,
PlayButton, translate-swap, auto-scroll — each one was missing or
broken until individually patched. This is the wrong abstraction.

The Karl model already has the right shape. Karl's lines are ordinary
assistant rows in D1 with `character='karl'`. They get GermanText,
uppercase speaker labels, and the standard turn bubble for free.
The only thing Karl doesn't do that scenes need is: (a) a scene bar
grouping the lines, (b) ordered auto-reveal with per-line audio, and
(c) the cancel-fill footer button during playback. Those are
straightforward additions on top of an already-working pattern.

One divergence from Karl is worth naming: Karl's lines are generated
live by the LLM. Scene lines are pre-authored and pre-TTS'd. The DO
inserts all of them into D1 at once at tool-call time, not one by one
as audio plays. The reveal sequence is entirely client-managed state,
never persisted. This is correct — the client can always show all
lines from history, and new-vs-history is distinguished by whether
the rows arrive via the history broadcast or as live WS events.

---

## 1. Markers

### Row shapes

A scene in D1 is three kinds of rows, all in `messages`, sharing
one `scene_id`:

```
Row kind         character          content
──────────────── ────────────────── ──────────────────────────────
__scene_start__  __scene_start__    [SceneStartBlock]
scene line × N   lena|max|sophie    [SceneLineBlock]
__scene_end__    __scene_end__      [SceneEndBlock]
```

`scene_id` is a new nullable column on `messages`
(migration 00XX below). Every row in a scene carries the same
`scene_id`. The start and end markers carry it; every line row
carries it. Grouping never depends on row order alone.

### Content block types (new additions to `ContentBlock` union)

```ts
// Stored in the __scene_start__ row
interface SceneStartBlock {
  type: 'scene_start'
  scene_id: string
  script_id: string
  title_de: string
  title_en: string
  where_de: string    // e.g. "ein Café in Prenzlauer Berg"
  cefr_level: string
}

// Stored in each scene line row
interface SceneLineBlock {
  type: 'scene_line'
  line_id: string
  scene_id: string
  text_de: string
  text_en: string
  audio_url?: string
  clip_duration_ms?: number  // see §4 — stored at TTS time
}

// Stored in the __scene_end__ row
interface SceneEndBlock {
  type: 'scene_end'
  scene_id: string
}
```

### Schema change

```sql
-- Migration 00XX
ALTER TABLE messages ADD COLUMN scene_id TEXT DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_messages_scene_id
  ON messages (conversation_id, scene_id)
  WHERE scene_id IS NOT NULL;
```

The existing rows are unaffected (`scene_id` defaults to NULL).

### loadHistoryForClient filtering

Currently filters out `__tool_use__`, `__tool_result__`,
`__widget_finish__`. Add `__scene_start__` and `__scene_end__` to
this exclusion list? **No.** The client needs them: `__scene_start__`
carries the scene bar payload (title, where_de); `__scene_end__` marks
the boundary so the client knows the scene is complete.

Both pass through `loadHistoryForClient`. The model history path
(`loadHistory`) filters them out and replaces the entire scene with
a single hidden note (§3).

---

## 2. Lines as character messages

### Storage

```
messages (after migration 00XX):
  id               TEXT  PK
  conversation_id  TEXT
  role             TEXT  = 'assistant'
  character        TEXT  = 'lena' | 'max' | 'sophie'
  scene_id         TEXT  = 'scn_<id>'  ← new column
  content          TEXT  = JSON.stringify([SceneLineBlock])
  status           TEXT  = 'complete'
  created_at       INT
  updated_at       INT
```

Scene characters (lena, max, sophie) are not registered in
`getCharacter()` (which covers quest characters Karl, Mila, Jule).
The history mapping in `loadHistoryForClient` / `onConnect` currently
calls `getCharacter(charId)` and falls back to `charId` as the
speaker name when the character is unknown. Scene characters work
through this fallback: `speakerName = 'lena'` → renders as "Lena"
after a `charAt(0).toUpperCase()` pass. Explicitly registering
lena/max/sophie in a scene-character registry is cleaner and
recommended as part of the build.

### History load → client

```ts
// In onConnect history broadcast:
{
  role: 'assistant',
  speakerName: 'Lena',          // capitalized from character='lena'
  characterId: 'lena',          // passed through for data-speaker attr
  content_blocks: [SceneLineBlock],
  messageId: '...',
  status: 'complete',
}
```

The client's turn renderer reads `content_blocks`. When a block of
`type:'scene_line'` is present, it renders:

- `.turn-speaker` label (LENA — same uppercase, letter-spaced style)
- `PlayButton` for `audio_url`
- `GermanText` for `text_de`
- Translate-swap button for `text_en`
- `data-speaker={characterId}` on the `.turn` element → picks up the
  per-character tint from existing CSS:

  ```css
  .cs-line[data-speaker="sophie"] { background: var(--cs-tint-0); }
  .cs-line[data-speaker="lena"]   { background: var(--cs-tint-1); }
  .cs-line[data-speaker="max"]    { background: var(--cs-tint-2); }
  ```

  Under the new design the class is `.turn` not `.cs-line`, so the
  CSS selector needs updating:

  ```css
  .turn[data-speaker="sophie"] { background: var(--cs-tint-0); }
  .turn[data-speaker="lena"]   { background: var(--cs-tint-1); }
  .turn[data-speaker="max"]    { background: var(--cs-tint-2); }
  ```

### Scene bar

The `__scene_start__` row renders the scene bar (location · 0.75×
chip · Replay all). It is a zero-height turn anchor — no bubble,
just the bar above the first line. The existing `.cs-scene-bar` CSS
is reused; the CSS rule that removes bubble padding for a turn
containing only a `.cs-widget` block needs an equivalent for
`.cs-scene-bar`.

```
.turn-assistant:has(> .cs-scene-bar) {
  /* no bubble padding — bar is full-width */
}
```

---

## 3. What the model sees

Recommendation: **hidden note with inline lines, not character turns.**

Scene lines are pre-authored scripts, not model-generated output.
Injecting them into the model's context window as character-role
messages would (a) confuse Claude about whether it "said" those lines,
(b) waste context on content Claude didn't generate and shouldn't
echo, (c) risk Claude mimicking scene character register in later
turns.

The right model history entry is a single hidden user-side note,
inserted once after the `__scene_end__` row. **The note must include
the German text of each line** — without it, Claude cannot meaningfully
comment on vocabulary or grammar.

```
[A scene was shown: "Lena stellt Sophie vor" (A1) at ein Café in
Prenzlauer Berg.
Lines:
Lena: "Guten Morgen, Sophie! Ich möchte dir meinen Freund vorstellen."
Max: "Hallo! Freut mich sehr."
Sophie: "Schön, dich kennenzulernen."
In your follow-up, comment on one vocabulary item or grammar pattern
from these lines.]
```

The scene lines appear as plain text inside a system note, not as
chat turns. Claude sees them as external content it was shown, not as
prior output — so there is no authorship confusion. Claude can then
genuinely comment (e.g. "Ich möchte + infinitive for polite requests,
or the verb-second rule in the last line").

Note text is built server-side from the stored `SceneLineBlock` rows
at `loadHistory` time, so no extra storage is needed.

The hidden note is stored as an ordinary user message with
`character='__scene_note__'` and excluded from
`loadHistoryForClient` (never shown to the client) but included in
`loadHistory` (sent to the model).

---

## 4. Playback and reveal

### Reveal

Lines arrive at the client over WebSocket at tool-call time (all at
once — see §8 for delivery format). They are hidden until played.
The scene group component (attached to the `__scene_start__` row)
holds a `revealedIds: Set<string>` of line_ids that are visible.
On first play, lines reveal in order as clips play. On Replay, all
lines are already visible — only audio replays, no layout shift.

### Progress tracking (cancel-fill fix)

The four bugs in the current cancel fill trace to inaccurate duration
accounting. The fix uses `clip_duration_ms` stored server-side at
TTS generation time (see §1 `SceneLineBlock.clip_duration_ms`).

```
totalWallMs = sum(clip_duration_ms[i] / rate + 300ms gap) for i < N
            (last line has no gap)

getProgress():
  elapsed = audio.currentTime * 1000 / rate  (live from audio element)
            + accumulated past-line wall-ms
  return min(100, elapsed / totalWallMs * 100)
```

**Bug fixes:**

- **One-frame flicker** (12%→0% at each new line): Caused by
  `elapsedWallMsRef` reset at `playFrom` start. Fix: accumulate
  monotonically from scene start, never reset within a run.

- **98% reached 2.5s early**: Caused by `clip_duration_ms` missing
  → text-length estimate fallback that underestimates long lines.
  Fix: `clip_duration_ms` stored at TTS time eliminates the fallback
  for first play. Client-side `loadedmetadata` capture is kept as a
  safety net for future audio that may lack the field.

- **0.25–0.65s stalls between lines**: The 300ms gap is real wall time
  with no audio element to track. Fix: during the gap,
  `getProgress()` advances `elapsed` from a `gapStartTime` reference
  (`Date.now() - gapStartTime`) rather than a frozen accumulated value.

- **Two-frame empty flash at end**: `setSpeakingIdx(-1)` fires before
  `onScenePlayEnd()`. Fix: batch them in a single update:
  `setSpeakingIdx(-1); onScenePlayEnd?.()` back-to-back with no async
  gap.

### Single active playback

Scene playback continues to register with `setActivePlayback()`. A
new user tap that starts TTS audio for a regular Iris reply stops any
in-flight scene clip via `stopActivePlayback()`.

### Cancel behavior

Cancel stops audio. Already-revealed lines remain visible as text
(current behavior — keep it). The cancel-fill pill returns to
"hold to talk" immediately, with no empty flash.

---

## 5. Reload and history

**After a completed scene**: All rows in D1 (`status='complete'`).
On reload, `loadHistoryForClient` returns them all. Client renders
all lines visible. No auto-play. The scene bar shows "Replay all".

**Mid-scene reload**: The DO inserts all scene rows into D1 at
tool-call time (not one per line as clips play). All rows exist and
are `status='complete'` before the first clip plays. On reload, all
lines render visible. No auto-play.

This means: **the in-flight reveal state is never persisted.** A
user who reloads mid-scene sees the full transcript immediately, with
a Replay button. This is acceptable — the learner doesn't lose any
content, they just see the ending before the beginning.

---

## 6. Migration

Existing `character-scene` widget rows in D1 (stored as single
assistant messages with `[{ type:'widget', widget_type:'character-scene', ... }]`)
continue to render via the existing `CharacterSceneWidget` component.
The old rendering path is kept. New scenes use the new architecture.

No data migration. Old rows render old-style; new rows render
new-style. The `CharacterSceneWidget` component is removed in a
future cleanup after the new path has been live long enough for all
active conversations to roll forward.

---

## 7. Auto-scroll

With one item per line, `Virtuoso.followOutput` fires on each newly
revealed line. The growing-item workaround (`onLineRevealed` callback
triggering a manual scroll) is no longer needed for scene lines.
It still matters for streaming Iris replies (long text grows in a
single turn). The scene reveal loop calls nothing extra for scroll —
Virtuoso handles it.

---

## 8. Weblab

Everything stays behind `iris-character-scenes`.

The old `CharacterSceneWidget` render path is behind the same gate
(it only activates when history contains a `type:'widget'` block
with `widget_type:'character-scene'`). The new scene line render path
also gates on the weblab.

**WS delivery during a live scene**: The DO sends a single
`{ type:'scene', scene_id, lines:[...], where_de, title_de,
title_en, cefr_level, script_id }` event over the WebSocket after
inserting all rows into D1. The client maps each line to a revealed
turn bubble, identifies the event as new (not history), and starts
auto-play. This matches the simplicity of the current widget delivery
while enabling per-line turn rendering. See open question **Q-A**
below.

---

## ASCII transcript sketch

```
                           BEFORE SCENE
┌───────────────────────────────────────────────────────┐
│  IRIS                                            ▶    │
│  Lass uns eine Szene anschauen!                       │
└───────────────────────────────────────────────────────┘

              __scene_start__ row (bar only, no bubble)
┌───────────────────────────────────────────────────────┐
│  ● Scene · ein Café in Prenzlauer Berg   0.75×  Replay│
└───────────────────────────────────────────────────────┘

              scene line rows (one per character turn)
┌───────────────────────────────────────────────────────┐
│  LENA                                            ▶    │  cs-tint-1 bg
│  Hallo Max! Das ist Sophie, meine Mitbewohnerin.      │  GermanText
│                                             [EN]      │  translate-swap
└───────────────────────────────────────────────────────┘
┌───────────────────────────────────────────────────────┐
│  MAX                                             ▶    │  cs-tint-2 bg
│  Hallo Sophie! Ich bin Max. Freut mich!               │
│                                             [EN]      │
└───────────────────────────────────────────────────────┘
┌───────────────────────────────────────────────────────┐
│  SOPHIE                                          ▶    │  cs-tint-0 bg
│  Freut mich auch! Woher kommst du?                    │  speaking:
│                                             [EN]      │  accent border
└───────────────────────────────────────────────────────┘

              __scene_end__ row (no DOM output)

┌───────────────────────────────────────────────────────┐
│  IRIS                                            ▶    │
│  Gut! Hast du "Freut mich" bemerkt?                   │
└───────────────────────────────────────────────────────┘

                        FOOTER DURING SCENE
╔═══════════════════════════════════════════════════════╗
║ ████████████████████░░░░░░░░░░  Cancel  (fills L→R)  ║
╚═══════════════════════════════════════════════════════╝
```

### D1 row shapes (concrete example)

```
id                  char             scene_id   content (abbreviated)
─────────────────── ──────────────── ────────── ───────────────────────
msg_sxyz_start      __scene_start__  scn_sxyz   [{type:"scene_start",
                                                   scene_id:"scn_sxyz",
                                                   script_id:"scene_intro_a1",
                                                   title_de:"Lena stellt Sophie vor",
                                                   title_en:"Lena Introduces Sophie",
                                                   where_de:"ein Café in Prenzlauer Berg",
                                                   cefr_level:"A1"}]

msg_sxyz_line_0     lena             scn_sxyz   [{type:"scene_line",
                                                   line_id:"scene_intro_0",
                                                   scene_id:"scn_sxyz",
                                                   text_de:"Hallo Max! Das ist Sophie...",
                                                   text_en:"Hi Max! This is Sophie...",
                                                   audio_url:"/api/character-scene/audio?...",
                                                   clip_duration_ms:2340}]

msg_sxyz_line_1     max              scn_sxyz   [{type:"scene_line", ...}]
msg_sxyz_line_2     sophie           scn_sxyz   [{type:"scene_line", ...}]
...

msg_sxyz_end        __scene_end__    scn_sxyz   [{type:"scene_end",
                                                   scene_id:"scn_sxyz"}]

msg_sxyz_note       __scene_note__   NULL        (user role)
                                                 "[A scene was shown: ...]"
                                                 (model history only)
```

---

## Open questions

**Q-A: WebSocket delivery format for a live scene**

**Recommended — a:** Send a single `{ type: 'scene', ... }` event
carrying all lines (same pattern as the current `{ type: 'widget' }`
event). The client maps lines to turns. Simple for the DO, no
behavioral change.

a) Single `type:'scene'` event (recommended). Clean and symmetric
   with the current widget delivery.
s) Individual `type:'scene_line'` events, one per row. More faithful
   to the per-turn model; adds ordering coordination overhead.
d) Send as standard turn message events (the same path as Iris text
   turns). Cleanest architecture; client needs logic to hold all
   lines before starting auto-play.

**Q-B: `clip_duration_ms` storage**

The cancel-fill early-reach bug (98% at 2.5s before end) is fixed
by storing the real clip duration server-side at TTS generation time
rather than measuring it client-side from `loadedmetadata`.

**Recommended — f:** Store `clip_duration_ms` in `SceneLineBlock` at
TTS generation time (ElevenLabs returns `Content-Length`; duration
= bytes / (128000/8) for mp3_44100_128). Eliminates the fallback
for first play.

f) Store in `SceneLineBlock` server-side (recommended).
j) Keep measuring client-side from `loadedmetadata`. Same behavior
   as today; flicker and early-reach bugs possible on first play.

**Q-C: Hidden model note format**

Scene lines should not enter model history as character turns
(they're pre-authored, not model output). A single hidden note is
the right shape. Exact format:

**Recommended — k:**

k) `[A scene was shown: "TITLE" (CEFR). The learner observed N
   lines of natural German at LOCATION. Comment on vocabulary or
   grammar from the scene in your follow-up.]`

   Enough for Claude to give a useful follow-up without loading the
   full transcript into context.

l) Minimal: `[Scene completed: script_id=X, N lines shown]`
q) Full scene transcript as character turns (like Karl). Claude can
   reference specific lines. Expensive; risks Claude echoing or
   mimicking pre-authored lines.

---

## Addendum (2026-12-12): Preload + one schedule + one CSS fill

**Originator decision (2026-12-12):** The §4 "Progress tracking"
approach (rAF + accumulated `elapsedWallMsRef`) is replaced by this
addendum. No per-frame JS progress. One CSS animation for the fill.

### Context: four measured bugs

The cancel fill currently has four problems the addendum addresses:

| Bug                     | Root cause in current impl.           |
|-------------------------|---------------------------------------|
| Per-line flicker        | rAF reads stepped elapsedWallMsRef    |
| Finish ~2.5 s early     | Total estimated, not real durations   |
| Stall gaps between lines| rAF stalls when no audio.currentTime  |
| Empty flash at end      | 1-frame gap before 100% write         |

### A. Preloading

Before the first clip plays, create `HTMLAudioElement` for each line
with `preload='metadata'`, listen for `loadedmetadata`, and wait for
all to resolve. Timeout per clip: 5 000 ms. Failed clips fall back to
text-length estimate:

```
fallback_ms = 900 + text_de.length * 75
```

If all clips fail, fall back to the existing playFrom behavior
(no preload, estimate-based).

**What the user sees during preload:**

```
● Scene · ein Café in Prenzlauer Berg   [loading…]
```

A single muted "Scene loading…" text in the scene bar row, with no
slow/replay chips. If preload exceeds 3 s, add "Taking longer than
usual" under it. Chips appear only after preloading completes.

### B. One schedule

After all durations are known, compute once before playback:

```
dur[i]    = (lineDurActualMsRef[i] ?? fallback_ms_i) / rate
offset[i] = sum(dur[j] + 300ms_gap for j < i)
total_ms  = offset[N-1] + dur[N-1]
```

Record `startT = performance.now()`. Schedule each line's audio
start + reveal as:

```
setTimeout(action, offset[i] - (performance.now() - startT))
```

Clamp negative delays to 0. No line can stall or drift relative to
`startT`. Store all handles in `scheduleHandlesRef` for cancel.

Slow-mode toggle during playback: stop, recompute with new rate,
restart from current line index. Same as today.

### C. One CSS fill animation

The `onScenePlayStart` signature changes:

```ts
// Old: (getProgress: () => number, cancel: () => void) => void
// New: (total_ms: number, cancel: () => void) => void
```

The parent sets `--cs-total-ms: ${total_ms}ms` and adds
`.cs-cancel--filling` to the pill at the same moment as the first
line's audio fires.

```css
.cs-cancel--filling {
  animation: cs-fill-progress var(--cs-total-ms, 10s) linear forwards;
}

@keyframes cs-fill-progress {
  from { /* 0% — gradient at left edge */ }
  to   { /* 100% — gradient full width */ }
}
```

No `requestAnimationFrame` loop in the parent. No `--cs-progress`
custom property updates. The CSS engine runs the fill independently
of the JS audio state.

How each bug is eliminated:

- **Flicker**: CSS animation is continuous — no per-line stepped
  JS updates.
- **Early finish**: Durations come from preloaded real values, not
  text-length estimates.
- **Stall gaps**: CSS runs independently of `audio.currentTime`.
- **Empty flash**: `animation-fill-mode: forwards` holds end state.

### D. Cancel and Replay

**Cancel** (user taps filling pill):

1. Increment `runRef.current`.
2. `clearTimeout` all `scheduleHandlesRef` entries.
3. Pause current audio element.
4. Remove `.cs-cancel--filling` class (animation stops at current
   position, then fill resets on removal).
5. Set `shownCount = N` — remaining lines appear as text only.
6. Call `onScenePlayEnd?.()`.

**Replay all:**

1. Set `shownCount = 0` (re-reveal on schedule).
2. Recompute `dur[]` / `offset[]` from cached durations (no
   re-preload). Create new `Audio(url)` instances from same URLs.
3. `startT = performance.now()`. Remove `.cs-cancel--filling`, then
   re-add it (forces CSS animation restart).
4. Fire setTimeout chain.

**Single-line Play button:**

Do not call `onScenePlayStart`. No footer fill animation for single
lines. If a full scene play is in-flight, cancel it first (increment
`runRef`, clear handles), then play the single line.
