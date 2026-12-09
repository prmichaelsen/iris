<!-- @scry.entry
id: design.iris-user-facts-memory~8e5ea07a
kind: design
status: active
weight: 0.9
tags:
  - "topic:iris"
  - "iris"
  - "topic:memory"
  - "memory"
  - "topic:cost"
  - "cost"
  - "topic:history-window"
  - "history-window"
  - "topic:prompt-caching"
  - "prompt-caching"
  - "scope:product"
  - "product"
summary: >
  Design for iris user-facts memory and shorter Claude history
  window. D1 user_facts table (per-user, shared across languages,
  concise English, soft-delete). Haiku extraction off reply path
  every 2nd turn; dedup/merge via Haiku (all active facts passed
  for correct dedup). Turn selection: 5 recency + 5 FTS relevance,
  N=10 cap. 1,000-fact storage cap (not 30 — 30-cap creates a
  feedback loop where facts ranked 11-30 never get injected, never
  get counters bumped, and get evicted first; 1,000 makes eviction
  rare). History window cut to 20 messages; chunked-trim (drop 10
  when 30 accumulate) keeps system prompt stable for prompt
  caching. Projected ~68% reduction in Claude input cost per turn
  (from $0.073 to ~$0.015). Targets T1 (IrisConversationDO) only;
  C is frozen during ramp. §10 documents GDPR/account-deletion
  contract: ON DELETE CASCADE for user_facts, explicit delete for
  messages/widgets, deletion handler requirements, design rule for
  future tables. Also: user facts, user memory, iris memory
  feature, fact extraction, prompt caching iris, history cap,
  HISTORY_CAP, context window, chunked-trim, cache_control, fact
  dedup, fact merge, fact view delete, privacy facts, Haiku
  extraction, cost reduction, GDPR, right to erasure, account
  deletion, delete my data, data deletion contract, ON DELETE
  CASCADE, 1000 fact cap, fact rotation feedback loop.
rationale: >
  Production measurement (647 turns, 2026-12-03..09): average
  14,528 Claude input tokens per turn; Opus input is 88% of
  provider cost ($47/$53.13). Both C and T1 send 100 messages
  every turn with no prompt caching. Without this, the per-turn
  Claude input cost stays at ~$0.073. With a 20-message window
  plus system-prompt caching, it drops to ~$0.015. The memory
  feature enables natural continuity across long gaps without
  growing the history window to compensate.
applies: >
  implementing iris user memory, reducing iris per-turn token cost,
  wiring prompt caching for iris, specifying iris D1 user_facts
  table, designing iris fact extraction pipeline, reviewing iris
  history window, adding user privacy controls to iris
seeded_questions:
  - "How does iris remember things about the user?"
  - "What is the iris user facts table schema?"
  - "How does iris limit history sent to Claude?"
  - "How does prompt caching work for iris?"
  - "What is the iris HISTORY_CAP change?"
  - "user facts extraction Haiku iris"
  - "iris memory privacy view delete"
  - "iris cost reduction history window caching"
depends_on:
  - "design.iris-billing-unit-economics~f2c5ef0c"
  - "design.iris-chat-architecture~96f4fae2"
@scry.entry.end -->

# Iris: User-Facts Memory + History Window

**Status:** active — design only, no code yet.
**Originated:** 2026-12-09 from originator directive.
**Production baseline:** 647 turns measured 2026-12-03..09; average
14,528 Claude input tokens/turn; $53.13 total; $0.082/turn.

---

## 1. Data Model

### 1.0 `memories_enabled` flag

`users.memories_enabled INTEGER NOT NULL DEFAULT 1` (migration 0057).

When `0`, the conversation DO:
- Skips `loadUserFacts` — no facts injected into the system prompt.
- Skips `runFactExtraction` — Haiku never fires.
- Skips `updateFactUsage` — no counter updates.

Turning it off does **not** delete stored facts. The user's fact rows
persist until they explicitly delete them via the UI or the
delete-all action.

### 1.1 `user_facts` table

```sql
CREATE TABLE user_facts (
  id           TEXT PRIMARY KEY,         -- UUID v4
  user_id      TEXT NOT NULL
                 REFERENCES users(id) ON DELETE CASCADE,
  content      TEXT NOT NULL,            -- concise English, ≤120 chars
  created_at   TEXT NOT NULL,            -- ISO 8601 UTC
  updated_at   TEXT NOT NULL,            -- ISO 8601 UTC (last merge)
  last_used_at TEXT,                     -- NULL until first referenced turn
  use_count    INTEGER NOT NULL DEFAULT 0,
  deleted_at   TEXT                      -- NULL = active; soft-delete
);

CREATE INDEX idx_user_facts_active
  ON user_facts(user_id, last_used_at DESC)
  WHERE deleted_at IS NULL;
```

