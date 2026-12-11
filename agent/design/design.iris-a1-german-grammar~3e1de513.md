<!-- @scry.entry
id: design.iris-a1-german-grammar~3e1de513
kind: design
status: active
weight: 0.9
tags:
  - "scope:iris"
  - "iris"
  - "topic:grammar"
  - "grammar"
  - "topic:curriculum"
  - "curriculum"
  - "topic:a1"
  - "a1"
  - "topic:german"
  - "german"
  - "topic:lessons"
  - "lessons"
  - "topic:drills"
  - "drills"
depends_on:
  - "design.iris-vocab-chapter-pipeline~636726b4"
summary: >
  A1 German grammar curriculum, lesson format, and drill types for
  Iris. 10 topics in teaching order mapped to Goethe A1 grammar
  inventory. Lesson format: pre-authored explanation + 2-3 examples +
  widget drill. Four drill types with exact answer-key rules: verb
  conjugation fill-in (reuses conjugate widget), article/case pick
  (reuses article-in-context widget), sentence word-order (reuses
  sentence-order widget), grammatical role identification (new drill
  type). fill_blank stays as vocab cloze — not split. Grammar lessons
  stored in D1 grammar_topics / grammar_lessons tables, reviewed
  offline before is_published flips. Iris launches a lesson via
  start_grammar_lesson tool; Progress → Lessons tab gains a Grammar
  section alongside Vocabulary. Also: iris grammar lessons, A1
  curriculum, german grammar drill, grammar topics, grammar progress,
  Goethe A1 grammar inventory, V2 word order, accusative, dative
  prepositions, Perfekt, modal verbs, separable verbs, negation,
  grammar lesson card, grammar launch, fill blank vocab cloze split.
  OQ-1 through OQ-6 decided 2026-12-11: dative in A1 fixed prepositions
  only, architect drafts explanations, one drill per lesson offer redo,
  negation drill article-in-context nicht/kein/keine/keinen, D4
  grammar-identification deferred A2, fill_blank description to
  iris-worker.
rationale: >
  Iris teaches only vocabulary today. Without grammar lessons, users
  cannot understand why "Ich gehe" becomes "Er geht", why "der Mann"
  becomes "den Mann" in accusative, or why the verb moves to the end
  after "weil". Grammar is not derivable from vocabulary practice
  alone. This design gives iris a complete A1 grammar track: topic
  ordering, authored explanations, and drills where the grammar rule —
  not word-recall — decides the answer.
applies: >
  building iris grammar lessons, adding grammar drills to iris,
  ordering A1 grammar topics, designing grammar lesson format,
  extending Progress page Lessons tab with grammar
seeded_questions:
  - "How does iris teach grammar?"
  - "What A1 German grammar topics does iris cover?"
  - "What is the iris grammar lesson format?"
  - "What drill types exist for grammar?"
  - "Does fill_blank split into vocab cloze and grammar drill?"
  - "How are grammar explanations stored and reviewed?"
  - "iris grammar curriculum design"
  - "A1 german grammar topics order iris"
@scry.entry.end -->

# Iris A1 German Grammar — Curriculum, Lesson Format, and Drills

Iris teaches only vocabulary today. This design adds the grammar
track: a 10-topic A1 curriculum, a lesson format, and drill types
where the grammar rule — not word recall — decides the answer.

This is design only. No code, no migrations in this document.

---

## §1  A1 Topic List in Teaching Order

Each topic requires the ones before it. The sequence is a rough
pedagogical dependency chain: you need verbs before you can teach
how they move around sentences; you need nominative before you can
teach accusative; you need Präsens before you can teach Perfekt.

