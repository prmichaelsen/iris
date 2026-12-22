<!-- @scry.entry
id: task.iris-uat-launch-checklist~18409c05
kind: task
status: active
weight: 0.9
tags:
  - "topic:uat"
  - "uat"
  - "topic:qa"
  - "qa"
  - "scope:iris"
  - "iris"
  - "topic:launch-checklist"
  - "launch-checklist"
summary: >
  Iris user acceptance test checklist for the first real user launch on
  askiris.site (2026-12-12 audit). Every feature a new user can reach in
  production today, grouped by area, with steps, expected results, and
  blocker/should priority. Race mode live (100% ramp). Arch v2 is the
  default for all users. Multi-language disabled. Pronunciation check,
  character scenes, grammar lessons, barge-in, settings gated to
  originator only. 15 areas, 71 checklist items. Also: iris UAT, iris QA,
  askiris launch, user acceptance testing, feature audit, checklist.
rationale: >
  Pre-launch audit snapshot — the originator needs one complete list of
  every testable feature before the first paying user arrives.
applies: >
  user acceptance testing iris, pre-launch QA review, orienting to
  launched iris features, checking which iris features are gated
seeded_questions:
  - "What features are live on askiris.site today?"
  - "What should I test before the first real user?"
  - "iris UAT checklist"
  - "askiris launch readiness"
@scry.entry.end -->

# Iris UAT Launch Checklist

**Audited:** 2026-12-12 · **Environment:** askiris.site (production)
**Scope:** every feature an ordinary new user can reach on production
today, ordered as the first user would meet them.

**Priority key:**
- **blocker** — must work before the first real user
- **should** — important but not a hard gate

**Totals by area** (at end of document).

---

## Area 1 · Homepage (unauthenticated) — 4 items

### 1.1 Homepage loads
- **Where:** `https://askiris.site/`
- **Precondition:** not signed in (or private/incognito window)
- **Steps:** visit the URL
- **Expected:** hero headline, tagline, chat preview with play button,
  feature sections (German or English, Pronunciation help, Your
  progress, Lessons, Quests, Pen pals), pricing section, footer
  with Terms and Privacy links; header shows Iris logo + "Sign in"
- **Priority:** blocker

### 1.2 Demo audio plays
- **Where:** Homepage → chat preview → play button
- **Precondition:** homepage loaded
- **Steps:** tap the play button on the chat preview
- **Expected:** audio plays (iris-demo.mp3); play button switches to
  pause state; tapping again pauses
- **Priority:** should

### 1.3 Demo word tap
- **Where:** Homepage → chat preview → tap a highlighted word
- **Precondition:** homepage loaded
- **Steps:** tap a word in the Iris message (e.g. "gegangen")
- **Expected:** popover appears below the word showing lemma, CEFR
  badge, word kind, gloss, and example sentence; tapping another
  word replaces it; tapping non-word area closes it; non-defined
  words show sign-up CTA
- **Priority:** should

### 1.4 "Start talking" / "Create your account" links reach sign-up
- **Where:** Homepage hero CTA button, pricing section CTA
- **Steps:** tap "Start talking"
- **Expected:** browser navigates to `/sign-up`
- **Priority:** blocker

---

## Area 2 · Sign-up — 5 items

### 2.1 Sign-up form renders
- **Where:** `/sign-up`
- **Steps:** visit `/sign-up` or click "Start talking" from homepage
- **Expected:** language selection (German chip selected by default),
  email field, password field, Terms / Privacy checkboxes, "Create
  account" button; "Sign in" link at bottom
- **Priority:** blocker

### 2.2 Successful sign-up
- **Precondition:** unique email not already in the system
- **Steps:** select German (default), enter valid email + password ≥ 1
  character, submit
- **Expected:** account is created; user is redirected to `/` and the
  main chat app loads; a confirmation email arrives at the address
  supplied
- **Priority:** blocker

### 2.3 Duplicate email is rejected
- **Precondition:** an account already exists for the email
- **Steps:** attempt sign-up with the same email
- **Expected:** error message "An account with this email already
  exists" (or similar); form stays open
- **Priority:** blocker

### 2.4 Email confirmation link works
- **Precondition:** signed-up, confirmation email received
- **Steps:** click the link in the confirmation email
- **Expected:** browser is redirected to `/?confirmed=1`; the app loads
  normally (note: no visible toast currently — see Found §A)