### 1.2 FTS table (relevance retrieval)

```sql
CREATE VIRTUAL TABLE user_facts_fts USING fts5(
  content,
  user_id UNINDEXED,
  fact_id UNINDEXED,
  content='user_facts',
  content_rowid='rowid'
);
```

Triggers keep FTS in sync: `AFTER INSERT`, `AFTER UPDATE`,
`AFTER DELETE` on `user_facts`.

### 1.3 Migration

One migration (number assigned at implementation). Adds `user_facts`,
`user_facts_fts`, and the three sync triggers. No existing schema
touched.

---

## 2. Extraction, Dedup/Merge, and Update Flow

### 2.1 When it runs

Off the reply path, via `ctx.waitUntil`. Triggered every **2nd
completed turn** (turn counter stored in DO memory). Running every
turn is unnecessary; running every 2nd turn halves Haiku cost and
avoids micro-facts from single-exchange turns.

Failure is silent: if Haiku errors or D1 write fails, the fact set
is unchanged and the user's turn is unaffected.

### 2.2 Input to Haiku

- System prompt: extraction instructions (see below).
- Last assistant reply text (~400 tokens typical).
- Existing active facts for this user (fetched from D1, **all
  active rows**, ordered by `last_used_at DESC, created_at DESC`).
  At the 1,000-fact cap, this is ≤1,000 rows × ~25 tokens/fact =
  ~25,000 tokens — well within Haiku 3.5's 200k context window.
  Sending all facts is required for correct deduplication; a 30-row
  limit would miss older facts and allow near-duplicate accumulation.

Approximate input: 600 tokens (small fact set) → ~25,600 tokens
(1,000-fact pool). Output: 200 tokens (JSON).

### 2.3 Extraction prompt to Haiku

```
You extract and maintain a concise fact list about a language
learner. Each fact is one specific, memorable personal detail
(≤120 characters, in English, present tense).

Rules:
- Extract only specific, stable personal facts (names, pets,
  hobbies, jobs, family, interests). Not preferences for the
  current lesson.
- For each candidate: check existing facts. If a matching fact
  exists, update it; if not, add it; if redundant, ignore.
- Return JSON: { "add": ["..."], "update": [{"id":"...",
  "content":"..."}], "ignore": [] }
- Maximum 2 new facts per extraction run.
- Never invent; extract only from the reply text provided.
```

### 2.4 Storage cap and Haiku dedup input

**No storage cap; no eviction.** The `user_facts` table is
unbounded. Originator decision 2026-12-09: only how many facts
are sent to Opus per turn is capped (N=10), not the table itself.
No soft-delete eviction runs when inserting a new fact.

**Haiku dedup input (bounded for cost).** Because the table is
unbounded, sending all active facts to Haiku for deduplication
is O(table-size) in tokens. Instead, `runFactExtraction` sends:
- Top **10** most recent facts (by `last_used_at DESC, created_at
  DESC`).
- Up to **30** FTS matches against the assistant reply text.

This bounds dedup input to ~40 facts × ~25 tokens = ~1,000 tokens
regardless of table size, with negligible dedup quality loss (the
FTS pass catches the semantically similar facts most likely to
duplicate the new candidate).

---

## 3. Selection for Each Turn

### 3.1 How many facts are sent

**N = 10** facts maximum injected into the system prompt per turn.

