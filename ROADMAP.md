<!-- @scry.entry
id: design.iris-roadmap~4ad9b84d
kind: design
status: active
weight: 0.7
tags:
  - "topic:roadmap"
  - "roadmap"
  - "scope:iris"
  - "iris"
  - "topic:voice"
  - "voice"
  - "topic:product"
  - "product"
summary: >
  Iris long-horizon roadmap: features scoped but not yet scheduled.
  Tracks originator-approved product directions that are not in
  v1 scope. Voice selection with reward unlocks, region expansion,
  multiplayer, tutor marketplace, and tappable words in quiz
  corrections and results. Also: iris roadmap, askiris features,
  voice unlock, voice rewards, badges, quests, leveling, language
  regions, multiplayer, tutor marketplace, quiz word tap, word
  popover in quiz results, add to study list from quiz, word origin,
  etymology, etymonline, DWDS Pfeifer, Wiktionary etymology.
rationale: >
  Captures originator-approved directions that have been explicitly
  deferred from v1 so future wakes don't re-litigate whether they
  are in scope. Avoids building features the originator hasn't
  approved by separating "agreed in principle, not now" from
  "in sprint."
applies: >
  deciding what is in v1 scope, planning sprints, adding new feature
  ideas, reviewing feature requests from users
seeded_questions:
  - "What features are on the iris roadmap?"
  - "Is voice selection planned for iris?"
  - "iris voice unlock rewards"
  - "iris multiplayer roadmap"
  - "iris tutor marketplace"
  - "Can learners tap words in quiz corrections?"
  - "quiz results tappable words study list"
@scry.entry.end -->

# Iris Roadmap

Deferred features approved in principle by the originator. Nothing
here is scheduled. Add items when the originator signs off on a
direction; remove items (or move to a sprint) when scope shifts.

---

## Speaking and pronunciation quiz questions

Future quiz question types beyond the current typed/tapped answers.

- **Speaking:** learner answers by voice; response graded from the
  transcript. Requires voice input, a transcript, and a text grader.
- **Pronunciation:** learner says a word or phrase; graded on how
  close the pronunciation is (not just the transcript). Requires
  an audio-aware grader or phoneme comparison.

**Originator decision:** 2026-12-03 — "I think it's possible that we
might have speaking questions or pronunciation questions and quizzes
eventually as well. So not something we'll build right now, but bear
that in mind."

**Design constraints to honor when building (do not block now):**
- Question schema needs a `type` field (`fill-blank`, `freeform`,
  `multiple-choice`, `gender-pick`, `speaking`, `pronunciation`).
- Answer payloads are per-type (text for current types, audio for
  speaking/pronunciation).
- Graders are per-type; no assumption that answers are typed or tapped.
- Results rows must be able to show audio clips alongside text.

---

## Tappable words in quiz corrections and results

In a quiz's per-question corrections and on its final results screen,
German words should be tappable like words in chat replies: tap to
see the word popover (meaning, gender, examples) and add it to the
study list. The learner sees a correction and wants to learn more
about the words in it.

**Originator decision:** 2026-12-08 — "in individual question
corrections, we should support the tapping to see the words and
adding to study list, etc. They're tapping to see the words and
learn more. And same thing with the final results. Words should be
tappable. And like maybe just add that to the roadmap."

**Notes for whoever builds it:**
- Reuse the existing word-tap component (`WordHoverText` and its
  popover) rather than a new one.
- The quiz widget (`client/widgets/GeneratedQuiz.tsx`) is shared by
  C and T1, so this changes both arms. Build it after the C-vs-T1
  parity work settles, or with the originator's go.
- New UX: mock first.

---

## Word origin (etymology) in word details