- **Priority:** should

### 2.5 Terms / Privacy pages load
- **Where:** `/terms`, `/privacy`
- **Steps:** click links in sign-up footer or main app menu
- **Expected:** full legal page renders; "← Iris" back link returns
  to homepage / app
- **Priority:** should

---

## Area 3 · Sign-in and Session — 4 items

### 3.1 Sign-in with valid credentials
- **Where:** `/sign-in`
- **Steps:** enter registered email + password, submit
- **Expected:** redirected to `/`; main app loads authenticated
- **Priority:** blocker

### 3.2 Wrong password error
- **Steps:** enter correct email but wrong password
- **Expected:** error shown inline; user stays on sign-in form
- **Priority:** blocker

### 3.3 Password reset request
- **Where:** `/sign-in` → "Forgot password?" link
- **Steps:** enter registered email, submit reset request
- **Expected:** "sent" confirmation in the form; reset email arrives
  with a link; following the link allows setting a new password;
  note: if the email service is misconfigured, the form shows
  "password_reset_unavailable" with a manual fallback message
- **Priority:** blocker

### 3.4 Session persists on reload
- **Steps:** sign in, close the tab, reopen `askiris.site`
- **Expected:** app loads still authenticated (no sign-in screen)
- **Priority:** blocker

---

## Area 4 · First-run Tutorial — 3 items

### 4.1 Welcome turn fires on first session
- **Precondition:** brand-new account, never started a conversation
- **Steps:** sign up and open the app
- **Expected:** Iris speaks automatically (no user action needed);
  the welcome message covers basic intro, asks about the user's
  level, and runs through initial vocabulary introduction
  (`introduce_words` tool call completes before the first drill)
- **Priority:** blocker

### 4.2 Tutorial completes and drills unlock
- **Precondition:** in tutorial flow
- **Steps:** follow Iris's prompts through the tutorial (respond to
  level/experience questions); complete the first drill Iris offers
- **Expected:** `complete_tutorial` tool is called; subsequent
  sessions start normally (no repeated tutorial intro); user can ask
  for any activity without hitting a tutorial gate
- **Priority:** blocker

### 4.3 Tutorial skipped for non-beginners
- **Precondition:** brand-new account, claims intermediate/advanced
  level during tutorial
- **Steps:** in tutorial, tell Iris you already know German or are
  at A2/B1
- **Expected:** Iris skips the absolute-beginner intro and moves to
  reviewing existing vocabulary; `introduce_words` is called with
  words matching the claimed level
- **Priority:** should

---

## Area 5 · Conversation: Hold-to-Talk — 4 items

### 5.1 Microphone permission gate
- **Precondition:** mic permission not yet granted (fresh browser or
  permissions cleared)
- **Steps:** open the app after sign-in
- **Expected:** mic-gate overlay appears with an "Enable microphone"
  button; tapping it triggers browser permission prompt; granting
  permission dismisses the overlay and loads the app normally;
  denying shows an error message directing the user to browser
  settings
- **Priority:** blocker

### 5.2 Hold-to-talk sends audio
- **Precondition:** mic granted, app idle
- **Steps:** press and hold the large mic button; speak a sentence in
  German or English; release
- **Expected:** button shows "Listening" state while held; on release,
  status changes to "Thinking"; Iris replies with spoken audio and a
  text transcript in the chat; status returns to "Idle"
- **Priority:** blocker

### 5.3 Iris audio plays back
- **Steps:** wait for Iris to respond after any input
- **Expected:** TTS audio plays automatically; a speaker icon
  (play button) appears on the Iris turn; tapping it replays the
  turn's audio
- **Priority:** blocker

### 5.4 Translate-swap (English toggle)
- **Where:** Iris turn → globe/swap icon (shown when Iris message
  contains German text)
- **Steps:** tap the translate icon on a German Iris turn
- **Expected:** message toggles between German and English
  translation; a second tap restores German; icon stays visible
- **Priority:** should

---

## Area 6 · Conversation: Go Live — 3 items

### 6.1 Enter live mode
- **Precondition:** mic granted, app idle
- **Steps:** tap "go live" button (bottom right of footer)
- **Expected:** button changes to "live ●"; microphone is active
  continuously; live captions appear as the user speaks; Iris
  responds conversationally when the user stops speaking (VAD)