Reasoning: 10 facts ≈ 200–250 tokens. The marginal benefit of facts
11–30 is low (they're the least recently referenced). The marginal
cost is not just tokens — over-loading facts makes Iris more likely
to reference them unnaturally.

### 3.2 Recency + relevance split

For each turn:

1. **Recency set (5 facts):** top 5 by `last_used_at DESC, use_count
   DESC`. NULL `last_used_at` rows fill by `created_at DESC`.
2. **Relevance set (5 facts):** FTS5 match on `user_facts_fts`
   against the current user message text. If fewer than 5 FTS
   matches exist, fill with recency candidates not already in the
   recency set.
3. Dedup: if a fact appears in both sets, skip it in the relevance
   slot and pull the next FTS match.

### 3.3 Tracking "used"

After the turn, the extraction pass also scans the assistant reply
for fact content (keyword overlap against each selected fact's
content string). Any fact whose content overlaps the reply at ≥50%
word-match gets its `last_used_at` bumped and `use_count`
incremented.

This is an approximate proxy for "referenced." A stricter approach
(asking Haiku which facts were used) adds cost; at N=10 the keyword
pass is cheap enough and accurate for rotation purposes.

---

## 4. History Window + Caching

### 4.1 New history caps

| Cap              | Old value | New value | Where            |
|------------------|-----------|-----------|------------------|
| MODEL_HISTORY_CAP| 100 msgs  | 20 msgs   | sent to Opus     |
| DISPLAY_CAP      | 100 msgs  | unchanged | sent to client   |

Display history is unaffected. Users still see their full
conversation. Only the model context changes.

### 4.2 Chunked-trim scheme

Keeping the history stable (not sliding by one per turn) is what
makes prompt caching work.

**Rule:** when in-flight history reaches **30 messages**, drop the
oldest 10 → back to 20. The system block prefix stays identical for
~10 turns between trims.

This gives ~9 cache-read turns per 1 cache-write turn. Without the
chunked trim, every turn changes the prefix and no cache reads hit.

### 4.3 Prompt layout (what is cached, what is not)

```
[system block — CACHE THIS: cache_control ephemeral]
  §A. Character setup + quest state + vocab block
  §B. What you know about this person:
      Fact 1: ...
      Fact 2: ...
      (up to 10 facts)
  §C. Tool definitions

[history turns — NOT cached: slides each turn]
  [turn -20] ... [turn -1]

[current user message — NOT cached: new each turn]
```

`cache_control: { type: "ephemeral" }` goes on the system block.
The cache key covers everything up to and including that block.
When facts change (after extraction runs), the cache misses for
one write turn, then resumes reads.

Facts changing every 2nd turn means roughly half of cache reads
will hit. That is still a large saving over the current state
(zero cache reads).

### 4.4 T1 implementation notes

In `IrisConversationDO.runTurn()` (or its equivalent in
`worker/index.ts` for C), the changes are:

- Load messages from D1 as now.
- Slice to last 20 (down from 100).
- Load user facts (10 selected per §3).
- Build system block incorporating facts; annotate with
  `cache_control`.
- Apply chunked-trim: if `fullHistory.length > 30`, send
  `fullHistory.slice(-20)`; otherwise send `fullHistory`.
- Apply tool-result trimming at assembly time (see §4.5).

### 4.5 Tool-result view trimming (context-window only)

Large `tool_result` messages (quest data, region lists) stay in D1
`messages` unchanged. Only the **view assembled for Claude** is
trimmed — the originator confirmed this explicitly on 2026-12-09.

When loading history to send to Opus, for each `tool_result` that is:

(a) already acknowledged by the assistant — at least one assistant
    turn follows it in the history, and
(b) content length > 200 characters,

— replace the content field in the assembled context array with a
compact one-line summary. Example: "Quest erste_bestellung completed:
score 3/5, +40 XP" (~15 tokens) instead of the full 3.7 kB payload
(~455 tokens).

The D1 `messages` row is **never modified**. The trim is computed
at context-assembly time inside `loadHistory()` (or the equivalent
helper that builds the messages array). Client display uses the
stored row unmodified — users see the full response.

Craft summaries per tool type:
- `quest_complete`: "Quest {id} completed: score {s}/{t}, +{xp} XP"
- `quests_list`: "Quests available: {n} quests ({titles})"
- `quest_activate`: "Quest {id} activated"
- Other large results: first 60 characters + " [trimmed]"

Estimated saving: ~3–6% per turn (Lever 3 from
`research.iris-token-cost-breakdown~df5a44e4`). Modest on its own
but free complexity once the history-loading pass exists for Lever 1.

---

## 5. User-Facing View and Delete

Mock approved by originator 2026-12-09:
`agent/design/mocks/iris-my-memories/index.html` (commit 43e2884).
Component: `client/IrisMyMemories.tsx`.

### 5.1 Entry point

**"Memories"** item in the header "..." menu in
`client/IrisAppShell.tsx`, after Billing. Visible only to T1
(iris-architecture-v2 treatment = 'T1') users — memory runs only
in T1; C is frozen.

### 5.2 Title and subheader

- Title: **"Iris's memories"**
- Subheader: **"What Iris remembers about you."**

### 5.3 Controls

- **"Turn off memories" / "Turn on memories"** — no confirmation.
  Calls `POST /api/memories/settings { memories_enabled: bool }`.
  When off, shows an inline banner: "Memories are off. Iris won't
  learn anything new or bring these up. Your memories are kept
  until you delete them."
- **"Delete all"** — behind a destructive confirmation modal.
  Modal copy: "Delete all memories? / This permanently deletes all
  N memories. Iris will forget everything she knows about you.
  This can't be undone." Two buttons: "Delete all memories"
  (danger/destructive) and "Cancel".
- Single-fact delete (X button on each row): no confirmation.
  Calls `DELETE /api/memories/:id`.

### 5.4 Search

Client-side filtering + highlight of the matching substring. No
server round-trip.

### 5.5 List

One row per active fact, sorted by `last_used_at DESC`. Each row:
- Fact text (highlighted when search is active)
- Last-used date (relative, human-readable; null → "Not used yet")
- Delete (X) button

### 5.6 Empty state

"Iris hasn't learned anything about you yet." When memories are
on, also: "As you talk, Iris remembers small things you share,
like your pets or where you live. They'll show up here."

### 5.7 Form controls

Search input is 16px minimum (iOS autozoom prevention). Covered
by regression test.

### 5.8 API surface

```
GET    /api/memories               → { facts: [{id, content, last_used_at, created_at}] }
DELETE /api/memories/:id           → { ok: true }  (soft-delete one)
DELETE /api/memories               → { ok: true }  (soft-delete all)
GET    /api/memories/settings      → { memories_enabled: bool }
POST   /api/memories/settings      → { ok: true, memories_enabled: bool }
```

All endpoints are auth-scoped to the signed-in user.

---

## 6. Cost Projection

### 6.1 Assumptions

- Measured baseline: 14,528 avg input tokens/turn, $0.073/turn
  Claude input (88% of $0.082/turn total).
- System block (character + tools): ~2,000 tokens.
- 20 messages × ~125 tokens/message: ~2,500 tokens.
- Facts block (10 facts × ~25 tokens): ~250 tokens → included in
  system block.
- System block total: ~2,250 tokens.
- Haiku extraction every 2nd turn: ~600 input + 200 output.

### 6.2 Per-turn Claude input cost after change

| Component          | Tokens | Cost ($/turn) |
|--------------------|--------|---------------|
| System (cache write, 1 of 10 turns) | 2,250 | $0.014 |
| System (cache read, 9 of 10 turns)  | 2,250 | $0.001 |
| System amortized   | —      | $0.002        |
| History (uncached) | 2,500  | $0.013        |
| User message       | ~50    | $0.000        |
| **Total Opus input** | —    | **$0.015**    |
| Haiku extraction (amortized every 2 turns) | — | $0.001 |
| TTS + STT (unchanged) | — | $0.010      |
| **Total per turn** | —      | **$0.026**    |

### 6.3 Comparison

| Metric                  | Before     | After      | Delta   |
|-------------------------|------------|------------|---------|
| Opus input tokens/turn  | 14,528     | ~4,800     | -67%    |
| Opus input cost/turn    | $0.073     | $0.015     | -79%    |
| Total cost/turn         | $0.082     | $0.026     | -68%    |
| Credits/turn (at 1 credit=$0.01) | 23 credits | ~7 credits | -68% |

**Note:** these figures use current production averages. The
iris-worker research directive is running a parallel measurement
of token breakdown by window size (10/20/40 messages) with and
without caching. When that report lands, these projections should
be refined against measured numbers.

---

## 7. Architecture Target

This design targets **T1 (IrisConversationDO)** only.

T1 is the architecture being ramped; it is where new development
lives. C (IrisAppV1) is frozen — critical bug fixes only during
the ramp period (Phase 3). After ramp completes and v1 is sunset,
C is deleted. Backporting this feature to C is not worth the
effort against that timeline.

C needs nothing from this design. When T1 is at 100%, C is gone.

---

## 8. Risks

**Wrong or stale facts.** A fact recorded today ("dog Arabella")
may be wrong in six months (new dog, dog died). Facts have no
TTL — they persist until the user deletes them or they rotate out
at use_count=0 after the cap fills. Iris should reference facts
conversationally (not robotically) and pick them up only when
relevant. A system-prompt instruction discouraging mechanical
injection helps; examples: "Reference these only when naturally
relevant — do not force them into every reply."

**Privacy.** Facts are sensitive personal data stored in D1.
Mitigations: facts are not included in ElevenLabs TTS calls; not
logged to any analytics table; soft-deleted (not destroyed) so
users see their history; users can delete any fact or all at once.
No cross-user sharing.

**Iris over-referencing.** With 10 facts visible in every system
prompt, Iris may start mentioning them too frequently. The system
prompt instruction above helps; if it proves insufficient, reducing
N to 5 or only injecting facts when FTS relevance score exceeds a
threshold are fallback levers.

**Cost of extraction.** At $0.001/turn amortized, extraction is
small but not free. If a user's conversation is unusually fact-dense
(e.g. they mention many personal details), Haiku output could grow.
Cap the JSON output at 200 tokens via `max_tokens`; truncation is
benign (we lose one extraction run, not data).

**20-message window losing mid-exercise context.** A multi-step
exercise spanning more than 20 turns could lose early context.
Mitigated by the fact that exercises store their own state in
D1 `widget_sessions` and `widget_answers` — not in the message
history. The history window is for conversational context; exercise
state is durable elsewhere.

---

## 9. Open Questions (Originator)

**Q1 — Privacy posture for facts.**
Facts are personal data stored server-side. Options:

a) Store facts in D1 as designed above. Users can view and
   delete via the "My memories" UI. This is the recommended
   approach — it enables the feature and gives users control.