A collapsed "Word origin" row in the word details view that loads the
word's etymology only when tapped (loading, loaded with source link,
not-found states). Mock: `agent/design/mocks/iris-word-etymology/`
(https://claude.ai/artifact/UXYsYMU1wMd6zpmGoKfsUC); the play buttons
in that mock are being built now, the origin row is not.

**Originator decision:** 2026-12-08 — "create a mock for word detail
to see the etymology of a word (etymonline is the authoritative
source), it can be loaded as needed", then "word origin to roadmap".

**Content source.** Checked 2026-12-08 (a reading of the terms,
not legal advice):
- DWDS / Pfeifer (dwds.de): no API for entry text; all use and any
  automated access need written permission from BBAW
  (https://www.dwds.de/d/nutzungsbedingungen). An existence lookup
  (`/api/wb/snippet`) returns only whether an entry exists and its URL.
- etymonline: English etymology, so German words only appear through
  English cognates (fahren via "fare"; no entry for Tüte, Feierabend,
  quatschen). It refused automated access (HTTP 403); no API known;
  text is copyrighted.
- Wiktionary: German etymologies under CC BY-SA (commercial use with
  attribution, share-alike).
**Source decided 2026-12-08:** Wiktionary etymology text shown inline
with CC BY-SA attribution, plus a "Read more" link to the DWDS
(Pfeifer) entry when one exists (use the `/api/wb/snippet` existence
lookup for the URL; do not fetch or show DWDS text), and to the
etymonline entry when English has a related word. Wiktionary's
share-alike terms apply to any edits we make to its text. Build is
still deferred (roadmap), not scheduled.

**Also in the mock, not yet decided:** the popover plus adding the
word to the study list in one tap (today's popover plus only opens
word details).

---

## User-selectable Iris voice

A curated list of voices tested in German and English with samples,
chosen under the `...` menu, saved per user. Some voices unlocked as
rewards for leveling up, completing quests, or earning badges (ties
into the `regions.voice_unlock` column and `user_badges`).

**Originator decision:** 2026-12-03 — "let's add it to a roadmap.
we may even make certain voices rewards for advancing or completing
quests or badges."

**Prerequisites:** voice candidate search + user testing (Karl
samples in
`agent/runtime/tracks/iris-worker/output/tts-samples/`).
Karl's voice requires the Berlin baker dialect; a broader voice
library search is blocked on an ElevenLabs API key with
`voices_read` + `voice_generation` permissions.

---

## NEVER ADD: User-facing conversation reset / "New chat"

**Permanent prohibition — originator decision 2026-12-07.**

Originator verbatim: "what is this new chat button? this was never
asked for."

Iris keeps one ongoing chat per language. There is no user-facing
control to reset, clear, or start a new conversation. This includes:

- A "New chat" menu item
- A "Clear history" button
- Any client-side reset/clear-history action visible to real users

**Why:** A single tap sends a `reset` message that permanently deletes
all conversation messages, widget sessions, and widget answers from
D1 — with no confirmation dialog. This is a destructive, unrecoverable
action. The originator has never asked for it and considers it a bug
when it appears.

**E2E test accounts only:** The `reset` message is accepted on the
server only for user IDs listed in `IRIS_E2E_USER_IDS` (wrangler.toml).
The E2E harness's `resetConversation()` helper continues to work for
those accounts. No other users can trigger a reset.

Do not add, re-add, or propose this feature without explicit originator
direction. The originator's answer, if asked, is no.

---

## Multiplayer / shared sessions

Two learners in the same conversation scene, each practicing
different roles.

**Status:** deferred past v1 (see
`design.iris-productionalization~e2ba3260`).

---

## Tutor marketplace

Human tutors can claim an iris session and take over from the AI;
payment split via Stripe Connect Express.

**Status:** deferred past v1 (see
`design.iris-productionalization~e2ba3260`).

---

## Launch checklist — Stripe key protocol

**DO NOT put the live secret key on the Worker until originator
explicitly says to launch.**

| Key                                       | Location                                         | Used for          |
|-------------------------------------------|--------------------------------------------------|-------------------|
| Full test key (sandbox)                   | `agent/secrets/stripe-iris.secret_key`           | Worker now        |
| Full live key (DO NOT deploy)             | `agent/secrets/stripe-iris.live_secret_key`      | DO NOT USE        |
| Restricted live key (create at launch)    | `agent/secrets/stripe-iris.live_restricted_key`  | Worker at launch  |

**At launch:**

1. Create a Stripe restricted key in the dashboard with:
   - Checkout Sessions: Write
   - Customers: Write
   - Prices / Products: Read
   - PaymentIntents: Read
   - Charges: Read
   - Refunds: Write
2. Save to `agent/secrets/stripe-iris.live_restricted_key`.
3. Set `STRIPE_SECRET_KEY` wrangler secret to the restricted key
   (not the full live key).
4. Verify with one small real purchase + immediate refund.

**Never deploy the full live secret key to the Worker.**
The restricted key limits blast radius if the Worker is ever
compromised.