- **Priority:** blocker

### 6.2 Exit live mode
- **Steps:** while in live mode, tap "live ●" button
- **Expected:** live mode ends; button returns to "go live";
  microphone stops; app returns to idle
- **Priority:** blocker

### 6.3 Credit block prevents starting live
- **Precondition:** balance below PREFLIGHT_MIN_CREDITS (20 cr)
- **Steps:** attempt "go live" with insufficient credits
- **Expected:** button is disabled; CreditNotice banner appears above
  footer ("You're out of credits. Top up to keep talking with Iris.")
  with a Top-up button that opens Billing
- **Priority:** blocker

---

## Area 7 · In-conversation features — 5 items

### 7.1 Word hover / word study
- **Where:** any Iris turn containing German words
- **Steps:** tap any underlined German word in an Iris message
- **Expected:** a popover appears with: lemma with article (for
  nouns), CEFR badge, word kind, English gloss, example sentence;
  tapping "Study" or the word title opens the full WordStudyView
  overlay; overlay can be dismissed with ✕ or Escape
- **Priority:** blocker

### 7.2 Add word to study list from WordStudyView
- **Where:** word hover popover → WordStudyView overlay
- **Steps:** open WordStudyView for a word not in the study list;
  tap "Add to study list"
- **Expected:** button changes to "In study list"; the word appears
  in Progress → Words → Study tab
- **Priority:** should

### 7.3 Lesson card in conversation
- **Where:** chat history — appears when Iris launches a vocabulary
  lesson from the Progress → Lessons tab
- **Steps:** in the main chat, ask Iris to do a lesson (or tap
  "Start" on a help entry for a lesson); wait for the lesson card
  to appear
- **Expected:** a card shows the lesson chapter/title; tapping it
  opens the full lesson drill (quiz or flashcard)
- **Priority:** should

### 7.4 XP award after activity
- **Precondition:** complete any scored activity (flashcard, fill-
  blank, quiz, race, quest)
- **Steps:** complete an activity to its result screen
- **Expected:** XP breakdown shown (turn XP, bonus XP, total earned);
  a progress bar shows the user's level and XP toward the next level
- **Priority:** should

### 7.5 Level-up overlay
- **Precondition:** complete enough activities to level up
- **Steps:** earn XP that pushes the user over a level threshold
- **Expected:** full-screen level-up overlay appears (level number,
  animation, warm glow, 2 s); can be dismissed by tapping; overlay
  appears once per level gained
- **Priority:** should

---

## Area 8 · Practice activities — 11 items

### 8.1 Flashcard matching (from chat)
- **Where:** main chat → ask Iris "give me a vocab quiz" or tap
  Quizzes in Help
- **Steps:** Iris calls `flashcard` with mode=matching; complete the
  10-card deck
- **Expected:** each card shows a German word; 4 English choices
  below; tapping the correct choice highlights it green; wrong
  choice highlights red and shows the correct answer; result screen
  shows score and XP award
- **Priority:** blocker

### 8.2 Gender pick (from chat)
- **Where:** main chat → ask "quiz me on noun genders" or via
  flashcard mode=gender-pick
- **Steps:** Iris calls `flashcard` with mode=gender-pick
- **Expected:** each card shows a German noun without article; three
  options: der / die / das; result screen shows score
- **Priority:** blocker

### 8.3 Fill-in-the-blank (from chat or Help)
- **Precondition:** user has at least one introduced word
- **Where:** main chat → ask "fill in the blank exercise" or tap
  Fill-in-the-blank in Help
- **Steps:** Iris calls `fill_blank`; complete the exercise
- **Expected:** each card shows a German example sentence with the
  target word blanked; user types the missing word; near-match
  accepted (umlaut substitutions tolerated); result screen shows
  score and XP
- **Priority:** blocker

### 8.4 Definition drill (text mode)
- **Where:** main chat → ask "definition drill" or "test my
  vocabulary"
- **Steps:** Iris calls `definition` with speak=false
- **Expected:** each card shows a German word as text; user types the
  English meaning; result screen shows correct/incorrect and XP
- **Priority:** should

