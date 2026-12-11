-- Migration 0083: help_entries table + seed
-- Stores rich help content for the in-app Help page.
-- Weblab-aware: entries with a weblab_key are only surfaced when
-- evaluateFeature returns a non-null treatment for the requesting user.

CREATE TABLE IF NOT EXISTS help_entries (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT    NOT NULL UNIQUE,
  category    TEXT    NOT NULL,
  title       TEXT    NOT NULL,
  description TEXT    NOT NULL,
  body        TEXT    NOT NULL,
  keywords    TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  action_type TEXT    NOT NULL DEFAULT 'none'
                CHECK(action_type IN ('none','open','start')),
  action_label  TEXT,
  action_target TEXT,
  weblab_key    TEXT,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- ---- Seed data ----
-- Categories: Talking with Iris | Practice | Your progress | Your account

INSERT INTO help_entries (slug, category, title, description, body, keywords, sort_order, action_type, action_label, action_target, weblab_key) VALUES
-- Talking with Iris
('hold-to-talk', 'Talking with Iris', 'Talk with Iris',
 'Hold the talk button, speak, then let go.',
 'Hold the button at the bottom of the screen while you speak. Let go and Iris answers out loud.

Iris works by voice — there is no typing. If she mishears you, just say it again.',
 'mic microphone speak voice hold button ptt push to talk',
 10, 'none', NULL, NULL, NULL),

('replay', 'Talking with Iris', 'Hear a message again',
 'Tap play on any message to replay it.',
 'Every message from Iris has a play button. Tap it to hear the message again, as many times as you like.',
 'replay audio again listen repeat sound',
 20, 'none', NULL, NULL, NULL),

('translate-swap', 'Talking with Iris', 'See it in English',
 'Swap any message between German and English.',
 'Tap the swap button on a message to see it in English. Tap again to go back to German.

Try reading the German first and only swap when you are stuck.',
 'translate translation english meaning swap',
 30, 'none', NULL, NULL, NULL),

('word-hover', 'Talking with Iris', 'Look up a word',
 'Tap any German word to see what it means.',
 'Tap a word in any message. A popover shows its English meaning, article and gender for nouns, and a grammar note.

Tap "Learn more" to open the full Word Study view.',
 'dictionary definition meaning word tap hover popover',
 40, 'none', NULL, NULL, NULL),

-- Practice
('quizzes', 'Practice', 'Quizzes',
 'Short quizzes on words you have been learning.',
 'Ask Iris for a quiz whenever you like. She picks words from what you have been practising and uses a mix of formats — multiple choice, fill in the blank, freeform.

Past quizzes appear in Progress → Lessons so you can retake them.',
 'quiz test questions multiple choice flashcard generated',
 50, 'start', 'Start a quiz', 'quiz', NULL),

('flashcards', 'Practice', 'Flashcards',
 'Flip through cards to practise vocabulary.',
 'Ask Iris for flashcards. She shows a German word; you pick the English meaning from four options, type it, or pick the article (der/die/das).

You earn XP for each card you get right.',
 'flashcards cards flip memorise review vocabulary matching freeform gender',
 60, 'start', 'Start flashcards', 'flashcards', NULL),

('fill-blank', 'Practice', 'Fill in the blank',
 'Complete German sentences with the missing word.',
 'Ask Iris for fill-in-the-blank practice. A German sentence appears with one word removed — you type the missing word.

Say what kind you want: verbs, articles, prepositions, or mixed.',
 'fill blank sentence completion cloze missing word',
 70, 'start', 'Start fill in the blank', 'a fill-in-the-blank exercise', NULL),

('quests', 'Practice', 'Quests',
 'Short missions in German, like ordering at a bakery.',
 'On a quest you talk to a character to get something done — for example, buying bread at Karl''s bakery. Iris tells you when you have finished.

Completing a quest may unlock a pen pal who writes you letters.',
 'quest mission story role play karl jule bakery character',
 80, 'start', 'Start a quest', 'a quest', NULL),

('races', 'Practice', 'Races',
 'Answer as many cards as you can before time runs out.',
 'A race is a timed vocabulary drill. Cards appear one after another; tap the correct answer as fast as you can.

Your score depends on accuracy and speed.',
 'race timer speed game fast timed drill',
 90, 'start', 'Start a race', 'a race', 'iris-race-mode'),

('pronunciation-check', 'Practice', 'Pronunciation check',
 'Say a word and see which sounds to work on.',
 'Ask Iris for a pronunciation check. She gives you a word or sentence to say, then scores how each sound came out.

Some sounds like ü and ö are hard to grade automatically — for those Iris plays a native speaker so you can compare.',
 'pronunciation accent speaking sounds check score phoneme',
 100, 'start', 'Check my pronunciation', 'a pronunciation check', 'iris-pronunciation-check'),

('character-scenes', 'Practice', 'Character scenes',
 'Short immersive scenes with the characters you have met.',
 'Character scenes put you in a brief situation with one of the characters from your quests. You speak German to move the scene forward.',
 'character scene immersive role play story dialogue',
 110, 'start', 'Start a character scene', 'a character scene', 'iris-character-scenes'),

('grammar-lessons', 'Practice', 'Grammar lessons',
 'Structured grammar lessons by CEFR level.',
 'Grammar lessons walk you through A1, A2, and B1 structures with examples and exercises. Progress is tracked in the Lessons tab.',
 'grammar lessons cefr a1 a2 b1 structure conjugation',
 120, 'open', 'Open Progress', 'progress', 'iris-grammar-lessons'),

-- Your progress
('progress-overview', 'Your progress', 'Your progress',
 'Chapters, words you know, and your level.',
 'Progress shows the vocabulary chapters for your level, how many words you know in each, your current level and XP, and any earned badges.',
 'progress chapters words stats level badges overview',
 130, 'open', 'Open Progress', 'progress', NULL),

('xp-levels', 'Your progress', 'XP and levels',
 'Earn XP for practice and level up.',
 'You earn XP for answering exercises, finishing quizzes and talking with Iris. Enough XP and you reach the next level.

A level-up animation appears when you cross a threshold.',
 'xp experience points level up reward gamification',
 140, 'open', 'Open Progress', 'progress', NULL),

('letters', 'Your progress', 'Letters',
 'Pen pals you meet on quests write to you.',
 'Characters you meet on quests become pen pals and write you letters in German. You can read them and write back.

The number next to Letters in the menu shows how many are unread.',
 'letters mail inbox message unread pen pal penpal reply write characters quest',
 150, 'open', 'Open Letters', 'letters', NULL),

('memories', 'Your progress', 'Memories',
 'What Iris remembers about you, and how to change it.',
 'Iris remembers things you tell her — your job, an upcoming trip — so she can use them in practice.

Open Memories to see everything she remembers, and edit or delete any of it.',
 'memories remember privacy facts forget delete personal',
 160, 'open', 'Open Memories', 'memories', NULL),

-- Your account
('billing', 'Your account', 'Credits and billing',
 'How credits work and how to top up.',
 'Talking with Iris uses credits. Billing shows your balance, roughly how many minutes it covers, and lets you top up with a credit pack.',
 'credits billing pay payment top up balance price minutes',
 170, 'open', 'Open Billing', 'billing', NULL),

('report-problem', 'Your account', 'Report a problem',
 'Something broke? Tell us what happened.',
 'Describe what you were doing and what went wrong. The report goes straight to the team.',
 'bug problem broken error crash report',
 180, 'open', 'Report a problem', 'report', NULL),

('send-feedback', 'Your account', 'Send feedback',
 'Ideas, wishes, or anything you want to tell us.',
 'Tell us what you would like Iris to do better, or what you enjoy.',
 'feedback idea suggestion feature request',
 190, 'open', 'Send feedback', 'feedback', NULL);