s) Opt-in only: memory feature is off by default; user must
   enable it and consent to storage. More friction; weakens the
   product proposition.

**Q2 — Credits after cost reduction.**
The 68% cost reduction means per-turn cost drops from ~$0.082 to
~$0.026. Options:

d) Pass savings to users: reduce credit cost per turn to ~7
   credits (from 23). Existing credit packs become ~3× more
   valuable. Recommended — better unit economics attracts more
   use.

f) Keep credits at 23/turn, improve margin. Reasonable if the
   priority is sustainability; may upset early users who bought
   credits expecting parity.

---

## 10. GDPR / Account Deletion

Originator note (2026-12-09): all designs must account for a "Delete
my account and all data" feature for GDPR compliance (Article 17 —
right to erasure).

### 10.1 Data inventory for this design

| Table              | Contains PII?        | Deletion mechanism              |
|--------------------|---------------------|---------------------------------|
| `user_facts`       | Yes — personal facts | `ON DELETE CASCADE` from users  |
| `user_facts_fts`   | Yes — mirrors above  | `AFTER DELETE` trigger (§1.2)   |
| `users.memories_enabled` | Preference flag | Deleted with user row (CASCADE) |
| `messages`         | Yes — chat history  | Explicit delete in handler (§10.2) |
| `widget_sessions`  | Indirect (user_id)  | Explicit delete or CASCADE      |
| `widget_answers`   | Indirect (user_id)  | Explicit delete or CASCADE      |

