<!-- @scry.entry
id: design.iris-v2-parity-checklist~3b7affee
kind: design
status: active
weight: 0.9
tags:
  - "scope:iris"
  - "iris"
  - "topic:v2-parity"
  - "v2-parity"
  - "topic:checklist"
  - "checklist"
summary: >
  v2 parity checklist derived from IrisAppV1.tsx and all components it
  uses. Every user-visible feature, screen, control, state and behavior
  v1 has that v2 must match. Each item checked only when v2 matches v1
  in both look and behavior. Status column: [ ] open, [x] done, [~] partial.
  Also: iris v2 parity, v1 feature list, parity items, done-when, widget
  history, live mode, checklist, shell, voice, navigation, XP.
rationale: >
  Originator directive 2026-12-07: v2 must work exactly like v1, just
  with the new backend. Progress must be reported as "N of M parity items
  done". A line is checked only when v2 matches v1 in both look and
  behavior. Never call v2 complete with an unchecked line.
applies: >
  checking v2 readiness, reviewing iris-worker wake reports, deciding
  whether to start Phase 3 ramp, auditing v2 against v1
seeded_questions:
  - "What are the v2 parity items?"
  - "What is still open for iris v2?"
  - "v2 parity checklist"
  - "What features are missing from v2?"
@scry.entry.end -->

# iris v2 Parity Checklist

**Source**: `client/IrisAppV1.tsx` (2487 lines) + all imported components.
**Rule**: a line is checked only when v2 matches v1 in both look and
behavior, with a Playwright test (or screenshot) proving it.
**Progress**: 69 of 69 items done.

---

## Visual Shell

| # | Feature                                        | Status  | Evidence / Notes |
|---|------------------------------------------------|---------|------------------|
| S1 | 56px header with Iris title                   | [x] done | IrisAppShell |
| S2 | Language pill in header (current lang)        | [x] done | IrisAppShell |
| S3 | Three-dot menu button                         | [x] done | IrisAppShell |
| S4 | Menu: signed-in email                         | [x] done | IrisAppShell |
| S5 | Menu: Progress button                         | [x] done | IrisAppShell |
| S6 | Menu: Letters button with unread count badge  | [x] done | IrisAppShell |
| S7 | Menu: Billing button with credit balance      | [x] done | IrisAppShell |
| S8 | Menu: Change language button                  | [x] done | IrisAppShell |
| S9 | Menu: Text display button (romanization langs)| [x] done | IrisAppShell |
| S10 | Menu: Sign out                               | [x] done | IrisAppShell |
| S11 | ProgressPage overlay (Progress button)       | [x] done | IrisAppShell |
| S12 | LettersPage overlay (Letters button)         | [x] done | IrisAppShell |
| S13 | BillingPage overlay (Billing button)         | [x] done | IrisAppShell |
| S14 | Language change bottom sheet                 | [x] done | IrisAppShell |
| S15 | WordStudyView (from word popover "Learn more")| [x] done | IrisAppShell |
| S16 | Script preference modal (first-time prompt)  | [x] done | ScriptPreferenceModal + scriptDisplayOpen state in IrisAppV2 |

---

## Conversation List

| # | Feature                                        | Status  | Evidence / Notes |
|---|------------------------------------------------|---------|------------------|
| C1 | Virtuoso scroll with auto-scroll-to-bottom   | [x] done | react-virtuoso Virtuoso + atBottomRef gating |
| C2 | Empty state hint (multilingual text)         | [x] done | transcript-empty section + multilingual hint via findLanguage |
| C3 | User turn: role label "You"                  | [x] done | turn.role==='user' renders "You" span |
| C4 | Assistant turn: speaker name label            | [x] done | turn.speakerName |
| C5 | Skip empty assistant turns (no text/widget)  | [x] done | Virtuoso data array filters turns with no text/widgets |
| C6 | Past text turns rendered correctly            | [x] done | basic text |
| C7 | Badge chips in history (success/error/cancel)| [x] done | TurnSegments component renders all segment types |
| C8 | WordHoverText on assistant text              | [x] done | TurnSegments wraps user text in WordHoverText when lang set |
| C9 | TranslateSwapBlock for text                  | [x] done | TurnSegments wraps assistant text in TranslateSwapBlock when lang set |
| C10 | Audio replay button for assistant turns      | [x] done | play/pause SVG button in turn-speaker; lazy TTS fetch + blob cache |
| C11 | Romanization display (second line)           | [x] done | Haiku sidecar in DO after each turn; store.setLiveTurnRomanization; useWebSocket 'romanization' handler; IrisAppV2 rendering wired |
| C12 | Past widget results (all 5 types in history) | [x] done | WidgetHistoryItems renders all types; useWebSocket history handler now extracts widgets[] |
| C13 | AbandonedExercise display in history         | [x] done | AbandonedExercise component + WidgetHistoryItems abandoned checks |
| C14 | Quest notices inline                         | [x] done | DO sends quest_completion/quest_failed; useWebSocket handlers + IrisAppV2 inline quest-notice-inline divs |
| C15 | Streaming/partial turn (liveTurn)            | [x] done | store.liveTurn |
| C16 | "listening..." caption during live mode      | [x] done | liveCaption state displayed in turn list |

---

## Voice Input