### 8.5 Definition drill (listen mode)
- **Steps:** Iris calls `definition` with speak=true
- **Expected:** word is spoken aloud rather than shown as text; user
  types the English meaning; tests listening comprehension + meaning
- **Priority:** should

### 8.6 Freeform flashcard
- **Where:** main chat → ask "open flashcard"
- **Steps:** Iris calls `flashcard_freeform`; user types English
  meaning for each German word
- **Expected:** typing is accepted; result screen shows graded answers
  and XP
- **Priority:** should

### 8.7 Conjugation drill
- **Where:** main chat → ask "conjugation drill" or "practise verb
  conjugation"
- **Steps:** Iris calls `conjugation`; user completes conjugation
  cards
- **Expected:** each card shows a German verb and a pronoun; user
  types the conjugated form; result screen shows XP
- **Priority:** should

### 8.8 Generated quiz (vocabulary or grammar)
- **Where:** main chat → ask "quiz me" or "quiz on grammar" or via
  Help → Quizzes
- **Steps:** Iris calls `generate_quiz`; user taps through multi-
  choice items
- **Expected:** quiz appears full-screen; each item has a question,
  4 options; score shown at the end with XP breakdown; "Couldn't
  check" badge only if server did not confirm before timeout
- **Priority:** blocker

### 8.9 Race mode
- **Where:** main chat → ask "let's race" or via Help → Races
- **Precondition:** any user (iris-race-mode is at 100% ramp)
- **Steps:** Iris calls `start_race`; race overlay opens
- **Expected:** full-screen race UI with timer (starts at 45s); 25
  questions rising from A1 to B2; correct answer adds 3s; ghost
  runners (Lena, Jonas, Mia) shown; result screen shows final score
  and position vs ghosts; personal best tracked across runs
- **Priority:** blocker (live for all users)

### 8.10 Practice from Progress → Words tab
- **Where:** Progress page → Words tab → "practice" pill
- **Precondition:** user has at least one word with due_count > 0
- **Steps:** open Progress; go to Words tab; tap "Practice"; choose
  a format (quiz, flashcard, gender, typed, fill-blank)
- **Expected:** selected drill launches with due words; completes to
  result screen
- **Priority:** should

### 8.11 Activity cancel / escape
- **Where:** any active drill or exercise
- **Steps:** while a drill is in progress, tap the ✕ or close button;
  also try Escape key on desktop
- **Expected:** drill closes; user returns to main chat; no hanging
  spinner; no phantom credits deducted
- **Priority:** blocker

---

## Area 9 · Quests — 4 items

### 9.1 List available quests
- **Where:** main chat → ask "what quests are available" or via
  Help → Quests
- **Steps:** Iris calls `quests` with action=list
- **Expected:** list of available quests with names and descriptions
  shown; Berlin region quests appear; locked quests shown with their
  unlock condition
- **Priority:** blocker

### 9.2 Activate and complete a quest
- **Steps:** choose a quest (e.g. "First Steps"); Iris calls
  `quests` with action=activate; hold-to-talk responses to the
  character; Iris calls `quests` with action=complete on completion
- **Expected:** character voice and personality change to the quest
  character; grading runs after completion; XP awarded; badge or
  photo collectible unlocked (if applicable); quest shown as
  completed in Progress → World
- **Priority:** blocker

### 9.3 Quest failure / time-out
- **Steps:** in a quest, give wrong answers repeatedly (3 strikes)
  or do not respond
- **Expected:** quest ends with a failure message; user is returned to
  Iris for debrief; XP is not awarded (or partial award depending on
  config); no crash or hang
- **Priority:** should

### 9.4 Pen pal unlocked after quest
- **Precondition:** complete a quest that has a pen-pal unlock (Karl
  or Mila)
- **Expected:** a letter from the character arrives in Letters;
  unread badge appears on the Letters menu item
- **Priority:** should

---

## Area 10 · Progress page — 7 items

### 10.1 Progress page opens
- **Where:** main menu → Progress
- **Steps:** tap the menu icon (top left); tap "Progress"
- **Expected:** Progress page opens; four tabs visible: Overview,
  Words, Lessons, World
- **Priority:** blocker

### 10.2 Overview tab — stats
- **Where:** Progress → Overview
- **Steps:** open Overview tab
- **Expected:** shows total XP, current level, total words learned,
  total lessons completed, streak count; numbers match the user's
  actual activity
