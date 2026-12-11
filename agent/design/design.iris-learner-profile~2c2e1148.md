<!-- @scry.entry
id: design.iris-learner-profile~2c2e1148
kind: design
status: active
weight: 0.9
tags:
  - "scope:iris"
  - "iris"
  - "topic:learner-profile"
  - "learner-profile"
  - "topic:memory"
  - "memory"
  - "topic:system-prompt"
  - "system-prompt"
  - "topic:calibration"
  - "calibration"
  - "topic:goals"
  - "goals"
  - "topic:north-star"
  - "north-star"
depends_on:
  - "design.iris-user-facts-memory~8e5ea07a"
  - "design.iris-a1-german-grammar~3e1de513"
summary: >
  Always-injected iris learner profile: level, background, and goals
  list as a persistent north star. Per-user, per-language D1 row
  (learner_profiles table) plus separate learner_goals table (goal
  text, progress note, target_date, status open/closed). level stored
  as both level_text (free text) and level_cefr (CEFR enum, nullable).
  Daily check-in: Iris asks about goals once per learner-local calendar
  day at the start of the first conversation, never mid-session.
  level_cefr derived by Haiku when learner edits level_text in UI.
  Cap: 5 open goals max. Multi-language UI on hold; Memories tab shows
  active language only. Also: iris learner profile, north star, learner
  goals list, goal progress note, multiple goals, daily check-in,
  level_cefr, level_text, CEFR level enum, Haiku level derivation,
  last_goal_check_in, goal open closed status, learner_goals table,
  update_learner_profile tool, add_goal tool, update_goal_progress
  tool, close_goal tool, grammar topics steering, 8-week urgency cutoff,
  per-language profile, always-injected slot.
rationale: >
  Calibration collects level and background but loses them after
  tutorial completes — tutorial_memory is tutorial-scoped, not
  post-tutorial. Nothing captures goals at all. user_facts N=10
  recency/FTS selection means a goal stored as a fact could fail
  to inject on a given turn. The learner's goal is the highest-
  leverage context Iris can have: it steers every vocab chapter,
  quest, grammar topic, and conversation direction. It must be
  present on every turn, without exception, not subject to fact
  rotation.
applies: >
  building iris learner profile feature, adding goal-steering to iris,
  implementing update_learner_profile tool, implementing add_goal tool,
  implementing update_goal_progress tool, implementing close_goal tool,
  modifying iris calibration to capture goals, designing learner profile
  UI on Memories tab, adding daily check-in to iris, implementing
  level_cefr derivation via Haiku, placing always-injected system
  prompt slot relative to cache_control
seeded_questions:
  - "How does iris remember the learner's goals?"
  - "What is the iris learner profile?"
  - "Where are learner level and background stored after calibration?"
  - "How does iris inject learner goals into the system prompt?"
  - "What is the update_learner_profile tool?"
  - "What is the add_goal tool?"
  - "What is the update_goal_progress tool?"
  - "What is the close_goal tool?"
  - "How does iris use goals as a north star?"
  - "iris learner profile system prompt injection"
  - "iris goals always injected"
  - "calibration goals question iris"
  - "learner_profiles table schema"
  - "learner_goals table schema"
  - "iris daily check-in goals"
  - "iris goal progress note"
  - "level_cefr derivation iris"
  - "how often does iris ask about goals"
@scry.entry.end -->

# Iris: Always-Injected Learner Profile

**Status:** active — design only, no code yet.
**Originated:** 2026-12-09, originator directive.
**Updated:** 2026-12-11, originator Q1–Q6 decisions recorded.

---

## §1  Problem

Calibration asks the learner's level and writes a free-text note to
`users.tutorial_memory`. That note is tutorial-scoped — it's only
read while the tutorial runs, invisible after `complete_tutorial`.
Nothing captures learning goals. The result: Iris starts every post-
calibration session knowing nothing about who the learner is or what
they want.

`user_facts` (design.iris-user-facts-memory~8e5ea07a) is not the
answer here. Its N=10 recency+FTS selection means a goal stored as a
fact may fail to inject on a given turn. The learner's level and goal
are the highest-leverage context Iris carries — they must be present
on **every** turn, not subject to fact rotation.

---

## §2  Data Model

