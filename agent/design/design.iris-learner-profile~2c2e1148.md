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
  as a persistent north star. Per-user, per-language D1 row
  (learner_profiles table). Written by Iris via update_learner_profile
  tool during calibration and on goal updates. Injected into the
  system prompt on every turn — before user_facts — regardless of
  memories_enabled. Backfill: existing users asked once, naturally,
  at their next session. UI surface: Learning Profile card at top of
  Memories tab. Also: iris learner profile, north star, learner goals,
  language goals, level background goals, always-injected slot,
  update_learner_profile tool, calibration goals question, memories
  not gated, product configuration memory, per-language profile,
  target_date, goal steering, topic steering, quest steering.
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
  implementing update_learner_profile tool, modifying iris calibration
  to capture goals, designing learner profile UI on Memories tab,
  placing always-injected system prompt slot relative to cache_control
seeded_questions:
  - "How does iris remember the learner's goals?"
  - "What is the iris learner profile?"
  - "Where are learner level and background stored after calibration?"
  - "How does iris inject learner goals into the system prompt?"
  - "What is the update_learner_profile tool?"
  - "How does iris use goals as a north star?"
  - "iris learner profile system prompt injection"
  - "iris goals always injected"
  - "calibration goals question iris"
  - "learner_profiles table schema"
@scry.entry.end -->

# Iris: Always-Injected Learner Profile

**Status:** active — design only, no code yet.
**Originated:** 2026-12-09, originator directive.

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

One table: `learner_profiles`. One row per user per language.

```sql
CREATE TABLE learner_profiles (
  user_id       TEXT NOT NULL
                  REFERENCES users(id) ON DELETE CASCADE,
  language_code TEXT NOT NULL,
  level         TEXT,          -- e.g. 'A1', 'beginner', 'conversational'
  background    TEXT,          -- 1-2 sentences, free text
  goals         TEXT,          -- what success looks like, free text
  target_date   TEXT,          -- ISO 8601 date (YYYY-MM-DD), optional
  created_at    TEXT NOT NULL
                  DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at    TEXT NOT NULL
                  DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (user_id, language_code)
);
```

**Notes:**

- PRIMARY KEY `(user_id, language_code)`: one profile per language per
  user. UPSERT writes use INSERT ... ON CONFLICT (user_id,
  language_code) DO UPDATE SET <changed fields>, updated_at = ...
- `ON DELETE CASCADE` from `users(id)`: satisfies GDPR erasure.
  When a user account is deleted, their profiles go with it.
- All text fields are unconstrained length but Iris should keep
  each under ~200 characters for sane injection size.
- **Goals history decision (decided):** overwrite only. Old goals
  are not kept as a history column. If needed later, add
  `goals_history TEXT` (JSON array) in a migration. The current
  goal is what steers the north star; archival history of past goals
  adds complexity for little benefit.
- **Relation to `memories_enabled`:** the learner profile is
  *product configuration*, not "memories". `memories_enabled = 0`
  disables user_facts injection and extraction. It does NOT affect
  the learner profile — the profile is always injected. This
  distinction must be enforced in the system-prompt builder.

---

## §3  Tool

A single tool handles both calibration writes and in-session updates.

```typescript
{
  name: "update_learner_profile",
  description: `Update the learner's profile — their level,
background knowledge, learning goals, and optional target date.
Call this:
  - During calibration, after the learner states their level,
    background, and goals.
  - When the learner mentions a new goal or an existing goal changes.
  - When a goal is clearly met (update goals to reflect new direction).
Only pass the fields that changed; omit others.`,
  input_schema: {
    type: "object",
    properties: {
      level: {
        type: "string",
        description: "The learner's self-reported level, e.g. 'A1',\
 'early beginner', 'conversational intermediate'."
      },
      background: {
        type: "string",
        description: "Brief background, e.g. 'studied German in high\
 school, hasn\\'t spoken it in 10 years, reads better than speaks'."
      },
      goals: {
        type: "string",
        description: "The learner's main goal, specific and concise,\
 e.g. 'trip to Berlin in March — wants to order food, ask directions,\
 navigate transport'. Update when goals shift."
      },
      target_date: {
        type: "string",
        description: "Optional ISO 8601 date for a deadline or event,\
 e.g. '2027-03-15'."
      }
    }
  }
}
```