- **Priority:** should

### 10.3 Words tab — pill filters
- **Where:** Progress → Words
- **Steps:** tap Words tab; tap each pill in turn: Practice, Learning,
  Study, Seen, Level
- **Expected:** word list filters to the selected category; word count
  badge on each pill updates; tapping a word opens the WordStudyView
  overlay
- **Priority:** should

### 10.4 Words tab — practice due words
- **Where:** Progress → Words → Practice pill
- **Precondition:** at least one word with due_count > 0
- **Steps:** tap Practice pill; select a drill format
- **Expected:** launches a drill with the due words only; completes
  to result screen
- **Priority:** should

### 10.5 Lessons tab — chapter list
- **Where:** Progress → Lessons
- **Steps:** open Lessons tab
- **Expected:** chapters listed with their completion status (locked,
  available, completed); tapping an available chapter starts it in
  the main chat
- **Priority:** should

### 10.6 World tab — quest map
- **Where:** Progress → World
- **Steps:** open World tab
- **Expected:** shows the quest region map (Berlin); quests shown
  with locked / available / completed states; completed quests show
  the completion badge or photo collectible earned
- **Priority:** should

### 10.7 Back navigation from Progress
- **Steps:** open Progress; tap back (← or the browser back gesture)
- **Expected:** returns to the main chat with no crash or blank screen
- **Priority:** blocker

---

## Area 11 · Letters (pen pals) — 3 items

### 11.1 Letters page opens
- **Where:** main menu → Letters
- **Steps:** tap menu → Letters
- **Expected:** Letters page opens; shows any pen-pal letters
  received; unread letters marked; empty state shown if no letters
  yet ("You haven't received any letters yet")
- **Priority:** should

### 11.2 Read a letter
- **Precondition:** at least one letter in the inbox (requires a
  pen-pal unlock from a completed quest)
- **Steps:** tap a letter
- **Expected:** full letter text shown; Iris-voiced audio plays
  automatically (ElevenLabs TTS); translate toggle available;
  mark-as-read on open
- **Priority:** should

### 11.3 Reply to a letter
- **Precondition:** a letter is open and can be replied to
- **Steps:** tap "Reply" or similar CTA; hold-to-talk to respond
- **Expected:** reply is sent; conversation continues in the pen-pal
  thread
- **Priority:** should

---

## Area 12 · Memories — 4 items

### 12.1 Memories page opens
- **Where:** main menu → Memories
- **Steps:** tap menu → Memories
- **Expected:** Memories page shows a list of saved conversation
  moments; empty state shown if none yet
- **Priority:** should

### 12.2 Memory is created from conversation
- **Precondition:** have a multi-turn conversation with Iris
- **Steps:** in a conversation, Iris calls `add_memory` or the user
  taps a "Remember this" action if one exists
- **Expected:** a memory card appears in the Memories list; it shows
  the content Iris saved with a timestamp
- **Priority:** should

### 12.3 Memory detail view
- **Steps:** tap a memory card in the Memories list
- **Expected:** full memory text shown with date; no crash
- **Priority:** should

### 12.4 Memory used in conversation
- **Precondition:** a memory exists
- **Steps:** start a new conversation with Iris; bring up something
  the memory relates to
- **Expected:** Iris references the saved memory naturally in its
  reply (uses `get_memory` tool call)
- **Priority:** should

---

## Area 13 · Billing — 7 items

### 13.1 Billing overlay opens
- **Where:** main menu → Billing (or Top-up button in CreditNotice)
- **Steps:** tap menu → Billing
- **Expected:** Billing page opens as a sheet (phone) or modal
  (desktop); shows current credit balance, 3 preset packs
  (1 000 cr / $10, 2 500 cr / $25, 5 000 cr / $50), custom amount
  field, and recent activity list
- **Priority:** blocker

### 13.2 Pack top-up via Stripe checkout
- **Precondition:** signed in; Stripe test mode or live mode
- **Steps:** tap a preset pack (e.g. 1 000 cr); "Buy" button appears;
  tap "Buy"
- **Expected:** redirects to Stripe Checkout; card form shown; submit
  with valid card; redirected back to `askiris.site/billing?success=1`;
  app loads; credit balance updated after a brief moment
