<!-- @scry.entry
id: report.iris-parity-v1-reachability-audit~ad855a38
kind: report
status: active
weight: 0.8
tags:
  - "scope:iris"
  - "iris"
  - "topic:v2-parity"
  - "v2-parity"
  - "topic:audit"
  - "audit"
  - "topic:v1-reachability"
  - "v1-reachability"
summary: >
  Parity checklist v1 reachability audit 2026-12-07. For each of the
  69 parity items, identifies whether the feature is reachable by a
  real v1 user and what the entry point is. Finds one unreachable item
  (O4 reset) and three conditional items (S9, V13, V14). Originator
  decides on the conditional findings. Also: iris parity audit,
  v1 feature reachability, parity checklist items, O4 reset unreachable,
  S9 romanization, V13 spacebar, V14 barge-in feature flag.
rationale: >
  Originator directed a reachability audit of all 69 parity items after
  finding that O4 (reset) was added from unreachable v1 code. This report
  provides the full table so the originator can decide whether any other
  items warrant similar treatment.
applies: >
  reviewing parity checklist items, deciding whether a parity item is a
  real user-visible feature, auditing v2 feature additions vs v1 baseline
seeded_questions:
  - "Which parity items are unreachable in v1?"
  - "What is the v1 user entry point for each parity item?"
  - "iris parity v1 reachability audit"
  - "O4 reset unreachable parity item"
  - "parity checklist conditional items"
@scry.entry.end -->

# iris v2 Parity Checklist — v1 Reachability Audit

**Date:** 2026-12-07
**Directive:** Originator, item 11, 2026-12-07: audit all 69 parity
checklist items; for each, confirm whether the v1 feature is reachable
by a real v1 user and name the entry point (or 'unreachable').
Originator decides on findings.

**Method:** Code trace of `IrisAppV1.tsx` (2487 lines) + imported
components. Each item verified against the rendered UI path a real
user could follow without developer tools.

---

## Legend

| Symbol | Meaning |
|--------|---------|
| reach  | Reachable by any v1 user via normal UI interaction |
| cond   | Reachable only under a specific condition (noted) |
| unreach| Cannot be reached via any v1 UI control |

---

## Visual Shell

| #   | Feature                                 | Reach  | v1 User Entry Point |
|-----|-----------------------------------------|--------|---------------------|
| S1  | 56px header with Iris title             | reach  | Always visible |
| S2  | Language pill in header                 | reach  | Visible when lang is set (default on first chat) |
| S3  | Three-dot menu button                   | reach  | Always visible |
| S4  | Menu: signed-in email                   | reach  | Tap ... |
| S5  | Menu: Progress button                   | reach  | Tap ... |
| S6  | Menu: Letters button + unread count     | reach  | Tap ... |
| S7  | Menu: Billing button + balance          | reach  | Tap ... |
| S8  | Menu: Change language button            | reach  | Tap ... |
| S9  | Menu: Text display button               | cond   | Tap ... — but ONLY for romanization-script languages (Japanese, Korean, Arabic, etc.). Never shown to German/English/French learners. |
| S10 | Menu: Sign out                          | reach  | Tap ... |
| S11 | ProgressPage overlay                    | reach  | Tap ... → Progress |
| S12 | LettersPage overlay                     | reach  | Tap ... → Letters |
| S13 | BillingPage overlay                     | reach  | Tap ... → Billing |
| S14 | Language change bottom sheet            | reach  | Tap ... → Change language |
| S15 | WordStudyView (from word popover)       | reach  | Long-tap/hover an assistant word → "Learn more" |
| S16 | Script preference modal (first-time)    | cond   | First connect in a romanization-script language (shows once). Like S9: never seen by Latin-script learners. |

---

## Conversation List

| #   | Feature                                 | Reach  | v1 User Entry Point |
|-----|-----------------------------------------|--------|---------------------|
| C1  | Virtuoso scroll with auto-scroll-to-bottom | reach | Always — the main conversation area |
| C2  | Empty state hint (multilingual text)    | reach  | New account with no conversation history |
| C3  | User turn: role label "You"             | reach  | Send any text message |
| C4  | Assistant turn: speaker name label      | reach  | Receive any reply |
| C5  | Skip empty assistant turns              | reach  | Triggered by any reply with no text/widget (e.g. tool-call-only turns) |
| C6  | Past text turns rendered correctly      | reach  | Scroll up in any conversation with history |
| C7  | Badge chips (success/error/cancel)      | reach  | Complete, fail, or cancel a widget exercise |
| C8  | WordHoverText on assistant text         | reach  | Tap/hover any word in an assistant reply |
| C9  | TranslateSwapBlock for text             | reach  | Tap a phrase in an assistant reply to swap to native script |
| C10 | Audio replay button for assistant turns | reach  | Tap the play button on any assistant turn |
| C11 | Romanization display (second line)      | cond   | Reachable only for romanization-script languages. Never visible to Latin-script learners. |
| C12 | Past widget results (all 5 types)       | reach  | Scroll history after completing any widget |
| C13 | AbandonedExercise display in history    | reach  | Start a widget, don't finish it, then scroll history |
| C14 | Quest notices inline                    | reach  | Complete or fail any quest (Karl der Bäcker etc.) |
| C15 | Streaming/partial turn (liveTurn)       | reach  | Receive any reply — liveTurn is the brief streaming state before it completes |
| C16 | "listening..." caption during live mode | reach  | Activate live mode (tap "go live") |

---

## Voice Input