Two tables: `learner_profiles` (one row per user per language) and
`learner_goals` (one row per goal, any number per user per language).

```sql
CREATE TABLE learner_profiles (
  user_id            TEXT NOT NULL
                       REFERENCES users(id) ON DELETE CASCADE,
  language_code      TEXT NOT NULL,
  level_text         TEXT,         -- free text, as stated by learner
  level_cefr         TEXT          -- nullable; A1/A2/B1/B2/C1/C2
                       CHECK (level_cefr IS NULL
                              OR level_cefr IN
                              ('A1','A2','B1','B2','C1','C2')),
  background         TEXT,         -- 1-2 sentences, free text
  last_goal_check_in TEXT,         -- YYYY-MM-DD in learner's timezone
  timezone           TEXT,         -- IANA string, e.g. 'America/Phoenix'
  created_at         TEXT NOT NULL
                       DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at         TEXT NOT NULL
                       DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (user_id, language_code)
);

CREATE TABLE learner_goals (
  id            TEXT NOT NULL
                  DEFAULT (lower(hex(randomblob(16)))),
  user_id       TEXT NOT NULL
                  REFERENCES users(id) ON DELETE CASCADE,
  language_code TEXT NOT NULL,
  goal          TEXT NOT NULL,     -- specific, concise goal text
  progress_note TEXT,              -- plain-words note on current status
  target_date   TEXT,              -- YYYY-MM-DD, optional deadline
  status        TEXT NOT NULL
                  DEFAULT 'open'
                  CHECK (status IN ('open', 'closed')),
  created_at    TEXT NOT NULL
                  DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at    TEXT NOT NULL
                  DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  closed_at     TEXT,
  PRIMARY KEY (id)
);
```

**Notes:**

- `level_text` stores the learner's own words ("early beginner",
  "conversational-ish"). `level_cefr` is the machine-usable value —
  nullable when the level is unclear. Code uses `level_cefr` for
  content selection; Iris reads `level_text` when talking to the
  learner.
