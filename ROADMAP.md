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
  multiplayer, and tutor marketplace. Also: iris roadmap, askiris
  features, voice unlock, voice rewards, badges, quests, leveling,
  language regions, multiplayer, tutor marketplace.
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
@scry.entry.end -->

# Iris Roadmap

Deferred features approved in principle by the originator. Nothing
here is scheduled. Add items when the originator signs off on a
direction; remove items (or move to a sprint) when scope shifts.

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