| # | Slug                   | Title                            | Goethe A1 scope                              |
|---|------------------------|----------------------------------|----------------------------------------------|
| 1 | praesens-regular       | Präsens: Regular Verbs           | Verbkonjugation regelmäßig (gehen, spielen)  |
| 2 | praesens-sein-haben    | Präsens: sein and haben          | Verbkonjugation unregelmäßig; sein + haben   |
| 3 | gender-articles-nom    | Gender and Articles (Nominative) | Nominalgruppe nom; der/die/das, ein/eine/-   |
| 4 | v2-word-order          | V2 Word Order and Questions      | Aussagesatz, W-Fragen, Ja/Nein-Fragen        |
| 5 | accusative             | Accusative Case                  | Nominalgruppe akkusativ; den/einen           |
| 6 | negation               | Negation: nicht and kein         | Verneinung nicht + kein/keine/-              |
| 7 | modal-verbs            | Modal Verbs                      | können, müssen, möchten + Infinitiv; Klammer |
| 8 | separable-verbs        | Separable Verbs                  | anrufen, aufstehen; Präfix-Position          |
| 9 | dative-prepositions    | Dative Prepositions              | mit/bei/nach/aus/von/zu + dative articles    |
| 10| perfekt                | Perfekt (Past Tense)             | haben/sein als Hilfsverb + Partizip II       |

**Topic count:** 10 for A1. This matches the Goethe A1
_Prüfungsziele_ grammar inventory. Topic 9 (dative prepositions) is
at the edge of strict A1: the Goethe A1 word list uses "mit dem Bus"
and "bei der Arbeit" but does not test full dative declension. We
include it because dative with the six fixed prepositions is
unavoidable at A1 and sets up A2.

**Mapping to the control session's starting list:** the 8 items are
here as topics 1, 3, 4, 5, 7, 8, 9, 10. Topics 2 (sein/haben) and
6 (negation) are additions. sein and haben deserve their own topic
because they are irregular and sein is the auxiliary for Perfekt;
negation is Goethe A1 scope and is otherwise absent.

---

## §2  Lesson Format

A grammar lesson has three beats:

**Beat 1 — Explanation.** A pre-authored rule in plain English,
≤ 4 sentences. Iris reads it aloud. The same text appears as the
top section of a lesson card in chat. Example for topic 5
(Accusative):

> In German, the article changes when a noun is the direct object
> of a sentence. For masculine nouns, "der" becomes "den" and "ein"
> becomes "einen". Feminine and neuter nouns do not change in the
> accusative.

**Beat 2 — Examples.** 2–3 paired sentences (German + English),
shown on the lesson card below the explanation. Example:

> Ich sehe **den** Mann. — I see the man.
> Sie kauft **einen** Apfel. — She buys an apple.
> Er hat **die** Katze. — He has the cat.

**Beat 3 — Drill.** Iris transitions to the drill: "Now let's
practice." Iris calls the appropriate tool, which launches a widget
that tests the topic just explained. See §3 for which widget maps
to which topic.

**Card anatomy:**

```
┌────────────────────────────────────────────────────────────┐
│  Grammar: Accusative Case                            A1 · 5 │
├────────────────────────────────────────────────────────────┤
│  In German, the article changes when a noun is the         │
│  direct object of a sentence. For masculine nouns,         │
│  "der" becomes "den" and "ein" becomes "einen".            │
│  Feminine and neuter nouns do not change.                  │
├────────────────────────────────────────────────────────────┤
│  Ich sehe den Mann.      I see the man.                    │
│  Sie kauft einen Apfel.  She buys an apple.                │
│  Er hat die Katze.       He has the cat.                   │
└────────────────────────────────────────────────────────────┘
```

The card is a new content block type (`lesson-card`). It carries:
`topic_slug`, `title_en`, `explanation_en`, `examples[]` (each with
`de` and `en`). It is NOT a widget — it has no interactive state and
no server round-trip.

