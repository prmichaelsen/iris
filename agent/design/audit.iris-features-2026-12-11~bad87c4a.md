<!-- @scry.entry
id: audit.iris-features-2026-12-11~bad87c4a
kind: audit
status: active
weight: 0.9
tags:
  - "topic:iris"
  - "iris"
  - "scope:features"
  - "features"
  - "audit"
summary: >
  Iris feature audit, 2026-12-11. All 26 user-reachable features at
  askiris.site, written from origin/main code and the live app. Each
  entry covers how the learner reaches it, step-by-step user experience,
  gate (weblab key or "everyone"), deep-link target, and code pointers.
  Also lists user expectations that cannot be met and features present
  in code but unreachable or broken. Source of truth for the Help page.
  Also: iris features, askiris, PTT, hold-to-talk, barge-in, live mode,
  replay, word hover, translate swap, flashcard, gender-pick, fill-blank,
  generated quiz, quests, pen pals, letters, progress page, billing, XP,
  level-up, study list, regions, change language, feature audit 2026.
rationale: >
  Control session mock of the Help page had incorrect feature descriptions
  (said users can type to Iris; said Iris writes letters). This audit is
  the authoritative feature record from code for Help page authoring and
  mock correction.
applies: >
  authoring iris Help page entries, correcting feature mocks, verifying
  iris feature set, designing iris onboarding or documentation
seeded_questions:
  - "What features does iris have?"
  - "Can users type to iris?"
  - "Who writes pen pal letters?"
  - "What exercises does iris offer?"
  - "iris voice chat feature list"
  - "What tool does iris call for flashcards?"
  - "What is unreachable in iris?"
  - "iris conjugation drill broken?"
  - "iris feature audit 2026-12-11"
@scry.entry.end -->

# Iris Feature Audit — 2026-12-11

Source: `origin/main` as of 2026-12-11. Written from code and the
live app at `askiris.site`. Every code pointer is a path relative
to the iris project root with a line number on `origin/main`.

**This document is the source of truth for Help page entries.** Where
the control session's mock and this audit conflict, this audit wins.

Two corrections to the mock:
- **Users cannot type to Iris.** Iris is voice-only. There is no
  text input for chat messages.
- **Iris does not write letters.** Characters the user meets on
  quests become pen pals and write letters. Iris herself does not.

---

## Table of Contents

