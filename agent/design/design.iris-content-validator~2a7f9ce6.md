<!-- @scry.entry
id: design.iris-content-validator~2a7f9ce6
kind: design
status: draft
weight: 0.75
tags:
  - "topic:iris"
  - "iris"
  - "topic:content-quality"
  - "content-quality"
  - "topic:background-worker"
  - "background-worker"
  - "topic:validation"
  - "validation"
  - "scope:iris-worker"
  - "iris-worker"
summary: >
  Design for iris background content validator: a background job that
  runs accuracy checks on LLM-generated learning content (quiz answer
  keys, word definitions, example sentences) across 3 passes, using
  a different model than the one that generated the content. Auto-fixes
  apply only under safeguards; quiz items go to human review. word_forms_wikt
  is intentionally out of scope — kaikki import is the right fix there.
  Cloudflare Queue drives execution to avoid cron wall-time limits.
  Also: iris content accuracy, background validator, accuracy checker,
  LLM self-check, quiz answer key validation, word definition check,
  correlated passes, flip-flop guard, human review queue,
  content_validator_passes, content_verification_state, CF Queue.
rationale: >
  LLM-generated content in iris can be complete in shape but wrong in
  substance. The shape validator (validateWordForms) catches truncation;
  this system catches accuracy errors — wrong conjugations, wrong
  translations, wrong quiz answers. Without it, a systematically wrong
  cache row stays wrong indefinitely.
applies: >
  building content validator, scheduling background checks, reviewing
  auto-applied content fixes, diagnosing stale or wrong learning content,
  adding new LLM-generated content types to the validator scope
seeded_questions:
  - "How does iris check that generated content is accurate?"
  - "What is the iris content validator background job?"
  - "How are auto-applied content fixes safeguarded?"
  - "iris quiz answer key validation"
  - "iris background content accuracy checker design"
  - "flip-flop guard content validator"
  - "content_validator_passes schema"
@scry.entry.end -->

# iris — Background Content Validator

**Status:** draft (2026-12-10)
**Author:** iris-worker n=2
**Trigger:** originator directive 2026-12-10, verbatim in the directive.

---

## Opinion Summary

Build this. The concern is real: content that is complete in shape can
still be wrong in substance. But the sketch needs three corrections
before it is worth building:

1. **Exclude word_forms_wikt from LLM validation.** The right fix for
   forms is the kaikki import pipeline (already researched — kaikki
   covers >95% of the Goethe list at zero API cost, with CC BY-SA 4.0
   attribution). An LLM re-verifying its own conjugation output is a
   weaker guarantee than reading from the German Wiktionary. Scope the
   validator to content with no authoritative external source.

2. **3 passes from the same model is not 3 independent checks.**  When
   the generating and verifying model share the same parameters, their
   errors are correlated. A model that generates "fange" for
   "ich fangen" (wrong) will likely "verify" it as correct too, because
   it has the same underlying knowledge. Use a different model for
   verification than for generation.

3. **Don't auto-apply to quiz answer keys without human review.** A
   wrong quiz answer key is the highest-stakes error: users both learn
   wrong content AND get marked wrong for right answers. Auto-applying
   a checker's "correction" to an answer key, without a human seeing it,
   risks replacing a correct key with a wrong one. Queue those for
   manual review; auto-apply only to definitional content (glosses,
   examples) where a "wrong" correction is recoverable.

---

## Scope

### In scope for LLM validation

| Table            | Fields checked                                   |
|------------------|--------------------------------------------------|
| `word_definitions` | `gloss` (English translation), `example`,     |
|                  | `example_en`                                     |
| `quiz items`     | fill-blank `hint`, `correct_answer`, distractors |
|                  | — go to **human review queue**, not auto-fix     |
| `vocab_items`    | generated `example` and `example_translation`   |

### Out of scope (intentionally)

- **`word_forms_wikt`** — kaikki import is the right fix; LLM
  verification of LLM-generated conjugation tables is weaker than
  reading from the German Wiktionary. Build the kaikki import job first
  (see `research.german-inflection-data-iris~b073623a`).
- **`conjugation_tables`** — same reason as word_forms_wikt.
- **CEFR level assignments** — fuzzy and low stakes; wrong level
  means a word is in a slightly wrong chapter, not that a user learns
  incorrect German.
- **kaikki-sourced rows** — already from an authoritative source; no
  need to check.

---

## Data Model

Two new D1 tables. Migration: `0056_content_validator.sql`.

### `content_validator_passes` (append-only log)