**Voice script:** Iris reads the explanation verbatim (pre-authored
text), then reads the examples (German only), then says one
transition line before launching the drill. The transition line is
also pre-authored per topic (e.g. "Jetzt üben wir. I'll give you
some fill-in-the-blank sentences."). All three are stored with the
lesson record.

---

## §3  Drill Types and Answer-Key Rules

Each drill type has exactly one correct answer given the grammar
rule. Ambiguity (multiple valid German sentences) is not acceptable
for grammar drills — if the rule is applied correctly, the answer
is deterministic.

### D1 — Verb Conjugation Fill-in

**Used for topics:** 1 (Präsens regular), 2 (sein/haben),
7 (modal verbs), 8 (separable verbs), 10 (Perfekt).

**Format:** A sentence with a blank and the infinitive given in
parentheses. User types the conjugated form.

> Ich ___ (gehen) nach Hause.
> Er ___ (sein) müde.
> Sie ___ (können) gut tanzen.

**Answer-key rule:** The answer is the conjugated form of the given
verb for the given subject and tense. For separable verbs, the
prefix moves to the end of the clause (Präsens: "Ich rufe ... an").
For Perfekt, the full compound form is required (auxiliary + past
participle). Exact-match grading with Claude fallback for edge
cases (Perfekt word order variation, typos).

**Widget:** Reuses the existing `conjugate` widget
(`local.widget-conjugation`). The tool call supplies `verb`,
`subjects`, and `tenses` constrained to the lesson's scope (e.g.
for topic 1, only Präsens; for topic 10, only Perfekt).

---

### D2 — Article / Case Pick

**Used for topics:** 3 (gender/nominative), 5 (accusative),
9 (dative prepositions).

**Format:** A sentence with a blank for the article or case ending.
Multiple choice (4 options) or freeform.

> Ich sehe ___ Mann. (a. den   b. der   c. dem   d. des)
> Das Buch gehört ___ Frau.