**Voice interface**
1. [Hold-to-Talk (PTT)](#1-hold-to-talk-ptt)
2. [Live Mode (Go Live)](#2-live-mode-go-live)
3. [Barge-in](#3-barge-in)
4. [Replay Last Message](#4-replay-last-message)

**Reading & comprehension**
5. [Word Hover / Tap Popover](#5-word-hover--tap-popover)
6. [Word Study View](#6-word-study-view)
7. [Translate Swap](#7-translate-swap)
8. [Script Preference](#8-script-preference)

**Exercises (voice-triggered, Iris calls a tool)**
9.  [Flashcard — Matching](#9-flashcard--matching)
10. [Flashcard — Gender Pick](#10-flashcard--gender-pick)
11. [Flashcard — Freeform](#11-flashcard--freeform)
12. [Definition Exercise](#12-definition-exercise)
13. [Fill-in-the-Blank](#13-fill-in-the-blank)
14. [Generated Quiz](#14-generated-quiz)

**Quests & exploration**
15. [Quests](#15-quests)
16. [Regions & World Map](#16-regions--world-map)
17. [Timer & Strikes (Karl's Quest)](#17-timer--strikes-karls-quest)

**Vocabulary**
18. [Study List](#18-study-list)

**Gamification**
19. [XP & Level-up](#19-xp--level-up)

**Progress pages (menu)**
20. [Progress — Overview Tab](#20-progress--overview-tab)
21. [Progress — Words Tab](#21-progress--words-tab)
22. [Progress — Lessons Tab](#22-progress--lessons-tab)
23. [Progress — World Tab](#23-progress--world-tab)

**Social**
24. [Pen Pal Letters](#24-pen-pal-letters)

**Account**
25. [Billing & Credits](#25-billing--credits)
26. [Change Language](#26-change-language)

**Limitations**
- [Cannot-do list](#cannot-do-list)
- [In code but unreachable or broken](#in-code-but-unreachable-or-broken)

---

## 1. Hold-to-Talk (PTT)

The primary way to speak to Iris. Press and hold the microphone
button; Iris transcribes speech via ElevenLabs Scribe and responds.

**How to reach:** The "hold to talk" button is at the bottom-center
of the screen. Press and hold to record; release to send.

**How it works:**
1. User presses and holds the button.
2. ElevenLabs STT streams audio until release.
3. Transcript is sent to the conversation turn.
4. Iris replies with text and TTS audio.

**Gate:** Everyone.

**Deep-link target:** No separate page. Button is always visible in
the main chat footer. No client→server "start PTT" message exists;
user must press the button.

**Code:** `client/IrisAppV1.tsx:1318–1349` (`startTalk`, `stopTalk`).

---

## 2. Live Mode (Go Live)

Continuous-listening mode. The server uses voice activity detection
(VAD) to detect when the user has stopped speaking — no button hold
needed. Best for natural back-and-forth conversation.

**How to reach:** Tap the "go live" button in the footer (right of
the PTT button). While live, the button shows "live ●". Tap it again
or tap "cancel" to exit live mode.

**How it works:**
1. User taps "go live."
2. Mic streams audio continuously to the server.
3. Server VAD detects end of utterance and processes speech.
4. Iris responds. The mic stays open for the next turn.
5. User taps "cancel" or the button to exit.

**Gate:** Everyone.

**Deep-link target:** No separate page. Footer button always present.
No client→server "start live mode" message; user taps the button.

**Code:** `client/IrisAppV1.tsx:1351–1404` (`enterLive`, `exitLive`).
WS messages: `live_started`, `live_closed`.

---

## 3. Barge-in

While Iris is speaking (TTS playback), the user can interrupt by
speaking. Iris stops mid-sentence and processes the new input. Only
available to users in the `iris-barge-in` T1 rollout.

**How to reach:** Automatic in Live Mode when barge-in is enabled.
No explicit UI control. Users in the C (control) group do not have
this feature.

**How it works:**
1. Iris is playing a TTS response in Live Mode.
2. User speaks while Iris is still playing.
3. Client detects voice (VAD) and stops playback immediately.
4. User's speech is transcribed and sent as the next turn.

**Gate:** Weblab key `iris-barge-in`, treatment T1 only. Not
available to everyone.

**Deep-link target:** No UI surface. Automatic behavior when enabled.

**Code:** `client/barge-in.ts` (`isBargeinEnabled`),
`worker/weblab.ts` (`FEATURE_KEYS_FOR_CLIENT`).

---

## 4. Replay Last Message

Replay Iris's most recent spoken response. Useful when audio was
unclear or the user missed part of a reply.

**How to reach:** A replay icon appears on the most recent Iris
message bubble. Tap it to replay.

**How it works:**
1. User taps the replay icon on a completed Iris turn.
2. If the original audio blob is still in memory it plays
   immediately. Otherwise the client fetches it from
   `/api/tts?message_id=<id>`.
3. TTS audio plays from the speaker.

**Gate:** Everyone.

**Deep-link target:** No separate page. Icon appears on the message
bubble itself; no client-initiated start needed.

**Code:** `client/IrisAppV1.tsx:1860–1920`.

---

## 5. Word Hover / Tap Popover

Tap (mobile) or hover (desktop) a word in an Iris message to see its
English translation, article and gender for nouns, alternate meanings,
and a grammar note. Useful for looking up unfamiliar vocabulary
mid-conversation without leaving the chat.

**How to reach:** Iris messages in German contain tappable/hoverable
words. No menu needed.

**How it works:**
1. User taps a word (mobile) or hovers 150 ms (desktop).
2. A popover shows: English gloss, article + gender (German nouns),
   alternate meanings, grammar note.
3. Popover dismisses on tap-elsewhere or cursor-away (200 ms grace).
4. "Learn more" in the popover opens the full Word Study View.

**Gate:** Available for all languages. Article/gender fields show for
German nouns; gloss and grammar note show for all languages.

**Deep-link target:** No separate navigation. Words rendered via
the `WordHoverText` component. Single global popover enforced via
`claimPopover`.

**Code:** `client/WordHoverText.tsx`.

---

## 6. Word Study View

A full-screen overlay with deep information about a single word.
Opens from the Word Hover popover. Covers example sentences, related
words, and extended dictionary data.

**How to reach:** Tap "Learn more" inside the Word Hover / Tap
Popover.

**How it works:**
1. User taps "Learn more" in the word popover.
2. Full-screen overlay opens for the selected word.
3. Overlay shows extended dictionary entry, examples, usage notes.
4. User closes with the top-left close button or Escape.

**Gate:** Everyone.

**Deep-link target:** `WordStudyView` component rendered inside
`client/IrisAppShell.tsx`, controlled by `setWordStudyOpen` and
`setWordStudyWord`.

**Code:** `client/IrisAppShell.tsx`, `client/WordHoverText.tsx`.

---

## 7. Translate Swap

Each paragraph of a German Iris message has a small circular icon.
Tapping it replaces that paragraph with an English translation
(D1-cached). In translated view each English word is tappable to
show its German equivalent. Tapping the icon again restores German.

**How to reach:** Only appears on German messages. The toggle icon
is at the right edge of each paragraph.

**How it works:**
1. User taps the toggle icon on a German paragraph.
2. Client requests `/api/translate-swap` for that paragraph.
   Response is cached in D1 for future requests.
3. Paragraph switches to English. Each English word is now tappable,
   showing the original German word inline.
4. Tapping the icon again restores German.

**Gate:** German language only. Other languages get plain
`WordHoverText` on words, not paragraph translation.

**Deep-link target:** `TranslateSwap` component in
`client/TranslateSwap.tsx`, rendered per paragraph inside the
assistant message bubble.

**Code:** `client/TranslateSwap.tsx`, `client/IrisAppV1.tsx:1975`.

---

## 8. Script Preference

For languages that use a non-Latin script (Japanese, Korean, etc.),
Iris asks whether the learner wants to see native script,
romanization, or both. The choice is persisted for the session.

**How to reach:** Iris offers this automatically at the start of a
conversation with a non-Latin-script language. Users can also ask
Iris to change the script style.

**How it works:**
1. Server emits a `script_preference_prompt` WebSocket message.
2. Client shows an in-chat prompt with three choices: native,
   romanized, or both.
3. User picks. The choice is sent back via WebSocket.
4. All subsequent Iris messages use the chosen script style.

**Gate:** Non-Latin-script languages only. Not triggered for German.

**Deep-link target:** No separate page. Handled inline in the chat
UI via the `script_preference_prompt` WS message type.

**Code:** `client/IrisAppV1.tsx` (handles `script_preference_prompt`).

---

## 9. Flashcard — Matching

Iris shows a German word (with article for nouns); the user picks
the correct English translation from four options. Distractors are
drawn from the vocabulary database and validated by Haiku to avoid
synonyms appearing as wrong answers. Verb cards ensure all four
options are in the same grammatical form.

**How to reach:** Ask Iris for vocabulary practice. Example phrases:
"Can we do some flashcards?", "Let's practice vocabulary", "quiz me
on some words."

**How it works:**
1. User asks; Iris calls the `flashcard` tool with
   `mode: "matching"`.
2. Widget appears: German word at the top, four English options.
3. User taps one option. Correct = green; wrong = red with correct
   answer highlighted.
4. Next card loads automatically. Progress shows card N of M.
5. After all cards: score summary with XP earned.

**Gate:** Everyone. Vocabulary pool: Goethe A1/A2/B1 for German.

**Deep-link target:** No client-initiated start message; user voices
a request. Widget type `flashcard-matching`.

**Code:** `worker/tools/flashcard.ts` (executor),
`worker/tools/index.ts` (registry).

---

## 10. Flashcard — Gender Pick

Iris shows a German noun without its article; the user picks der,
die, or das. German-only. Useful for drilling grammatical gender.

**How to reach:** Ask Iris to quiz you on noun genders. Example
phrases: "Quiz me on der/die/das", "Let's practice genders", "I
want to do a gender quiz."

**How it works:**
1. User asks; Iris calls `flashcard` with `mode: "gender-pick"`.
2. Widget shows a bare German noun and three buttons: der, die, das.
3. User taps one. Correct = green; wrong = red with correct answer.
4. Next noun loads. Progress shown.
5. Score summary with XP at the end.

**Gate:** German language only. The server rejects gender-pick for
non-German languages.

**Deep-link target:** No client-initiated start; user voices a
request. Widget type `gender-pick`.

**Code:** `worker/tools/gender-pick.ts` (executor),
`worker/tools/flashcard.ts` (dispatch).

---

## 11. Flashcard — Freeform

Iris shows a German word; the user types its English meaning in a
text input. Answer graded by exact match, a synonym table, or Haiku
LLM fallback. No multiple-choice options — the user must recall the
translation.

**How to reach:** Ask Iris to practice with open-ended answers.
Example: "Let's do freeform flashcards", "I want to type the
translations."

**How it works:**
1. User asks; Iris calls `flashcard_freeform`.
2. Widget shows a German word and a text input.
3. User types an English meaning and submits.
4. Grading: exact match first, then synonym table, then Haiku LLM.
   Correct = green confirmation; wrong = red with expected shown.
5. Next card loads.

**Gate:** Everyone.

**Deep-link target:** No client-initiated start; user voices a
request. Widget type `flashcard-freeform`.

**Code:** `worker/tools/flashcard-freeform.ts`.

---

## 12. Definition Exercise

Iris shows a German word and optionally plays it aloud via TTS; the
user types its English meaning. Similar to Freeform Flashcard but
adds an audio component: hearing the word before answering trains
listening comprehension alongside vocabulary recall. Supports a
count parameter for multi-word sessions.

**How to reach:** Ask Iris to do definition exercises or to include
audio on vocabulary practice. Example: "Let's practice definitions",
"Quiz me on words I should know", "Speak the word and I'll type the
meaning."

**How it works:**
1. User asks; Iris calls `definition` (optionally with
   `speak: true` and a `count`).
2. Widget shows a German word. If `speak` is true, the word is
   played via TTS before the user answers.
3. User types the English meaning and submits.
4. Graded the same as Freeform (exact / synonym / Haiku).
5. Score shown after all items.

**Gate:** Everyone.

**Deep-link target:** No client-initiated start. Widget type
`definition`.

**Code:** `worker/tools/definition.ts`.

---

## 13. Fill-in-the-Blank

A German sentence is shown with one vocabulary word removed; the
user types the missing word. This is a vocabulary cloze — the blank
is always a known vocabulary item, not a conjugated or declined
form. The `focus` parameter targets specific parts of speech
(verbs, articles, prepositions, or mixed).

**How to reach:** Ask for fill-in-the-blank exercises. Example:
"Can we do fill-in-the-blank?", "Give me sentence completion
exercises", "Fill in the blank practice."

**How it works:**
1. User asks; Iris calls `fill_blank` with optional `count`
   (1–10), `cefr_level`, and `focus`.
2. Widget shows a German sentence with a blank `___`.
3. User types the missing word and submits.
4. Iris grades the answer; correct / incorrect is shown with the
   expected word.
5. Next sentence follows a correct answer. Score shown at end.

**Gate:** Everyone.

**Deep-link target:** No client-initiated start. Widget type
`fill-blank`.

**Code:** `worker/tools/fill-blank.ts`.

---

## 14. Generated Quiz

A mixed-format quiz generated by Haiku from the current
conversation. Formats: multiple-choice, fill-blank, gender-pick,
freeform. Items are validated against the dictionary before
presentation. Up to 10 items; default 5. Quiz results are saved and
appear in the Lessons tab for future retake.

**How to reach:** Ask Iris for a quiz on what you've covered.
Example: "Quiz me on what we've learned", "Let's do a quiz", "Give
me a test."

**How it works:**
1. User asks; Iris calls `generate_quiz` (optionally with `count`
   and `topic_hint`).
2. Haiku drafts N items from the conversation's vocabulary and
   topics. Items are validated against the dictionary.
3. Widget shows items one by one in mixed formats.
4. User taps (multiple-choice / gender-pick) or types
   (fill-blank / freeform). Instant feedback per item.
5. Final results screen: score, per-item breakdown, XP earned.
   "Retake" button available.
6. Quiz appears in Progress → Lessons tab for future retake.

**Gate:** Everyone.

**Deep-link target:** No client-initiated start; user voices a
request. Widget type `generated-quiz`. Past quizzes retakable from
Progress → Lessons.

**Code:** `worker/tools/generate-quiz.ts`, `client/ProgressPage.tsx`
(`PastQuizResultsView`, `LessonsTab`).

---

## 15. Quests

Story-based missions with NPC characters. Each quest puts the user
in a scenario with a character who speaks German. Completing a quest
can unlock that character as a pen pal. Characters vary in
personality, pace, and mechanics (Karl adds time pressure and
strikes; Jule is a relaxed lighting technician).

**How to reach:** Ask Iris to show available quests or start one.
Example phrases: "What quests are available?", "Let's go on a
quest", "Show me Karl's quest", "I want to try a new character."
Iris calls the `quests` tool.

**How it works:**
1. User asks for quests; Iris calls `quests` with
   `action: "list"` to show available missions.
2. User picks one; Iris calls `quests` with `action: "activate"`,
   which switches to the character's voice and personality.
3. The user converses with the character (German practice in
   context). The character has their own scenario and goals.
4. When the scenario is done, the user asks to finish; Iris calls
   `quests` with `action: "complete"`, returning to Iris for a
   debrief.
5. Quest completion may unlock a pen pal letter from the character.

**Characters available:**
- **Karl** (char_karl_baker): a baker. His quest uses a timer and
  strikes (see §17).
- **Jule** (char_jule_lighting_tech): a lighting technician. No
  timer.
- **Mila**: in the registry but locked; no quests available.

**Gate:** Everyone (for Karl and Jule). Mila is locked.

**Deep-link target:** No separate page. Iris calls `quests` tool.
No client-initiated quest-start message; user voices a request.

**Code:** `worker/tools/quests.ts`, `worker/characters/index.ts`.

---

## 16. Regions & World Map

The world is divided into geographic regions, each with its own
quests and cultural context. Users can browse regions, travel to
one, and ask for information about it. Some regions are locked
until prerequisites are met.

**How to reach:** Ask Iris about regions or the world. Example:
"What regions are there?", "Take me to Bavaria", "Tell me about
Hamburg." Iris calls the `regions` tool.

**How it works:**
1. Iris calls `regions` with `action: "list"` to show regions.
   Each region shows locked/unlocked status and cost to visit.
2. User picks a region; Iris calls `regions` with
   `action: "travel"`. The active region changes.
3. `regions` with `action: "info"` returns cultural/linguistic
   context for the current region, which Iris narrates.

**Regions:** berlin, bavaria, hamburg, rhine, blackforest, saxony,
austria, switzerland.

**Gate:** Everyone. Some regions require a `voice_unlock` or
sufficient quest progress.

**Deep-link target:** No separate page. Iris calls `regions` tool.
World tab in Progress page shows region progress (German only;
see §23).

**Code:** `worker/tools/regions.ts`.

---

## 17. Timer & Strikes (Karl's Quest)

During Karl's quest, a countdown timer and a strikes counter appear
in the UI. If the user is too slow or makes too many mistakes, they
accumulate strikes. The timer creates time pressure to simulate a
real-world interaction.

**How to reach:** Automatically activated when Karl's quest is
running. Not user-triggered.

**How it works:**
1. When Karl's quest is active, the server emits `timer_start`
   with a duration.
2. A timer and strike counter appear in the footer area.
3. If the user earns a strike (wrong answer or timeout), the
   server emits `strike`. Three strikes end the quest.
4. Server emits `timer_stop` when the timer phase ends.

**Gate:** Karl's quest only. Other characters do not use timers.

**Deep-link target:** No separate page. Timer/strikes rendered in
the chat footer via `client/IrisAppV1.tsx:2235–2248`.

**Code:** `client/IrisAppV1.tsx:2235–2248` (timer/strike display).

---

## 18. Study List

A personal vocabulary list maintained by Iris. Words the user
struggled with or explicitly requested are added with a priority
score. The list is injected into Iris's context automatically so
she can reinforce those words in conversation.

**How to reach:** Ask Iris to add a word or to show your study
list. Example: "Add Schwierigkeiten to my study list", "What's on
my study list?", "Remove that word." Iris calls the `study_list`
tool.

**How it works:**
1. User asks; Iris calls `study_list` with an action:
   - `add` — add a word (with priority).
   - `remove` — remove a word.
   - `list` — show the current list.
   - `mark_used` / `mark_clarified` — decay a word's priority.
2. The list is stored in D1. At the start of each conversation
   turn, Iris's system prompt is injected with high-priority words
   from the list via `composeStudyListInjection`.
3. Iris naturally weaves due words into conversation or exercises.

**Gate:** Everyone.

**Deep-link target:** No separate page. Fully Iris-managed via the
`study_list` tool. Words also appear in the Words tab (Study List
sub-tab) in the Progress page.

**Code:** `worker/tools/study-list.ts`.

---

## 19. XP & Level-up

The app awards XP for completing exercises. When a user accumulates
enough XP to reach a new level, a full-screen animated level-up
overlay appears briefly (2 seconds), then dismisses on tap. XP is
shown in an `XpBlock` summary after each exercise.

**How to reach:** Automatic. Earned after completing any graded
exercise (flashcard, quiz, fill-blank, etc.). The level-up overlay
appears without user action.

**How it works:**
1. Iris awards XP when an exercise ends (amount depends on the
   exercise and score).
2. An `XpBlock` appears at the bottom of the conversation showing
   XP earned and progress toward the next level.
3. If the user crosses a level threshold, a `LevelUpOverlay`
   appears full-screen with an animation (original pop + warm glow,
   2 s duration, locked design). User can tap to dismiss early.
4. If multiple levels are crossed in one session, overlays are
   queued and shown in sequence.

**Gate:** Everyone. Level-up animation design is locked (2026-12-07);
XP amounts per exercise are not documented in code comments.

**Code:** `client/XpBlock.tsx` (`XpBlock`, `LevelUpOverlay`,
`useLevelUpSequence`).

---

## 20. Progress — Overview Tab

The first tab of the Progress page. Shows the user's current level,
XP progress bar, words due for review, active lesson, active quest,
and any earned badges.

**How to reach:** Menu (top-right "..." icon) → Progress. Opens the
Overview tab by default.

**How it works:**
1. User opens the menu and taps "Progress."
2. The Progress overlay opens to the Overview tab.
3. Data shown: level number and XP bar toward next level, count of
   words due for review, current CEFR lesson, active quest name,
   badges earned.
4. User can tap other tabs at the top to switch views.

**Gate:** Everyone.

**Deep-link target:** `setProgressOpen(true)` in
`client/IrisAppShell.tsx`. Renders `ProgressPage` component.

**Code:** `client/IrisAppShell.tsx`, `client/ProgressPage.tsx`.

---

## 21. Progress — Words Tab

Shows the user's vocabulary sorted into sub-tabs: Weakest,
Strongest, Due (spaced-repetition due date), and Study List. Each
word shows its lemma, English gloss, and an accuracy bar. Read-only;
no actions from this tab.

**How to reach:** Menu → Progress → Words tab.

**How it works:**
1. User opens Progress and taps the "Words" tab.
2. Sub-tabs appear: Weakest / Strongest / Due / Study List.
3. Each word row shows lemma, gloss, and accuracy bar.
4. Tapping a word opens its Word Study View overlay.

**Gate:** Everyone.

**Code:** `client/ProgressPage.tsx` (`WordsTab`).

---

## 22. Progress — Lessons Tab

Shows CEFR progress rows (A1 through B1) and a list of past
generated quizzes. Quizzes are retakable: tapping a quiz opens it
and allows a fresh attempt. German-only.

**How to reach:** Menu → Progress → Lessons tab (German only; tab
not visible for other languages).

**How it works:**
1. User opens Progress and taps the "Lessons" tab.
2. CEFR progress rows show how far the user has advanced at each
   level.
3. Past quiz results appear below. Each shows title, score, and
   date.
4. Tapping a quiz opens the results view. A "Retake" button strips
   the previous answers and re-runs the same quiz items fresh.

**Gate:** German language only.

**Code:** `client/ProgressPage.tsx` (`LessonsTab`,
`PastQuizResultsView`).

---

## 23. Progress — World Tab

Shows the user's exploration progress: regions visited, quests
completed, collectibles found, and fotos (cultural photo items)
collected. German-only.

**How to reach:** Menu → Progress → World tab (German only).

**How it works:**
1. User opens Progress and taps the "World" tab.
2. Each region is listed with quest completion status, collectibles
   count, and fotos count.

**Gate:** German language only.

**Code:** `client/ProgressPage.tsx` (`WorldTab`).

---

## 24. Pen Pal Letters

After the user completes a quest with a character, that character
becomes a pen pal and writes letters to the user. The user reads the
letter, can toggle an English translation of the letter, and can
write a free-text reply that is sent back to the character.

**Iris does not write letters.** Only the pen pal characters (NPCs
met through quests) write letters. Iris never appears as a sender
in the Letters page.

**How to reach:** Menu → Letters. The Letters page shows all
received letters. New letters arrive after completing quests.

**How it works:**
1. User opens the menu and taps "Letters."
2. The Letters page lists letters from pen pal characters.
3. User taps a letter to read it in full.
4. A toggle shows an English translation of the letter.
5. A reply text input at the bottom lets the user write a response.
   Submitting sends the reply to the character.

**Gate:** Letters require completing at least one quest that unlocks
a pen pal. No quests completed = empty Letters page.

**Deep-link target:** `setLettersOpen(true)` in
`client/IrisAppShell.tsx`. Renders `LettersPage`.

**Code:** `client/LettersPage.tsx`, `worker/tools/pen-pals.ts`
(`send_pen_pal_letter`, `check_pen_pal_attention`).

---

## 25. Billing & Credits

Shows the user's current credit balance, approximate session minutes
remaining, and an activity log. Users can purchase credit packs with
Stripe. Credits are consumed at ~7.8 credits/min of active session.

**How to reach:** Menu → Billing.

**Credit packs available:**
- **pack_1000** — $10, approximately 50 minutes
- **pack_2500** — $25, approximately 2 hours
- **pack_5000** — $50, approximately 4 hours

**How it works:**
1. User opens the menu and taps "Billing."
2. The Billing page shows current balance and minutes remaining.
3. Three pack options appear as purchase buttons.
4. Tapping a pack initiates a Stripe checkout.
5. The activity log at the bottom shows usage history, filterable
   by all / use / top-up.

**Gate:** Everyone. Billing is blocked when credits reach zero;
a `billing_blocked` WebSocket message triggers a prompt.

**Deep-link target:** `setBillingOpen(true)` in
`client/IrisAppShell.tsx`. Renders `BillingPage`.

**Code:** `client/BillingPage.tsx`.

---

## 26. Change Language

Switch the target language for the conversation. Opens a language
picker sheet. The session resets to the new language on selection.

**How to reach:** Menu → Change language.

**How it works:**
1. User opens the menu and taps "Change language."
2. A bottom sheet (phone) or sheet (desktop) appears with available
   languages.
3. User taps a language. The sheet closes and the session switches
   to the new target language.

**Gate:** Everyone. Available languages depend on the app's language
configuration.

**Deep-link target:** `setLangSheetOpen(true)` in
`client/IrisAppShell.tsx`.

**Code:** `client/IrisAppShell.tsx`.

---

## Cannot-Do List

Things a user might expect but that do not exist:

- **Typing to Iris.** Iris is voice-only. There is no text input
  for chat messages. Users speak via PTT or Live Mode.
- **Iris writing letters.** Iris herself never writes letters. Only
  pen pal characters (NPCs met through quests) write letters.
- **Dedicated pronunciation check.** There is no pronunciation-check
  tool. Iris implicitly handles garbled transcripts by inferring
  the user's intent from context. Users wanting pronunciation
  feedback can ask Iris to evaluate a word mid-conversation; she
  may respond based on the transcript quality, but there is no
  structured pronunciation grading flow.
- **Saving a conversation or exporting chat history.** Not
  implemented.
- **Offline mode.** Requires a live WebSocket connection.

---

## In Code but Unreachable or Broken

Features present in the codebase but not reachable by any user:

| Feature | Evidence | Status |
|---------|----------|--------|
| Conjugation drill | `ConjugationWidget` type in `shared/types/widgets.ts`, explicitly marked "(future)" | Not in tool registry; no executor; unreachable |
| Sentence Order | `SentenceOrderWidget` in `shared/types/widgets.ts`, "(future)" | Not in tool registry; unreachable |
| Memories tab | Design doc `design.iris-user-facts-memory~8e5ea07a` exists | Not in menu; no route; not shipped |
| Settings | No settings page exists in the iris chat app | Absent |
| Send Feedback | Not found in iris client code | Absent |
| Report a Problem | Not found in iris client code | Absent (crash error boundary exists but is passive; no report UI) |
| Character scenes | `iris-character-scenes` referenced only in a sanitization comment in `worker/index.ts`; no weblab gate | Not gated; not shipped |
| Race card | Not found anywhere in the codebase | Absent |
| `introduce_words` tool | Not in tool registry | Absent |
| Mila character | Present in `worker/characters/index.ts` registry | Locked; no quests available |
| IrisAppV2 architecture | `iris-architecture-v2` weblab key exists; `IrisAppShell.tsx` is the V2 UI shell | Behind weblab T1; functionally similar to V1 from the user's perspective but different component tree |