| # | Feature                                        | Status  | Evidence / Notes |
|---|------------------------------------------------|---------|------------------|
| V1 | Hold-to-talk (PTT) button                    | [x] done | IrisAppV2 |
| V2 | PTT mic states: idle/listening/thinking/speaking| [x] done | micClass() |
| V3 | PTT connecting/reconnecting state             | [x] done | micClass() |
| V4 | Activity-preparing state on PTT button        | [x] done | micClass() |
| V5 | Cancel button during activity preparation     | [x] done | footer renders cancel button when status=ActivityPreparing; sends activity_cancel |
| V6 | Live mode: "go live" button                  | [x] done | .mic-live button in v2 footer |
| V7 | Live mode: live mic stays open (VAD)         | [x] done | LiveRecorder + IrisConversationDO openRealtimeSTT |
| V8 | Live mode: interim captions                  | [x] done | liveCaption state from onLiveCaption callback |
| V9 | Live mode: barge-in (playback stops on talk) | [x] done | onLiveCaption calls stopActivePlayback() on non-empty caption |
| V10 | Live mode: "end call" button (live active)   | [x] done | .mic-live-active button shown when liveActive=true |
| V11 | Live mode drops on reconnect                 | [x] done | onConnect drops liveSTT + broadcasts live_closed |
| V12 | Quiz exits live mode on open                 | [x] done | useEffect calls exitLive() when quizOpenId set + live active |
| V13 | Spacebar PTT shortcut (desktop)              | [x] done | keydown/keyup listener with repeat-key guard |
| V14 | Barge-in (stop playback on talk, barge-in feat)| [x] done | startTalk calls stopActivePlayback() when isBargeinEnabled(user.features) |

---

## Widgets (Live / Active)

| # | Feature                                        | Status  | Evidence / Notes |
|---|------------------------------------------------|---------|------------------|
| W1 | Flashcard overlay (live)                     | [x] done | WidgetOverlay |
| W2 | GenderPick overlay (live)                    | [x] done | WidgetOverlay |
| W3 | FillBlank overlay (live)                     | [x] done | WidgetOverlay |
| W4 | Definition overlay (live)                    | [x] done | WidgetOverlay |
| W5 | FlashcardFreeform overlay (live)             | [x] done | WidgetOverlay |
| W6 | GeneratedQuiz overlay (live)                 | [x] done | WidgetOverlay |
| W7 | Quiz fullscreen + per-question flow          | [x] done | QuizFullScreen overlay with quizOpenId state, grading via onWidgetItemGraded |
| W8 | Quiz results screen (score + per-item detail)| [x] done | QuizResultsScreen + QuizResultsSkeleton with quizPerItemResults, quizClientResults |
| W9 | Resume in-progress widget on reconnect       | [x] done | DO onConnect queries widget_sessions for in_progress row and re-broadcasts widget msg |

---

## Widgets (History / Past)

| # | Feature                                        | Status  | Evidence / Notes |
|---|------------------------------------------------|---------|------------------|
| H1 | FlashcardResult in history                   | [x] done | WidgetHistoryItems + widgetsFromContentBlocks |
| H2 | FlashcardActive (in-progress resume) in history| [x] done | Same as W9: DO re-sends widget on reconnect; existing widget handler opens WidgetOverlay |
| H3 | GenderPickResult in history                  | [x] done | WidgetHistoryItems renders GenderPickResult |
| H4 | FillBlankResult in history                   | [x] done | WidgetHistoryItems renders FillBlankResult |
| H5 | DefinitionResult in history                  | [x] done | WidgetHistoryItems renders DefinitionResult |
| H6 | FlashcardFreeformResult in history           | [x] done | WidgetHistoryItems renders FlashcardFreeformResult |
| H7 | QuizChatEntry (quiz summary in chat)         | [x] done | WidgetHistoryItems renders QuizChatEntry |
| H8 | AbandonedExercise in history                 | [x] done | WidgetHistoryItems renders AbandonedExercise for all 6 widget types when status=abandoned |

---

## Other / Misc

| # | Feature                                        | Status  | Evidence / Notes |
|---|------------------------------------------------|---------|------------------|
| O1 | Error display (red banner)                   | [x] done | error state + .error div; useWebSocket onError handles error_code |
| O2 | Timer countdown (timed quests)               | [x] done | TimerCountdown overlay + timerEnabled/timerDuration/timerActive state; wired to onTimerConfig/Start/Stop |
| O3 | Language change fully wired to DO backend    | [x] done | onLangChange sends language msg to DO + clears history for reload |
| O4 | Reset conversation                           | [x] n/a  | Not a v1 feature: v1 `reset()` was unreachable code (never called from any v1 UI). Removed from v2 by originator 2026-12-07. |
| O5 | Quiz retake (widget retake message)          | [x] done | QuizResultsScreen onRetake sends { type: 'widget_retake', widget_id } |
| O6 | XP / level-up screen                        | [x] done | XpBlock + LevelUpOverlay built into widget result components; r.xp_award wired via WidgetHistoryItems |

---

## How to verify treatment 1 is active

**For originator testing without changing ordinary UI:**

1. Open browser DevTools → Network tab.
2. Load `askiris.site` while signed in.
3. Look for a request to `/api/weblab/evaluate` (or watch the WebSocket
   connection URL — v2 connects to `/api/voice-v2`; v1 connects to
   `/api/voice`).
4. In the Network tab, the WebSocket frame at connect time can be
   filtered: v2 opens `wss://.../api/voice-v2`, v1 opens
   `wss://.../api/voice`. If you see `/api/voice-v2`, treatment 1 is
   active.
5. Admin-only: `GET /api/weblab/treatment?gate=iris-architecture-v2` with
   your session cookie returns `{"treatment":"T1"}` or `{"treatment":"C"}`.

Do not add any visible UI indicator for ordinary users.

---

## Done-when

Every row above is `[x] done`, with screenshot or test evidence for
each. v2 deployed behind closed gate (`ramp_bp=0`). Do not start Phase 3
ramp until all items are checked.