The `user_facts` table's `ON DELETE CASCADE` on `users(id)` is the
correct hook for GDPR deletion — provided the account-deletion handler
**hard-deletes** the user row (not soft-deletes it). The soft-delete
field (`deleted_at`) on individual facts is a user-managed privacy
control, separate from account deletion.

### 10.2 Account deletion handler (future work)

When the "Delete my account and all data" endpoint is implemented,
it must:

1. Hard-delete the `users` row. This cascades to `user_facts` and
   `user_facts_fts` automatically.
2. Explicitly delete all `messages` rows for the user (unless a
   CASCADE is added to that table's schema; either works, but be
   explicit in the migration).
3. Explicitly delete `widget_sessions` and `widget_answers` rows.
4. Cancel and delete the Stripe customer object via the Stripe API
   (Stripe retains billing records per their own policy; note this
   in the privacy policy).
5. Write a deletion-audit log row: `{ user_id, requested_at,
   completed_at }` — no PII fields beyond the user_id, which
   is a pseudonymous identifier post-deletion.
6. Respond 204; redirect client to a "Your account has been deleted"
   confirmation page.

Do not log any other PII to analytics or error-tracking tables during
the deletion flow.

### 10.3 Design rule for all future tables

Every D1 table that stores user data must at schema design time
either:

a) Carry `REFERENCES users(id) ON DELETE CASCADE` — the preferred
   default for user-scoped data, or
b) Be listed explicitly in the account-deletion handler with a
   targeted `DELETE FROM <table> WHERE user_id = ?`.

Option (b) is acceptable for tables where a cascade would cause
problems (e.g., shared or aggregate tables), but it must be recorded.
No table may be silently excluded.

### 10.4 Downstream processors

ElevenLabs, Anthropic, Cloudflare, and Stripe each process user
data under their own retention policies. Iris deletes what it
controls; it cannot force deletion of data already transmitted to
these processors. The iris privacy policy should disclose each
processor and their retention terms. The current draft (§10 note:
"no account deletion route yet") needs to be updated when this
feature ships.