**Answer-key rule:** The correct article is determined by the noun's
grammatical gender + the case required in that sentence. The case is
fixed by context (the verb's argument structure or the preposition).
For nominative: "der/die/das/ein/eine". For accusative: masculine
changes only (den/einen). For dative prepositions: article shifts to
dative form (dem/der/einem/einer).

**Widget:** Reuses the existing `article-in-context` widget
(`local.widget-article-in-context`). For grammar lesson use, the
tool call must specify the case being drilled via `cases` param and
set `mode: 'multiple_choice'` for initial A1 exposure.

---

### D3 — Sentence Word-Order

**Used for topics:** 4 (V2 word order), 7 (modal verbs / verb
bracket), 8 (separable verbs / prefix position).

**Format:** Shuffled German word chips; user taps them into the
correct sequence.

> chips: [nach / ich / Hause / gehe] → "Ich gehe nach Hause."
> chips: [kannst / schwimmen / du] → "Kannst du schwimmen?"

**Answer-key rule:** Exactly one correct word order exists for
declarative sentences (V2: finite verb is position 2). For
yes/no questions, verb is position 1. For subordinate clauses
("weil", "dass"), verb moves to final position. For separable
verbs, the prefix is sentence-final in present tense.

**Widget:** Reuses the existing `sentence-order` widget
(`local.widget-sentence-order`). For grammar lesson use, the
`focus` param is set to the specific pattern (e.g.
`"V2 rule"`, `"verb bracket modal"`, `"separable verb prefix"`).
The sentence set is grammar-scoped, not random vocabulary.

---

### D2-N — Negation Pick (Topic 6 variant of D2)

**Used for topics:** 6 (negation: nicht and kein).

**Format:** A sentence with a blank. Multiple choice: the choices
are always nicht / kein / keine / keinen. User picks the correct
negator.

> Ich habe ___ Hund.   (a. nicht   b. kein   c. keine   d. keinen)
> Ich schlafe ___.     (a. nicht   b. kein   c. keine   d. keinen)

**Answer-key rule:**

- Use **nicht** to negate a verb or adjective, or when the noun
  already has a definite article ("Das ist nicht der Hund.").
- Use **kein** for masculine/neuter nouns in nominative with no
  article or an indefinite article: "Das ist kein Hund."
- Use **keine** for feminine nouns (all cases) and all plurals:
  "Das ist keine Schule."
- Use **keinen** for masculine nouns in accusative: "Ich habe
  keinen Hund."

The sentence is authored; the correct negator is stored
server-side. Only sentences where exactly one form is correct are
used.

**Widget:** Reuses `article-in-context`
(`local.widget-article-in-context`) with
`choices: ['nicht', 'kein', 'keine', 'keinen']` instead of the
standard article options. `cases` param is not applicable; the
widget is in `mode: 'multiple_choice'` with the custom choice set.

> Decided 2026-12-11. Originator: "I accept all recommendations."

---

### D4 — Grammatical Role Identification (deferred to A2)

**A1 uses only D1–D3 and D2-N.** D4 (grammatical role
identification — tap the subject, name the case) requires a new
widget spec and extends implementation scope beyond A1 launch. It
is deferred to the A2 grammar track.

The original design for D4 (tap-the-part and name-the-case
variants, grammar-identification widget) is preserved below for
the A2 work:

> Decided 2026-12-11. Originator: "I accept all recommendations."

**Used for topics (A2):** 4 (identify subject/object), 5
(accusative object), 9 (case after preposition).

**Format (preserved for A2 reference):** A complete German sentence
is displayed. User is asked to identify which part plays a specific
grammatical role.

Two variants:

**(a) Tap-the-part:** The sentence is split into word tokens shown
as chips. User taps the word (or article+noun phrase) that answers
the question.

> Sentence: "Der Mann kauft einen Apfel."
> Question: "Tap the direct object (Akkusativobjekt)."
> → user taps "einen Apfel"

**(b) Name-the-case:** User is shown a highlighted phrase and asked
what case it is in. Multiple choice (4 options: Nominativ,
Akkusativ, Dativ, Genitiv).

> Sentence: "Ich gehe **mit dem Bus** nach Hause."
> Question: What case is "mit dem Bus"?
> → a. Nominativ   b. Akkusativ   c. Dativ   d. Genitiv

**New widget required (A2 scope):** A `grammar-identification`
widget spec must be authored before this drill type can be
implemented.

---

## §4  fill_blank Split Decision

The existing `fill_blank` tool is a **vocab cloze**: it queries
`vocab_items` with example sentences, removes the target vocab
word, and asks the user to recall the word. The answer depends on
knowing the specific vocabulary item — it is not grammar-driven.
Example: "Ich gehe in die ___" where the blank is "Schule" (a vocab
word, not a grammar form).

**Decision: no split.** `fill_blank` stays as vocab cloze. Grammar
drills use D1–D4 above. The two serve distinct purposes:

- `fill_blank`: tests whether the user knows a specific word.
  Ambiguity is acceptable (several words may fit grammatically).
- Grammar drills (D1–D4): tests whether the user can apply a
  grammar rule. The answer is determined by the rule, not by
  vocabulary recall.

Splitting `fill_blank` into two modes would add a code-path
branch for marginal gain. The cleaner boundary is separate tools
(the grammar tools already exist for D1–D3; D4 needs a new spec).

The description in `fill_blank`'s tool definition says "grammar
exercise" — that is misleading and should be corrected to "vocab
recall exercise" to avoid Iris using it when the user asks to
practice grammar. That is a one-line tool description update sent
to iris-worker separately; recorded here as decided (OQ-6,
2026-12-11).

---

## §5  Where Explanations Are Stored and How They Are Reviewed

**Storage:** Pre-authored grammar lesson content lives in two D1
tables: `grammar_topics` and `grammar_lessons`. They are populated
once by the architect track (this design) or the iris-worker, then
reviewed by the originator before `is_published` flips to 1.

A topic row is the metadata entry for each of the 10 topics.
A lesson row holds the authored content: explanation text, examples,
voice script, and the transition line before the drill.

This mirrors how vocabulary chapters are staged (migration 0051 sets
`is_published=0`; originator approves). Grammar lessons follow the
same gate: content is authored, committed in a migration, reviewed,
then published with a one-line flag change.

**Review process:**

1. Architect or iris-worker authors the 10 lesson records in a new
   migration (e.g. `0070_grammar_lessons_a1.sql`).
2. Originator reads each explanation + examples and edits in-DB
   via a simple admin route or by editing the migration file before
   it runs.
3. When a topic is approved, its `is_published` flips to 1.
4. Iris can only launch published topics.
5. Corrections are made via a new migration or a direct DB edit
   (not live-generated).

**Why not live generation?** Grammar rules are precise — a small
error in a live-generated explanation ("the dative is used when the
noun is a subject" — wrong) would go unnoticed and teach incorrectly.
Pre-authored + reviewed text is slower to produce but pedagogically
safe. Iris uses Claude live for conversation and feedback, but the
canonical explanation of "what the dative is" must not vary run to
run.

---

## §6  Data Model Sketch

```sql
-- Grammar topic registry (one row per topic in §1)
CREATE TABLE grammar_topics (
  id       TEXT PRIMARY KEY,  -- e.g. 'praesens-regular'
  slug     TEXT NOT NULL UNIQUE,
  title_en TEXT NOT NULL,
  cefr_level TEXT NOT NULL DEFAULT 'A1',
  sort_order INTEGER NOT NULL,     -- 1-10, determines Lessons tab order
  is_published INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Pre-authored lesson content per topic
CREATE TABLE grammar_lessons (
  id              TEXT PRIMARY KEY,
  topic_id        TEXT NOT NULL REFERENCES grammar_topics(id),
  explanation_en  TEXT NOT NULL,   -- ≤4 sentences, plain English
  examples_json   TEXT NOT NULL,   -- JSON: [{de, en}, {de, en}, ...]
  voice_transition TEXT NOT NULL,  -- Iris says this before launching drill
  reviewed_at     INTEGER,         -- NULL until originator approves
  reviewed_by     TEXT DEFAULT 'originator',
  updated_at      INTEGER NOT NULL
);

-- Per-user progress through grammar topics
CREATE TABLE grammar_progress (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL,
  topic_id        TEXT NOT NULL REFERENCES grammar_topics(id),
  status          TEXT NOT NULL DEFAULT 'not_started',
    -- 'not_started' | 'in_progress' | 'completed'
  last_drill_score REAL,     -- 0.0–1.0 from most recent drill
  completed_at    INTEGER,
  UNIQUE(user_id, topic_id)
);
```

**Notes:**
- `grammar_topics` and `grammar_lessons` are static content
  (authored once; changed by migration). ~10 rows each.
- `grammar_progress` is per-user operational state.
- No separate `grammar_drill_sessions` table in this design — drill
  results are tracked via the existing `widget_sessions` table (each
  drill widget is a session). `grammar_progress.last_drill_score`
  is denormalized from the most recent completed widget session for
  that topic.
- The 10 topic slugs are the stable join keys. Slug changes are
  treated as a migration.

---

## §7  How Iris Launches a Lesson

A new tool `start_grammar_lesson` is added to Iris's tool roster
(alongside `conjugate`, `article_drill`, `sentence_order`, etc.).

```typescript
{
  name: 'start_grammar_lesson',
  description: 'Start a grammar lesson on a specific A1 topic. '
    + 'Shows the explanation card, reads the rule aloud, then '
    + 'launches a drill for that topic. Use when the user asks '
    + 'to learn or practice a grammar rule.',
  input_schema: {
    type: 'object',
    properties: {
      topic_slug: {
        type: 'string',
        enum: [
          'praesens-regular', 'praesens-sein-haben',
          'gender-articles-nom', 'v2-word-order',
          'accusative', 'negation', 'modal-verbs',
          'separable-verbs', 'dative-prepositions', 'perfekt'
        ],
        description: 'Which A1 grammar topic to teach.',
      },
    },
    required: ['topic_slug'],
  },
}
```

**Launch sequence:**

1. Iris calls `start_grammar_lesson({ topic_slug: 'accusative' })`.
2. Server fetches the `grammar_lessons` row for that topic.
3. Server sends a `lesson-card` content block to the client
   (new block type; displayed in the chat as a styled card).
4. TTS: Iris reads `explanation_en`, then reads the German parts
   of `examples_json`, then reads `voice_transition`.
5. Server immediately follows with the appropriate drill tool call:

| topic_slug           | drill widget       | tool params                         |
|----------------------|--------------------|-------------------------------------|
| praesens-regular     | conjugate          | tenses=['Präsens'], regular verbs   |
| praesens-sein-haben  | conjugate          | tenses=['Präsens'], verb=sein/haben |
| gender-articles-nom  | article-in-context | cases=['nom'], mode=multiple_choice |
| v2-word-order        | sentence-order     | focus="V2 rule"                     |
| accusative           | article-in-context | cases=['acc'], mode=multiple_choice |
| negation             | article-in-context | choices=['nicht','kein','keine','keinen'], mode=multiple_choice |
| modal-verbs          | conjugate          | tenses=['Präsens'], modal verbs     |
| separable-verbs      | sentence-order     | focus="separable verb prefix"       |
| dative-prepositions  | article-in-context | cases=['dat'], mode=multiple_choice |
| perfekt              | conjugate          | tenses=['Perfekt']                  |

6. Drill completes normally (widget result back to Iris).
7. Iris comments on the score, then marks the topic as completed
   in `grammar_progress` if score ≥ 0.6.
8. Iris may suggest the next topic by sort_order.

---

## §8  Relationship to Vocab Chapters and Progress Page

**Vocab chapters** (the `lessons` table, `is_published=0`) are
vocabulary groupings by theme (e.g. "Reisen", "Familie"). They are
the content of the **Words tab** in Progress → Lessons.

**Grammar topics** (this design) are grammar rule units. They are
a separate section in the **Lessons tab**, below or beside the Words
chapters. Suggested label: "Grammar" (or "Grammatik" for German-
interface users).

The Progress → Lessons tab gains two sections:

```
Lessons
├── Words (vocabulary chapters — existing)
│     Personalien   Zahlen   Familie   Reisen  …
└── Grammar (this design — new)
      1. Present Tense    ✓ done
      2. sein and haben   ○ not started
      3. Gender & Articles → in progress
      …
```

Grammar topics have a simple `not_started / in_progress / completed`
state (no spaced-repetition interval at the topic level). The
widgets inside each lesson update the existing SM-2 progress tables
(`user_vocab_progress`, `user_article_progress`) as usual.

---

## §9  Decisions (all decided 2026-12-11)

All six open questions were answered by the originator on
2026-12-11. Verbatim originator quote: "I accept all
recommendations." OQ-4 had no recommendation; the control session
offered one and the originator accepted it.

**OQ-1 — Decided 2026-12-11.**
Include topic 9 (dative prepositions) in A1 as fixed prepositions
only, no full dative declension table.

> Decision: include in A1 as fixed prepositions (option a).
> Originator: "I accept all recommendations."

**OQ-2 — Decided 2026-12-11.**
Architect drafts all 10 lesson explanations; originator reviews and
corrects them.

> Decision: architect drafts all 10; originator reviews (option a).
> Originator: "I accept all recommendations."

**OQ-3 — Decided 2026-12-11.**
One drill session per lesson (about 5 cards); Iris offers a redo
when the score is low.

> Decision: one drill session; Iris offers redo if score is low
> (option a). Originator: "I accept all recommendations."

**OQ-4 — Decided 2026-12-11.**
Drill negation with the existing article-in-context widget
(`local.widget-article-in-context`). Each card has one gap and the
choices are nicht / kein / keine / keinen. Examples:
"Ich habe ___ Hund." → keinen; "Ich schlafe ___." → nicht. The
point of the drill is choosing nicht versus the kein-forms.
Answer-key rules are in §3 (D2-N section).

> Decision: article-in-context adapted for negation with choices
> nicht/kein/keine/keinen (option c, adapted).
> Control session recommendation accepted by originator.

**OQ-5 — Decided 2026-12-11.**
Defer D4 (grammar-identification) to A2. A1 uses only D1–D3 and
D2-N. D4 is preserved in §3 as reference for future A2 work.

> Decision: defer D4 to A2; A1 uses only D1–D3 (option b).
> Originator: "I accept all recommendations."

**OQ-6 — Decided 2026-12-11.**
The `fill_blank` tool description correction ("grammar exercise" →
"vocab recall exercise") goes to iris-worker separately. Recorded
here; reflected in §4.

> Decision: update fill_blank description in next iris-worker
> deploy (option a). Originator: "I accept all recommendations."