| #   | Feature                                 | Reach  | v1 User Entry Point |
|-----|-----------------------------------------|--------|---------------------|
| V1  | Hold-to-talk (PTT) button               | reach  | Always visible in footer |
| V2  | PTT mic states (idle/listening/thinking/speaking) | reach | Hold PTT button |
| V3  | PTT connecting/reconnecting state       | reach  | On page load; after disconnect |
| V4  | Activity-preparing state on PTT button  | reach  | Quest starts and worker prepares a widget (brief state before overlay opens) |
| V5  | Cancel button during activity prep      | reach  | Tap cancel during the ActivityPreparing state |
| V6  | Live mode: "go live" button             | reach  | Visible in footer alongside hold-to-talk |
| V7  | Live mode: live mic stays open (VAD)    | reach  | Tap "go live", speak |
| V8  | Live mode: interim captions             | reach  | In live mode; captions appear above the mic button |
| V9  | Live mode: barge-in (stop TTS on talk)  | reach  | Speak while Iris is playing TTS audio in live mode |
| V10 | Live mode: "end call" button            | reach  | Visible in footer when live is active |
| V11 | Live mode drops on reconnect            | reach  | Reconnect while live (page refresh, network blip) |
| V12 | Quiz exits live mode on open            | reach  | Trigger a quiz while in live mode |
| V13 | Spacebar PTT shortcut (desktop)         | cond   | Desktop browsers only. Mobile users (the main use case) never see this code path. |
| V14 | Barge-in (stop playback on talk)        | cond   | Only active when `isBargeinEnabled(user.features)` returns true. Currently a feature flag; not all users have it. |

---

## Widgets (Live / Active)

| #   | Feature                                 | Reach  | v1 User Entry Point |
|-----|-----------------------------------------|--------|---------------------|
| W1  | Flashcard overlay (live)                | reach  | Trigger a flashcard exercise via chat |
| W2  | GenderPick overlay (live)               | reach  | Trigger a gender-pick exercise via chat |
| W3  | FillBlank overlay (live)                | reach  | Trigger a fill-blank exercise via chat |
| W4  | Definition overlay (live)               | reach  | Trigger a definition exercise via chat |
| W5  | FlashcardFreeform overlay (live)        | reach  | Trigger a freeform flashcard exercise via chat |
| W6  | GeneratedQuiz overlay (live)            | reach  | Trigger a generated quiz exercise via chat |
| W7  | Quiz fullscreen + per-question flow     | reach  | W6 quiz exercise opens the fullscreen quiz UI |
| W8  | Quiz results screen (score + per-item)  | reach  | Complete a quiz |
| W9  | Resume in-progress widget on reconnect  | reach  | Reconnect mid-widget (page refresh, network blip) |

---

## Widgets (History / Past)

| #   | Feature                                 | Reach  | v1 User Entry Point |
|-----|-----------------------------------------|--------|---------------------|
| H1  | FlashcardResult in history              | reach  | Scroll history after a completed flashcard |
| H2  | FlashcardActive (in-progress resume)    | reach  | Same as W9 — reconnect during active flashcard |
| H3  | GenderPickResult in history             | reach  | Scroll history after a completed gender-pick |
| H4  | FillBlankResult in history              | reach  | Scroll history after a completed fill-blank |
| H5  | DefinitionResult in history             | reach  | Scroll history after a completed definition |
| H6  | FlashcardFreeformResult in history      | reach  | Scroll history after a completed freeform flashcard |
| H7  | QuizChatEntry (quiz summary in chat)    | reach  | Scroll history after a completed quiz |
| H8  | AbandonedExercise in history            | reach  | Start any widget, abandon it, then scroll history |

---

## Other / Misc

| #   | Feature                                 | Reach  | v1 User Entry Point |
|-----|-----------------------------------------|--------|---------------------|
| O1  | Error display (red banner)              | reach  | Out of credits, server error, or other error_code |
| O2  | Timer countdown (timed quests)          | reach  | Start a timed quest (Karl challenge with timer) |
| O3  | Language change fully wired to backend  | reach  | Tap ... → Change language → confirm |
| O4  | Reset conversation                      | unreach | v1's `reset()` function exists at IrisAppV1.tsx:1438 but is NEVER called from any v1 UI. No button, menu item, or keyboard shortcut triggers it. Added to parity checklist in error (commit 128e47a). Removed from v2 by originator 2026-12-07. |
| O5  | Quiz retake (widget retake message)     | reach  | Complete a quiz → tap Retake button in results screen |
| O6  | XP / level-up screen                   | reach  | Complete any widget that awards XP |

---

## Summary of findings

| Category  | Count | Items |
|-----------|-------|-------|
| reach     | 60    | All except the four below |
| cond      | 4     | S9, S16, V13, V14 (see notes) |
| unreach   | 1     | O4 |

**O4 (confirmed unreachable):** Removed from v2. Originator decision
2026-12-07. Reset gated to E2E test accounts in `IRIS_E2E_USER_IDS`.

**Conditional items for originator review:**

- **S9 (Text display / romanization toggle):** Reachable only for
  non-Latin-script language learners. For the current user base
  (primarily German learners), this menu item never appears. The v2
  implementation is correct — no action needed unless scope changes.

- **S16 (Script preference modal):** Same as S9: fires once on first
  connect in a romanization-script language. No action needed.

- **V13 (Spacebar PTT shortcut):** Desktop-only. Mobile users never
  see this. The implementation is correct for desktop users.

- **V14 (Barge-in feat flag):** Currently behind `isBargeinEnabled()`.
  The behavior is real when the flag is on. No action needed unless
  the originator wants to gate it differently in v2.

**Recommendation:** No additional removals warranted. The four
conditional items are correct implementations of real (if conditional)
v1 behaviors. O4 is the only genuinely unreachable item and has
already been removed.