- **Priority:** blocker

### 13.3 Custom amount top-up
- **Steps:** enter a custom amount between $5 and $500 in the custom
  field; tap "Buy"
- **Expected:** Stripe Checkout opens with the custom amount;
  completes to same success flow
- **Priority:** should

### 13.4 Custom amount validation
- **Steps:** try entering $4 (below minimum) and $501 (above maximum)
- **Expected:** input shows an error or clamps; "Buy" button is
  disabled; Stripe Checkout is not opened
- **Priority:** should

### 13.5 Recent activity list
- **Where:** Billing overlay → scroll down
- **Steps:** complete at least one top-up and use some credits in a
  conversation; open Billing
- **Expected:** recent activity shows top-up events and conversation
  credit deductions with timestamps and amounts
- **Priority:** should

### 13.6 Filter recent activity
- **Where:** Billing overlay → Recent activity section
- **Steps:** tap the filter selector; switch between "All", "Top-ups",
  "Sessions"
- **Expected:** list updates to show only the selected category
- **Priority:** should

### 13.7 Credit balance estimate during conversation
- **Where:** main chat footer area or Billing overlay
- **Steps:** start a live-mode conversation; check the credit balance
  indicator
- **Expected:** balance shown; estimated sessions remaining (or cost
  per minute) is visible; balance decreases as the session uses
  credits
- **Priority:** should

---

## Area 14 · Help, Feedback, Report — 4 items

### 14.1 Help page opens and shows activities
- **Where:** main menu → Help
- **Steps:** tap menu → Help
- **Expected:** Help page opens; shows sections for Quizzes, Races,
  Fill-in-the-blank, etc.; each section has a "Start" button that
  initiates that activity type in the main chat
- **Priority:** should

### 14.2 Help "Start" triggers activity
- **Steps:** from Help, tap "Start" on a supported activity type
  (e.g. Flashcards)
- **Expected:** Help page closes; Iris launches the activity in the
  main chat immediately
- **Priority:** should

### 14.3 Feedback form submits
- **Where:** main menu → Send feedback
- **Steps:** open "Send feedback"; type a message; submit
- **Expected:** form submits without error; a confirmation message
  is shown; form closes; no crash
- **Priority:** should

### 14.4 Report a problem submits
- **Where:** main menu → Report a problem
- **Steps:** open "Report a problem"; type a description; submit
- **Expected:** form submits; confirmation shown; underlying issue
  logged server-side
- **Priority:** should

---

## Area 15 · Account management — 5 items

### 15.1 Sign out
- **Where:** main menu → Sign out
- **Steps:** tap menu → Sign out
- **Expected:** session is ended; user is redirected to the homepage
  (`/`); can no longer access the app without signing in again
- **Priority:** blocker

### 15.2 Sign-up confirmation email format
- **Precondition:** create a new account (triggers
  `renderSignupConfirmation`)
- **Expected:** email arrives within a minute; sender is from
  the askiris.site domain; subject and body are well-formed;
  confirmation link is clickable and not truncated by email clients
- **Priority:** blocker

### 15.3 Password reset email format
- **Precondition:** request a password reset
- **Expected:** email arrives within a minute; sender is from the
  askiris.site domain; reset link works once; link expires after use
  or time limit
- **Priority:** blocker

### 15.4 App handles no network gracefully
- **Precondition:** in the main chat
- **Steps:** disable network; attempt hold-to-talk
- **Expected:** an error message is shown ("Connection error" or
  similar); no crash; app recovers when network is restored
- **Priority:** should

### 15.5 Mobile: form inputs do not trigger autozoom
- **Precondition:** test on iPhone (Safari) or Android (Chrome)
- **Where:** sign-up, sign-in, billing custom field, feedback form
- **Steps:** tap any text input on mobile
- **Expected:** no viewport zoom on focus; all inputs use font-size
  ≥ 16px per iOS autozoom rule
- **Priority:** blocker

---

## Admin-only (not user-testable)

The following areas are only accessible to accounts with admin role.
They are not part of the first-user UAT scope but are listed for
completeness.

- `/admin/` pages (dashboard, user management)
- Provider balance alerts (`renderProviderLowBalance` email)
- Secret expiry alerts (`renderSecretExpiry` email)
- Feedback digest email (`renderFeedbackDigest`)