```sql
CREATE TABLE content_validator_passes (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  item_kind        TEXT NOT NULL,  -- 'word_definitions' | 'quiz_items' | 'vocab_items'
  item_key         TEXT NOT NULL,  -- e.g. lemma or quiz item id
  field_name       TEXT NOT NULL,  -- 'gloss' | 'example' | 'correct_answer' | ...
  checked_at       INTEGER NOT NULL,
  model            TEXT NOT NULL,  -- 'claude-haiku-4-5' (or whatever)
  verdict          TEXT NOT NULL,  -- 'accurate' | 'wrong' | 'error'
  confidence       TEXT,           -- 'high' | 'medium' | 'low'
  issues_json      TEXT,           -- JSON array of issue strings, NULL if accurate
  corrected_value  TEXT,           -- corrected field value, NULL if accurate
  fix_applied      INTEGER DEFAULT 0  -- 0 | 1
);

CREATE INDEX cvp_item_idx ON content_validator_passes
  (item_kind, item_key, field_name, checked_at DESC);
```

### `content_verification_state` (materialized state per item+field)

```sql
CREATE TABLE content_verification_state (
  item_kind                 TEXT NOT NULL,
  item_key                  TEXT NOT NULL,
  field_name                TEXT NOT NULL,
  consecutive_accurate      INTEGER DEFAULT 0,
  total_passes              INTEGER DEFAULT 0,
  last_verdict              TEXT,
  last_checked_at           INTEGER,
  verified_at               INTEGER,     -- set when consecutive_accurate >= 3
  flip_flop_count           INTEGER DEFAULT 0,
  human_review_flag         INTEGER DEFAULT 0,  -- 1 = queued for human review
  PRIMARY KEY (item_kind, item_key, field_name)
);

CREATE INDEX cvs_unverified_idx ON content_verification_state
  (verified_at, last_checked_at)
  WHERE verified_at IS NULL AND human_review_flag = 0;
```

---

## Pass Protocol

One pass = one item+field checked by the verifier model.

### Model

Use **`claude-haiku-4-5`** as the verifier (not Opus). Haiku is cheaper
and uses different parameters than Opus, which generates most of the
content being checked. Cross-model disagreement is weak, but cross-model
*agreement* is stronger than same-model agreement.

If the sketch's "claude-opus-5-5" is a future model name, substitute it
when it ships. For now, use `claude-haiku-4-5`.

### Verifier prompt (sketch)

```
You are a German language accuracy checker for a language learning app.
You will be shown a piece of content and must decide if it is accurate.

Content type: {item_kind} / {field_name}
Content:
{field_value_json}

Is this content accurate for a German language learning app?
Return JSON only:
{
  "verdict": "accurate" | "wrong",
  "confidence": "high" | "medium" | "low",
  "issues": ["issue 1", ...],  // empty if accurate
  "corrected_value": null | "corrected string"
}
```

### Verdict semantics

- `accurate` + `high`: increment `consecutive_accurate`; set
  `verified_at` if reaches 3
- `accurate` + `medium|low`: increment but do not set `verified_at`
  until 3 consecutive high-confidence passes
- `wrong` + `high`: apply auto-fix (with safeguards below); reset
  `consecutive_accurate` to 0
- `wrong` + `medium|low`: log and flag for human review; reset count
- `error` (model call failed): log; do not change state; retry next run

---

## Auto-Fix Safeguards

A fix is auto-applied only when ALL conditions hold:

1. `verdict = 'wrong'` and `confidence = 'high'`
2. `item_kind != 'quiz_items'` (quiz items always go to human review)
3. `flip_flop_count < 2` for this item (see below)
4. `corrected_value` passes the same shape validator as the original
   (non-null, non-empty, same type as the field)

If any condition fails: set `human_review_flag = 1`, do not apply.

### Flip-flop detection

Before applying a fix, query the last 5 passes for this item+field. If
the verdict alternates (accurate → wrong → accurate → wrong), increment
`flip_flop_count`. When `flip_flop_count >= 2`: set `human_review_flag =
1`, stop auto-applying for this item, and do not reset it automatically.
A human must clear `human_review_flag` after reviewing.

### Applying a fix

1. Read the current field value.
2. Write the corrected value to the source table.
3. Set `fix_applied = 1` on the pass row.
4. The original value is preserved forever in `content_validator_passes`
   (the row stores it via the pass context) and in git history.
5. Reset `consecutive_accurate = 0` after a fix.

---

## Scheduling

### Problem with a plain cron