- `last_goal_check_in`: the date (in the learner's local timezone)
  of the last Iris goal check-in. Null = never checked in. Used by
  the daily check-in gate (§4.3).
- `timezone`: IANA timezone string sent by the client on session
  connect. Used to determine whether a new learner-local day has
  started. Null/missing → fall back to UTC.
- `learner_goals.progress_note`: a short plain-English update on how
  the goal is going, e.g. "Berlin trip, March 14: ordering food is
  solid, still freezes on directions". Written by Iris, not the
  learner (though the learner can edit it in the UI). Injected with
  the goal in the north-star prompt.
- **Goal cap:** 5 open goals max. If the learner tries to add a
  sixth, Iris explains they already have 5 open goals and asks them
  to close or update one first.
- `ON DELETE CASCADE` from `users(id)` on both tables satisfies
  GDPR erasure. When a user account is deleted, their profiles and
  all goals are removed.
- PRIMARY KEY on `learner_profiles` is `(user_id, language_code)`.
  UPSERT writes: INSERT ... ON CONFLICT (user_id, language_code)
  DO UPDATE SET <changed fields>, updated_at = ...
- **Relation to `memories_enabled`:** the learner profile is
  *product configuration*, not "memories". `memories_enabled = 0`
  disables user_facts injection and extraction. It does NOT affect
  the learner profile — the profile is always injected.

---

## §3  Tools

Four tools replace the original single `update_learner_profile`.

### 3.1  `update_learner_profile`

Writes level and background to `learner_profiles`. Iris calls this
during calibration and when the learner updates their self-description.

```typescript
{
  name: "update_learner_profile",
  description: `Update the learner's level or background.
Call during calibration after the learner states their level and
background. Call again when they significantly revise their
self-description. Only pass fields that changed.`,
  input_schema: {
    type: "object",
    properties: {
      level_text: {
        type: "string",
        description: "Learner's level in their own words, e.g.\
 'A1', 'early beginner', 'conversational intermediate'."
      },
      level_cefr: {
        type: "string",
        enum: ["A1","A2","B1","B2","C1","C2"],
        description: "CEFR level you infer from level_text.\
 Omit when you cannot confidently assign one."
      },
      background: {
        type: "string",
        description: "Brief background, e.g. 'studied German\
 in high school, hasn\\'t spoken it in 10 years'."
      }
    }
  }
}
```

**Handler:** UPSERT into `learner_profiles`. Null/omitted fields leave
existing values unchanged.

**UI edit path:** when the learner edits `level_text` in the Memories
tab, the PATCH handler calls the same UPSERT but runs a Haiku call
first to derive `level_cefr` from the new text if Iris did not provide
one. Use `claude-haiku-4` (~100 input tokens, ~5 output, ~$0.00008
per call). The Haiku call is non-blocking: if it fails, store null
for `level_cefr` and proceed.

### 3.2  `add_goal`

Adds a new goal to `learner_goals`. Iris calls this when the learner
states a new goal (during calibration or in-session).

```typescript
{
  name: "add_goal",
  description: `Add a new learning goal. Call when the learner
states a goal that is not already tracked. If there are already
5 open goals, explain and ask them to close or update one first.`,
  input_schema: {
    type: "object",
    required: ["goal"],
    properties: {
      goal: {
        type: "string",
        description: "Specific, concise goal text, e.g.\
 'trip to Berlin in March — order food, ask directions'."
      },
      target_date: {
        type: "string",
        description: "Optional ISO 8601 deadline, e.g.\
 '2027-03-15'."
      }
    }
  }
}
```

**Handler:** INSERT INTO `learner_goals`. Enforce cap: if the user
already has 5 open goals, return an error; Iris must tell the
learner.

### 3.3  `update_goal_progress`

Updates the progress note on an existing open goal. Iris calls this
during the daily check-in and whenever the learner reports progress.

```typescript
{
  name: "update_goal_progress",
  description: `Update the progress note on an open goal. Call
during goal check-in or when the learner reports how a goal is
going. goal_id comes from the learner profile in your context.`,
  input_schema: {
    type: "object",
    required: ["goal_id", "progress_note"],
    properties: {
      goal_id: {
        type: "string",
        description: "ID of the goal to update."
      },
      progress_note: {
        type: "string",
        description: "Plain-words note, e.g. 'ordering food\
 is solid, still freezes on directions'."
      }
    }
  }
}
```

**Handler:** UPDATE `learner_goals` SET progress_note, updated_at
WHERE id = goal_id AND status = 'open'. Also update
`learner_profiles.last_goal_check_in` to today's date in the
learner's timezone.

### 3.4  `close_goal`

Marks a goal as closed (met or dropped). Closed goals leave the
north-star prompt but stay visible (and deletable) in Memories.

```typescript
{
  name: "close_goal",
  description: `Close a goal that is met or the learner wants
to retire. It stays visible in Memories but is removed from
the north-star prompt.`,
  input_schema: {
    type: "object",
    required: ["goal_id"],
    properties: {
      goal_id: {
        type: "string",
        description: "ID of the goal to close."
      }
    }
  }
}
```

**Handler:** UPDATE `learner_goals` SET status = 'closed',
closed_at = now WHERE id = goal_id.

**Failure (all tools):** silent. If a D1 write fails, Iris should
not surface it to the learner. The profile will reflect the old
state until the next write succeeds.

---

## §4  Prompt Text

### 4.1  Calibration additions

After collecting level and background, add one more question:

```
After confirming the learner's level and brief background, ask:

"And what's your main goal with [language]? For example — an upcoming
trip, keeping up with family, enjoying films or music, or just getting
to conversational fluency. What would feel like success to you?"

Listen to their answer. If they mention a specific event (a trip, a
visit, a conference), ask once: "Do you have a rough timeframe — like
when is the trip?" Only if they confirm a date, include target_date.

Then call update_learner_profile with level_text, level_cefr, and
background. Call add_goal with the goal text and target_date (if
confirmed).
```

### 4.2  Injected profile block

When a profile row exists, inject this block into the system prompt
(see §5 for placement). Goals are sorted: open goals whose
target_date is under 8 weeks from today first; remaining open goals
by created_at. Only open goals appear in the prompt.

```
Learner profile for [language]:
- Level: [level_cefr if set, then " — "][level_text]
- Background: [background]

Goals:
[N]. [goal text][, target: target_date if set]
     Progress: [progress_note if set]
...

Use this as your north star. When steering the conversation,
suggest vocabulary chapters, quests, grammar lessons, and
conversation practice themes that serve these goals. Frame
progress in terms of the learner's goals — "you can now order
food in German" lands better than "chapter 3 done".

When a goal's target date is under 8 weeks from today, lean
practice toward that goal. Do not mention the timeline or
any time pressure to the learner.
```

If `level_cefr` is null, omit it and show only `level_text`. If
a goal has no `progress_note`, omit the Progress line. If no
open goals exist, omit the Goals section entirely and include
the daily check-in directive (§4.3, Case A) instead.

### 4.3  Daily check-in directive

The daily check-in fires at most once per learner-local calendar day,
at the start of the first conversation that day, never mid-lesson
and never after the first turn.

**Gate:** inject this directive when:
- `last_goal_check_in` is null, **OR**
- `last_goal_check_in` is earlier than today's date in the learner's
  local timezone (from `learner_profiles.timezone`; fall back to
  UTC if null).

After `update_goal_progress` or `add_goal` is called, the handler
updates `last_goal_check_in` to today's date in the learner's
timezone. The next turn's prompt omits the directive.

**Case A — no open goals:**
```
One-time task: This learner has no learning goal yet. Early in
this conversation, ask once, conversationally: "By the way, what's
your main goal with [language]?" Listen to their answer; if they
mention a specific event, ask once for a timeframe. Call add_goal
with the result. Do not ask again today if they brush it off.
```

**Case B — open goals exist (check-in):**
```
Check-in task: At the start of this conversation, ask briefly how
one open goal is going — pick the most time-sensitive (closest
target_date), or most recently created if no dates are set.
Something like: "How's the [goal] coming?" Listen and call
update_goal_progress with a plain note of what they said. If the
learner doesn't want to talk about it, do not press — skip the
update and do not set last_goal_check_in (so the check-in fires
again tomorrow).
```

**No second attempt.** If the learner brushes off a check-in
(Case B), do NOT call `update_goal_progress`. The gate condition
remains open and the check-in fires again the next day.

---

## §5  Injection Placement and Caching

### 5.1  Position in the system block

The system block layout (after both user_facts and learner profile are
wired) is:

```
[system block: cache_control ephemeral here]
  §A. Base Iris prompt (style rules, tool hints)
  §B. Language target rules
  §C. Learner profile  ← NEW — always present, rarely changes
  §D. Vocab cards for today (daily churn)
  §E. What you know about this person (user_facts, N=10)
  [end of system block]
```

The profile goes in §C — after the base prompt and language rules
(very stable), before vocab cards (change daily) and user_facts
(change every ~2 turns). The profile itself changes only when the
learner updates their goal: typically weekly at most.

### 5.2  cache_control strategy

The user_facts design puts `cache_control: { type: "ephemeral" }` on
the system block as a whole (one content block in the API array). The
profile adds no new cache breakpoints in v1 — it goes inside the same
block.

**Cache impact:** the profile changes much less often than vocab cards
or user_facts. Its presence does not worsen cache hit rate. If vocab
cards change daily and user_facts change every 2nd turn, those are
already the cache-miss drivers; the profile does not add new misses.

**Future optimization (noted, not required for v1):** split the system
block into two content blocks with separate `cache_control` markers:

```
Block 1 [cache_control ephemeral]:
  §A base + §B language + §C learner profile
Block 2 [cache_control ephemeral]:
  §D vocab + §E user_facts
```

This would let Block 1 (very stable) stay cached even when Block 2
(semi-stable) changes. Worth doing if cache hit analysis shows the
vocab+facts churn is preventing significant savings.

### 5.3  Implementation note

`buildSystemPromptAsync` in `worker/system-prompt.ts` takes `userId`
and `db`. Two new async steps: (1) load the `learner_profiles` row
for `(userId, language_code)`, (2) load all open `learner_goals`
rows for `(userId, language_code)` ordered by `target_date ASC
NULLS LAST, created_at ASC`. Both are cheap SELECTs; cache both in
DO memory between turns in the same session.

The check-in gate compares `last_goal_check_in` against today in
the learner's timezone. JS: `new Date().toLocaleDateString('sv-SE',
{ timeZone: tz })` returns YYYY-MM-DD in any IANA timezone (the
`sv-SE` locale always uses ISO date format; available in CF Workers
runtime since 2022). Fall back to `new Date().toISOString().
slice(0,10)` (UTC) when `timezone` is null.

---

## §6  Backfill for Existing Users

Existing users who completed calibration before this feature ships
will have no `learner_profiles` row. The strategy:

1. The system-prompt builder checks for the profile row on each turn.
2. If missing or the open goals list is empty, the daily check-in
   directive (§4.3, Case A) fires at the start of the learner's
   next session.
3. Iris asks once, naturally, and calls `add_goal`.
4. On the next turn, the directive is gone and the profile block
   appears.

**No migration needed** for backfill. The trigger is the absence of
the profile row. The D1 migration only adds the `learner_profiles`
table; no existing rows need to be touched.

**Re-ask guard:** the daily check-in fires once per calendar day
(gate: `last_goal_check_in`). If the learner brushes off the
check-in, `last_goal_check_in` is NOT updated — the check-in fires
again the next day. If the tool call fails, `last_goal_check_in` is
also not updated, so the directive re-fires next session. This is
correct behavior: one ask per day until a goal is set or progress
is logged.

---

## §7  UI Surface

A "German Profile" card (or the active language's name) at the **top
of the Memories tab**, above the existing memories list. Only the
active language's card is shown — multi-language display is on hold.
The (user_id, language_code) PK means adding it later needs no
migration.

```
+------------------------------------------+
| German Profile                   [Edit]  |
+------------------------------------------+
| Level: A1 — "early beginner, some        |
|   school background"                     |
| Background: studied in high school,      |
|   hasn't spoken it in years              |
+------------------------------------------+
| Goals                                    |
|  1. Trip to Berlin, March 2027           |
|     Progress: ordering food is solid,    |
|     still working on directions          |
|                        [Close] [Edit]    |
|  2. Conversational fluency for work      |
|     Progress: (not yet tracked)          |
|                        [Close] [Edit]    |
|  [+ Add goal]                            |
+------------------------------------------+
| Closed goals (1)       [Show / Collapse] |
+------------------------------------------+
```

The profile header **Edit** button opens an inline form:

- **Level** — text input, placeholder "e.g. A1, early beginner"
- **Background** — text area, 2-line height

Editing `level_text` via this form triggers a Haiku call to derive
`level_cefr` server-side (§3.1, UI edit path). Form submits via
`PATCH /api/learner-profile`.

Each goal's **Edit** button opens an inline form:

- **Goal** — text area, 2-line height
- **Target date** — date input, optional
- **Progress note** — text area, 2-line height, placeholder "how's
  it going..."

Submits via `PATCH /api/goals/:id`. **Close** marks the goal
`status = 'closed'` via `DELETE /api/goals/:id/open` (or
`PATCH /api/goals/:id/close`). Closed goals appear in a collapsed
section with a **Delete** button (hard delete).

**Memories-enabled gate:** the Learning Profile card is shown
regardless of whether Memories is enabled or disabled. The profile
is not gated by `memories_enabled`.

---

## §8  Acceptance Criteria

1. After calibration on a new account, `learner_profiles` has a row
   for `(user_id, language_code)` with `level_text`, `level_cefr`
   (if derivable), and `background` populated, and `learner_goals`
   has at least one open row for the user.
2. On every turn for a user with open goals, the system prompt
   includes the learner profile block (§4.2 format), placed before
   user_facts.
3. When `memories_enabled = 0`, the learner profile is still injected;
   user_facts is not.
4. When any goal tool is called, the NEXT turn's prompt reflects the
   updated state (synchronous D1 write before API response).
5. For an existing user with no open goals, the §4.3 Case A directive
   fires at the start of their next session's first turn only.
6. For a user with open goals, the §4.3 Case B check-in fires at most
   once per learner-local calendar day, at the start of the first
   conversation that day.
7. The Memories tab shows a profile card for the active language with
   level, background, and a list of open and closed goals.
8. Editing the profile or a goal via the UI card updates the D1 row;
   the next turn picks up the updated values.
9. When a user account is deleted, both `learner_profiles` and
   `learner_goals` rows are cascade-deleted.
10. The learner profile card is shown in the Memories tab regardless
    of `memories_enabled` state.
11. The goal cap (5 open goals) is enforced: `add_goal` returns an
    error when 5 open goals already exist, and Iris relays this to the
    learner.
12. When `level_text` is edited in the UI, `level_cefr` is re-derived
    via Haiku and the updated value is stored.

---

## §9  Decisions Record

All six open questions from the original design were answered by the
originator on 2026-12-11.

---

**Q1 — Multi-language profile display**
*Decided 2026-12-11.*

Originator: "It should only show for the current language that they
have selected, but also we put a pin in multi-language. We only
support German now for words. Or I mean memories tab."

Decision: The Memories tab shows only the active language's profile.
Multi-language profile display is on hold. The (user_id,
language_code) PK in both tables means adding it later needs no
migration. §7 revised accordingly.

---

**Q2 — Goal met / goal retired**
*Decided 2026-12-11.*

Originator: "The user might have multiple ongoing goals, right? So
maybe we could store a text blurb on how they're progressing for
that goal, and Iris can get that as part of their system prompt."

Decision: Goals become a list, not one field. Each goal has: goal
text, optional target date, a short progress note (e.g. "Berlin
trip, March 14: ordering food is solid, still freezes on
directions"), status open/closed, timestamps. Iris can add a goal,
rewrite a goal's progress note, and close a goal that is met or
dropped. All open goals with their notes go into the always-injected
profile block. Closed goals leave the prompt but stay visible (and
deletable) in Memories. Cap: 5 open goals max. Data model (§2),
tools (§3), prompt block (§4.2), and UI (§7) revised accordingly.

---

**Q3 — Level normalization**
*Decided 2026-12-11.*

Originator: "I think a level enum, in addition to the free text,
makes sense, since Iris can derive the level from the free text. So
we could have a sub LLM call to change that. So it can be like stored
as free text and as discrete values."

Decision: Store both `level_text` (free text, what the learner said
or what Iris observed) and `level_cefr` (A1/A2/B1/B2/C1/C2,
nullable when unclear). Iris supplies both fields in the same
`update_learner_profile` tool call — no extra model call needed
there. When the learner edits `level_text` by hand in Memories, the
API endpoint makes a Haiku call to derive `level_cefr` from the new
text (model: `claude-haiku-4`, ~$0.00008/call). `level_cefr` is what
code uses for content selection; `level_text` is what Iris reads.
§2, §3, §4.2, §7, §8 revised accordingly.

---

**Q4 — When Iris asks about goals**
*Decided 2026-12-11.*

Originator: "Iris should be able to ask about goals once per day."

Decision: Replaces the "turn 0 only, once per session" rule. At most
once per learner-local calendar day, at the start of the first
conversation that day, never mid-lesson. If there is no goal, Iris
asks for one. If there are goals, she checks in on one and updates
its progress note. If the learner brushes it off, no second attempt
until the next day. The "last asked" date is stored in
`learner_profiles.last_goal_check_in` (ISO date YYYY-MM-DD per
learner timezone). The learner's local day is determined from
`learner_profiles.timezone` (IANA string sent by the client on
session connect; fallback UTC). §4.3, §5.3, §6, §8 revised.

---

**Q5 — Grammar steering**
*Decided 2026-12-11.*

Originator accepted the recommendation (add grammar topics to the
steerable content in the north-star prompt).

Decision: The §4.2 north-star prompt text now explicitly includes
"grammar lessons" in the list of steerable content alongside
vocabulary chapters, quests, and conversation practice themes.
No change to design.iris-a1-german-grammar~3e1de513 needed.

---

**Q6 — Target date urgency threshold**
*Decided 2026-12-11.*

Originator: "u" (accepted one-cutoff recommendation) → one cutoff,
no tiers. When a goal's target date is under 8 weeks away, Iris
leans practice toward that goal. She never mentions time pressure.
Before the cutoff the date is stored but not brought up.

Decision: Single 8-week cutoff. When a goal's target_date is under
8 weeks from today, goals are sorted to the front of the injected
list and the north-star prompt says to lean practice toward those
goals. The prompt does NOT instruct Iris to mention urgency or the
timeline — the two-tier urgency language from the original draft
is removed. §4.2 revised accordingly.