**Handler:** UPSERT into `learner_profiles`. Null/omitted fields leave
existing values unchanged. No return value needed beyond success; Iris
confirms naturally in the next reply ("Got it! I'll keep that in mind.").

**Failure:** silent. If the D1 write fails, Iris should not surface it
to the learner. The profile will be absent until the next write
succeeds.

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

Then call update_learner_profile with level, background, goals, and
target_date (if confirmed).
```

### 4.2  Injected profile block

When a profile is set, inject this block into the system prompt (see
§5 for placement):

```
Learner profile for [language]:
- Level: [level]
- Background: [background]
- Goal: [goals]
[- Target: [target_date] (~N months/weeks away)]

Use this as your north star. When steering the conversation, suggesting
vocabulary chapters, quests, grammar topics, or practice themes, prefer
content that serves this goal. Frame progress in terms of their goal —
"you can now order food in German" lands better than "chapter 3 done".
If a target date is set and time is short (< 8 weeks), mention urgency
naturally when pacing: "Berlin is coming up — let's make sure you can
ask for directions."
```

If `target_date` is absent, omit the Target line entirely.

### 4.3  Missing-profile one-time ask

When no profile row exists (or `goals` is null) and the user is past
calibration, inject this directive once:

```
One-time task: This learner hasn't told you their goal yet. Early in
this session, ask once, conversationally — not as a formal intake.
Something like: "By the way, what's your main goal with learning
[language]?" After they answer, call update_learner_profile with
their goal (and target_date if mentioned). Do not ask again this
session even if the write fails.
```

This directive fires only when `goals IS NULL` in the profile row (or
no row exists). Once `update_learner_profile` is called, the next
turn's system prompt omits it.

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
and `db`. Adding the profile requires one new async step: load the
`learner_profiles` row for `(userId, language_code)`. The row is small
(≤4 TEXT fields) — a cheap SELECT, cacheable in DO memory between
turns in the same session.

---

## §6  Backfill for Existing Users

Existing users who completed calibration before this feature ships
will have no `learner_profiles` row. The strategy:

1. The system-prompt builder checks for the profile row on each turn.
2. If missing (or `goals IS NULL`), the missing-profile directive
   (§4.3) is injected instead.
3. Iris asks once, naturally, and calls `update_learner_profile`.
4. On the next turn, the directive is gone and the profile block
   appears.

**No migration needed** for backfill. The trigger is the absence of
the profile row. The D1 migration only adds the `learner_profiles`
table; no existing rows need to be touched.

**Re-ask guard:** "Do not ask again this session even if the write
fails." This is enforced at the prompt level, not with a D1 column.
Iris is told to ask once per session; the DO's in-memory session
state is not polluted. If the write fails, the next session's prompt
will include the directive again (acceptable: one per-session ask is
correct backfill behavior).

---

## §7  UI Surface

A "Learning Profile" card at the **top of the Memories tab**, above
the existing memories list.

```
+------------------------------------------+
| Learning Profile                 [Edit]  |
+------------------------------------------+
| Level:  A1                               |
| Background: studied German in high       |
|   school, hasn't spoken it in years      |
| Goal: trip to Berlin in March —          |
|   order food, ask directions, navigate   |
|   transport                              |
| Target: March 2027                       |
+------------------------------------------+
```

Edit button opens an **inline form** in the same card:

- **Level** — text input or dropdown (A1/A2/B1/B2/C1/C2/Other)
- **Background** — text area, 2-line height, placeholder "e.g. studied
  in school, have family connections..."
- **Goal** — text area, 2-line height, placeholder "e.g. trip to Berlin
  in March"
- **Target date** — date input, optional

Form submits via API endpoint (e.g. `PATCH /api/learner-profile`),
which performs the same UPSERT as the tool handler. On success, the
card re-renders with the new values.

**Memories-enabled gate:** the Learning Profile card is shown
regardless of whether Memories is enabled or disabled. The profile
is not gated by `memories_enabled`.

**Multi-language:** if the user has practiced multiple languages, show
one card per language (e.g. "German Profile", "Spanish Profile").
Collapsed by default; the active language's card is expanded.

---

## §8  Acceptance Criteria

1. After calibration on a new account with a target language set,
   `learner_profiles` has a row for `(user_id, language_code)` with
   `level`, `background`, and `goals` populated.
2. On every turn for a user with a `learner_profiles` row, the system
   prompt includes the learner profile block (§4.2 format), placed
   before user_facts.
3. When `memories_enabled = 0`, the learner profile is still injected;
   user_facts is not.
4. When `update_learner_profile` is called, the NEXT turn's prompt
   reflects the updated profile (synchronous D1 write before API
   response).
5. For an existing user (no profile row), Iris asks for their goal
   once during their next session and writes the profile.
6. After the one-time ask fires and `update_learner_profile` is called,
   the missing-profile directive does not appear in subsequent turns.
7. The Memories tab shows a "Learning Profile" card with the user's
   current level, goals, and target date.
8. Editing the profile via the UI card updates the D1 row; the next
   turn picks up the updated values.
9. When a user account is deleted, the `learner_profiles` row is
   cascade-deleted (verify with `ON DELETE CASCADE`).
10. The learner profile card is shown in the Memories tab regardless
    of `memories_enabled` state.

---

## §9  Open Questions

**Q1 — Multi-language profile display**
The UI design shows one card per language. Should the Memories tab
show all language profiles, or only the profile for the currently
active language?
*Recommendation:* Show all language profiles, one card per language,
active language's card expanded. A user might have A1 German and B2
Spanish; both are worth seeing.

**Q2 — Goal met / goal retired**
When a learner says "I did the Berlin trip, it went great — now I want
to keep improving for fun", how should Iris handle the old goal?
*Recommendation:* Iris calls `update_learner_profile` with the new
goal text reflecting the new direction ("post-Berlin: conversational
fluency for fun, no specific deadline"). No special "met" status
needed. The overwrite is the right behavior — the new goal is the
north star.

**Q3 — Level normalization**
Should `level` be a free-text field or normalized to CEFR enum
(A1/A2/B1/B2/C1/C2)?
*Recommendation:* Free text in D1 and in the tool (Iris should write
exactly what the learner said). The UI edit form uses a dropdown
(A1/A2/B1/B2/C1/C2/Other) for quick entry, but the underlying
value remains free text. This handles "beginner-ish A2 — strong
reading, weak speaking" without forcing an enum that doesn't fit.

**Q4 — One-time ask session gate**
The directive says "early in this session." Should it fire only on the
very first user message (turn counter = 0) to avoid interrupting a
lesson mid-flow?
*Recommendation:* Yes. Inject the directive only on turn 0 (the first
user message in the conversation). After that, even if `update_learner_
profile` wasn't called, do not re-inject for the rest of the session.
Implementation: the DO loads the profile on session start; if goals is
null, the prompt builder adds the directive for the first turn only
(flag in DO memory, cleared after turn 1 completes).

**Q5 — Grammar steering**
The grammar design (design.iris-a1-german-grammar~3e1de513) is in
flight. Should the learner profile north-star prompt explicitly mention
grammar lessons as a steering target?
*Recommendation:* Yes. Update the north-star prompt text (§4.2) to
include "grammar lessons" in the list of steerable content:
"...vocabulary chapters, quests, grammar topics, and conversation
practice themes...". This requires no change to the grammar design
itself; Iris will naturally suggest relevant grammar topics when the
goal implies needing them (e.g. a trip goal → "let's cover the
restaurant ordering phrases and the dative prepositions you'll need").

**Q6 — Target date urgency threshold**
The north-star block says "< 8 weeks away." Is 8 weeks the right
urgency cutoff?
*Recommendation:* 8 weeks is reasonable. At 8 weeks, there's still
time to shift practice toward goal-critical topics without panic.
Below 4 weeks, the pacing language becomes more urgent. The prompt
can encode this in two tiers: "coming up in 4–8 weeks → mention
focus", "< 4 weeks → mention time-sensitivity naturally".