Sequential Haiku calls (3-5 seconds each) for 50 items = 150-250 seconds
wall time. Cloudflare scheduled events have a 30-second CPU time limit.
`ctx.waitUntil()` does not extend this meaningfully for I/O-heavy work.

### Solution: Cloudflare Queue

Add a `content-validator` Queue binding to `wrangler.toml`. The seeder
cron enqueues items; the queue consumer processes one item per message.

```toml
[[queues.producers]]
binding = "VALIDATOR_QUEUE"
queue = "iris-content-validator"

[[queues.consumers]]
queue = "iris-content-validator"
max_batch_size = 1
max_retries = 2
```

### Seeder cron

Add `0 3 * * *` (03:00 UTC daily) to the existing cron list. The seeder:

1. Queries `content_verification_state` for the 50 items with lowest
   priority (never-checked first, then oldest `last_checked_at`), where
   `human_review_flag = 0` and `verified_at IS NULL`.
2. For each: enqueues a message `{ item_kind, item_key, field_name }`.

Priority ordering (highest priority first):
1. Never-checked items (`total_passes = 0`)
2. Items seen most frequently by users (join against word study stats)
3. Oldest `last_checked_at`

### Queue consumer

The queue message handler in `worker/index.ts`:

```typescript
async queue(batch: MessageBatch<ValidatorMsg>, env: Env): Promise<void> {
  for (const msg of batch.messages) {
    await runOneValidatorPass(env.DB, env.ANTHROPIC_API_KEY, msg.body)
    msg.ack()
  }
}
```

With `max_batch_size = 1`, each invocation processes one item, with its
own 30-second CPU budget. 50 items = 50 invocations.

---

## Admin View

Read-only endpoint: `GET /api/admin/validator`.

Response shape:
```json
{
  "summary": {
    "total_items": 1240,
    "verified": 310,
    "in_progress": 820,
    "human_review_flagged": 12,
    "auto_fixes_applied": 47
  },
  "recent_fixes": [...],
  "human_review_queue": [...],
  "unverified_top_50": [...]
}
```

Gate behind the existing admin auth check. No write operations via this
endpoint in v1 — human review resolution happens directly in D1 (clear
`human_review_flag`, set `consecutive_accurate = 0`). A simple mutation
endpoint can follow if the queue grows.

---

## Cost Estimate

Using `claude-haiku-4-5` at $0.25/MTok input, $1.25/MTok output:

| Scenario          | Input tokens | Output tokens | Cost/day | Cost/month |
|-------------------|-------------|---------------|----------|------------|
| 50 items/day      | 15,000      | 5,000         | $0.010   | $0.31      |
| 100 items/day     | 30,000      | 10,000        | $0.020   | $0.61      |
| 200 items/day     | 60,000      | 20,000        | $0.040   | $1.21      |

Cloudflare Queue pricing: $0.40 per million operations; negligible.

If using Opus instead (~12× more expensive): ~$3.60-7.20/month at 50-100
items/day. Still reasonable per the originator's "cost is worth it."

---

## Tests

Unit tests (worker/content-validator.test.ts):
- `runOneValidatorPass`: accurate verdict increments state
- `runOneValidatorPass`: wrong+high verdict applies fix for
  non-quiz items
- `runOneValidatorPass`: wrong verdict sets human_review_flag for
  quiz_items
- Flip-flop: alternating verdicts increment flip_flop_count and
  eventually set human_review_flag
- Shape guard: corrected_value that is null or empty type-mismatch
  does not apply the fix

Integration test: seed one item, run 3 accurate passes, confirm
`verified_at` is set.

---

## Open Questions for Originator

1. **Model name**: The directive says "claude-opus-5-5" — this model
   does not currently exist. Did you mean `claude-opus-4-5` (the current
   Opus 4)? Or should we use Haiku (cheaper, same cross-model benefit)?

2. **kaikki import first?** For word_forms_wikt, the kaikki pipeline is a
   better fix than LLM validation and has been researched. Should that
   land before this validator, or in parallel?

3. **Quiz item auto-fix**: This design routes all quiz item corrections to
   a human review queue. If you are comfortable with auto-applying to
   quiz answer keys (with the flip-flop guard), say so and we will remove
   the special case.

4. **Human review resolution**: How should a human clear an item from the
   human_review_flag? Direct D1 mutation is fine for now, but confirm you
   are OK with that for v1 (vs. a UI for it).

5. **Seeding existing items**: The first run will queue 50 of possibly
   thousands of never-checked items. Should we run a one-time bulk
   backfill or let the daily drip handle it?