---

## Excluded weblabs (not live for all users)

| Feature key               | Current state                            |
|---------------------------|------------------------------------------|
| iris-barge-in             | T1 for originator email only (override); |
|                           | all others: control. Interrupts TTS      |
|                           | when PTT/live fires.                     |
| iris-settings             | Retired 2026-12-22: Settings and the     |
|                           | speed control are on for every user; no  |
|                           | code reads this weblab.                  |
| iris-voice-preview        | T1 for originator email only. Shows the  |
|                           | Settings "Play sample" button.           |
| iris-multi-language       | Fully disabled: default=control,         |
|                           | ramp=0, no overrides. "Change            |
|                           | language" menu item hidden for all.      |
| iris-pronunciation-check  | T1 for originator email only. Unlocks   |
|                           | `check_pronunciation` tool and the      |
|                           | pronunciation result widget.             |
| iris-character-scenes     | T1 for originator email only. Unlocks   |
|                           | `show_scene` tool and character-scene   |
|                           | overlays.                                |
| iris-grammar-lessons      | T1 for originator email only. Unlocks   |
|                           | `start_grammar_lesson` tool.             |

`iris-architecture-v2`: treated as launched (default_treatment=T1;
all users get IrisAppV2). `iris-race-mode`: launched for all users
(ramp=10000bp=100%; everyone gets T1 treatment).

---

## Found during the audit

These items look broken, unreachable, or inconsistent. Do not fix
here — list only.

### §A — Email confirmation redirect not handled
- **File:** [worker/index.ts](/worker/index.ts) line 853 / 844
- After a successful email confirmation, the worker redirects to
  `/?confirmed=1`. After a bad token, it redirects to
  `/?confirm_error=1`. Neither URL parameter is read or rendered
  in the client. The user sees no toast, banner, or message on
  either outcome — just the normal app load.

### §B — Stripe success URL shows no confirmation
- **File:** [client/BillingPage.tsx](/client/BillingPage.tsx) line 433
- Stripe checkout success URL is `/billing?success=1`. The
  `BillingPage` component detects the `?success=1` param in a
  `useEffect` and strips it from the URL, but does not show any
  toast, banner, or modal confirming the purchase. The user sees
  no feedback that their top-up succeeded.

### §C — No text/keyboard fallback for voice
- **File:** [client/IrisAppV2.tsx](/client/IrisAppV2.tsx) footer
- The DO handles `text_input` WebSocket messages
  (`IrisConversationDO.ts` line ~710), but there is no text input
  field in the client UI. Users who cannot use a microphone (broken
  mic, assistive device, public place) have no fallback input mode.

### §D — Billing redirect route not registered
- **File:** [client/main.tsx](/client/main.tsx) route table
- `/billing` is not a named route. When Stripe redirects back to
  `/billing?success=1`, it hits the catch-all, which shows the
  main app. The `BillingPage` component is an overlay opened from
  the menu — it is not reachable at `/billing` as a standalone
  page — so the billing overlay does not auto-open after Stripe
  checkout. The user must manually re-open Billing to see their
  updated balance.

---

## Totals

| Area                                        | Items | Blockers |
|---------------------------------------------|-------|----------|
| 1 · Homepage                                |     4 |        2 |
| 2 · Sign-up                                 |     5 |        3 |
| 3 · Sign-in and Session                     |     4 |        4 |
| 4 · First-run Tutorial                      |     3 |        2 |
| 5 · Conversation: Hold-to-Talk              |     4 |        3 |
| 6 · Conversation: Go Live                   |     3 |        3 |
| 7 · In-conversation features                |     5 |        1 |
| 8 · Practice activities                     |    11 |        5 |
| 9 · Quests                                  |     4 |        2 |
| 10 · Progress page                          |     7 |        2 |
| 11 · Letters (pen pals)                     |     3 |        0 |
| 12 · Memories                               |     4 |        0 |
| 13 · Billing                                |     7 |        1 |
| 14 · Help, Feedback, Report                 |     4 |        0 |
| 15 · Account management                     |     5 |        3 |
| **Total**                                   |  **73** | **31** |

**31 blockers** across 15 areas. All must pass before the first real
user is onboarded.
