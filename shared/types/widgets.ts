// Widget type definitions — shared between worker and client.
// Phase 1: only FlashcardMatching is fully fleshed out.
// All 11 types are defined so the discriminated union is stable.

// ---- Base ----

export interface WidgetBase {
  widget_id: string
}

// ---- Flashcard Matching (Phase 1 MVP) ----

export interface FlashcardMatchingCard {
  card_id: string
  word: string       // e.g. "die Abfahrt"
  options: string[]  // 4 options, shuffled; correct answer included
}

export interface FlashcardMatchingWidget extends WidgetBase {
  type: 'flashcard-matching'
  cards: FlashcardMatchingCard[]
  cefr_level: string
}

export interface FlashcardMatchingAnswer {
  card_id: string
  selected_index: number
}

export interface FlashcardMatchingResponse {
  type: 'widget_response'
  widget_id: string
  answers: FlashcardMatchingAnswer[]
}

export interface FlashcardMatchingCardResult {
  card_id: string
  word: string
  correct_answer: string
  correct_index: number
  selected_index: number
  correct: boolean
}

export interface FlashcardMatchingResult {
  type: 'widget_result'
  widget_id: string
  widget_type: 'flashcard-matching'
  score: number
  total: number
  cards: FlashcardMatchingCardResult[]
}

// ---- Flashcard Freeform ----

export interface FlashcardFreeformWidget extends WidgetBase {
  type: 'flashcard-freeform'
  word: string
  audio?: boolean
  cefr_level: string
}

export interface FlashcardFreeformResponse {
  type: 'widget_response'
  widget_id: string
  answer: string
}

export interface FlashcardFreeformResult {
  type: 'widget_result'
  widget_id: string
  widget_type: 'flashcard-freeform'
  word: string
  correct_answer: string
  user_answer: string
  correct: boolean
  grading_method: 'exact' | 'fuzzy' | 'claude'
  claude_explanation?: string
}

// ---- Dictation (future) ----

export interface DictationWidget extends WidgetBase {
  type: 'dictation'
  audio: true
  cefr_level: string
}

// ---- Comprehension (future) ----

export interface ComprehensionWidget extends WidgetBase {
  type: 'comprehension'
  audio: true
  cefr_level: string
}

// ---- Fill-in-the-Blank ----

export interface FillBlankCard {
  card_id: string
  sentence: string       // "Ich gehe ___ die Schule." (with ___ for blank)
  hint?: string         // "dative preposition" or "past participle"
  vocab_id: string      // for SM-2 lookup (lemma)
  translation?: string  // English translation of the full sentence
}

export interface FillBlankWidget extends WidgetBase {
  type: 'fill-blank'
  cards: FillBlankCard[]
  cefr_level: string
}

export interface FillBlankAnswer {
  card_id: string
  typed_answer: string  // user's typed string (may be empty)
}

export interface FillBlankResponse {
  type: 'widget_response'
  widget_id: string
  answers: FillBlankAnswer[]
}

export interface FillBlankCardResult {
  card_id: string
  sentence: string
  expected: string      // revealed after grading
  typed_answer: string
  correct: boolean
  hint?: string
  translation?: string  // English translation, shown in results
}

export interface FillBlankResult {
  type: 'widget_result'
  widget_id: string
  widget_type: 'fill-blank'
  score: number
  total: number
  cards: FillBlankCardResult[]
}

// ---- Gender Pick (future) ----

export interface GenderPickCard {
  card_id: string
  noun: string
}

export interface GenderPickWidget extends WidgetBase {
  type: 'gender-pick'
  cards: GenderPickCard[]
  cefr_level: string
}

export interface GenderPickAnswer {
  card_id: string
  selected_article: 'der' | 'die' | 'das'
}

export interface GenderPickResponse {
  type: 'widget_response'
  widget_id: string
  answers: GenderPickAnswer[]
}

export interface GenderPickCardResult {
  card_id: string
  noun: string
  correct_article: 'der' | 'die' | 'das'
  selected_article: 'der' | 'die' | 'das'
  correct: boolean
}

export interface GenderPickResult {
  type: 'widget_result'
  widget_id: string
  widget_type: 'gender-pick'
  score: number
  total: number
  cards: GenderPickCardResult[]
}

// ---- Article in Context (future) ----

export interface ArticleInContextWidget extends WidgetBase {
  type: 'article-in-context'
  sentence: string
  hint?: string
  options?: string[]
  cefr_level: string
}

// ---- Pluralization (future) ----

export interface PluralizationWidget extends WidgetBase {
  type: 'pluralization'
  noun: string
  hint?: string
  cefr_level: string
}

// ---- Conjugation Drill ----

/** The 6 person labels used in German conjugation tables. */
export type ConjugationPerson = 'ich' | 'du' | 'er/sie/es' | 'wir' | 'ihr' | 'sie/Sie'

export const CONJUGATION_PERSONS: ConjugationPerson[] = [
  'ich', 'du', 'er/sie/es', 'wir', 'ihr', 'sie/Sie',
]

/** One verb in the conjugation drill.  Correct forms are sent to the client
 *  for immediate per-row grading — same pattern as generated-quiz. */
export interface ConjugationDrillVerb {
  verb_id: string
  infinitive: string            // e.g. "fahren"
  english: string              // e.g. "to drive, to travel"
  tense: string                // plain English, e.g. "Present tense"
  forms: Record<ConjugationPerson, string>  // correct forms
}

/** Full-table conjugation drill.  Shows one verb at a time, all 6 persons. */
export interface ConjugationWidget extends WidgetBase {
  type: 'conjugation'
  verbs: ConjugationDrillVerb[]   // 1–5 verbs; default 3
}

/** Per-verb answer: the learner's typed form for each person. */
export interface ConjugationAnswer {
  verb_id: string
  typed_forms: Record<ConjugationPerson, string>
}

export interface ConjugationResponse {
  type: 'widget_response'
  widget_id: string
  answers: ConjugationAnswer[]
}

/** Per-row result for one person form. */
export interface ConjugationFormResult {
  person: ConjugationPerson
  typed: string
  expected: string
  correct: boolean
}

/** Per-verb result with per-row breakdown. */
export interface ConjugationVerbResult {
  verb_id: string
  infinitive: string
  score: number          // correct form count (0–6)
  total: number          // always 6
  form_results: ConjugationFormResult[]
}

export interface ConjugationResult {
  type: 'widget_result'
  widget_id: string
  widget_type: 'conjugation'
  score: number               // total correct forms
  total: number               // total possible (6 × verbs.length)
  verb_results: ConjugationVerbResult[]
}

// ---- Definition (Phase 2) ----

export interface DefinitionCard {
  card_id: string
  word: string          // "die Abfahrt"
  audio_url?: string    // present if speak=true and TTS succeeded
}

export interface DefinitionWidget extends WidgetBase {
  type: 'definition'
  cards: DefinitionCard[]
  cefr_level: string
  speak: boolean        // true = audio mode, false = text mode
}

export interface DefinitionAnswer {
  card_id: string
  answer: string        // user's freeform text: "departure"
}

export interface DefinitionResponse {
  type: 'widget_response'
  widget_id: string
  answers: DefinitionAnswer[]
}

export interface DefinitionCardResult {
  card_id: string
  word: string
  user_answer: string
  expected_meaning: string   // revealed after grading (gloss_en)
  correct: boolean
  feedback: string           // Claude's 1-sentence feedback
}

export interface DefinitionResult {
  type: 'widget_result'
  widget_id: string
  widget_type: 'definition'
  score: number
  total: number
  cards: DefinitionCardResult[]
}

// ---- Sentence Order (future) ----

export interface SentenceOrderWidget extends WidgetBase {
  type: 'sentence-order'
  words: string[]
  cefr_level: string
}

// ---- Generated Quiz (Claude-authored mixed-format quiz) ----

// Client-facing items. correct_index / correct_article are included for
// immediate per-answer feedback in the full-screen quiz UI.
export type GeneratedQuizItem =
  | {
      item_id: string
      kind: 'multiple-choice'
      prompt: string
      options: string[]
      correct_index: number  // included for immediate feedback
      target_lemma?: string
    }
  | {
      item_id: string
      kind: 'fill-blank'
      sentence: string // contains '___' for the blank
      hint?: string
      expected?: string // included for immediate per-answer feedback
      target_lemma?: string
      translation?: string  // English translation of the full sentence
    }
  | {
      // Nominative der/die/das only. For case-marked articles (den, dem, des,
      // einen, einem, …) use kind: 'fill-blank' with the article as expected.
      item_id: string
      kind: 'gender-pick'
      noun: string
      correct_article: 'der' | 'die' | 'das'  // included for immediate feedback
      target_lemma?: string
    }
  | {
      item_id: string
      kind: 'freeform'
      prompt: string
      expected?: string // included for immediate per-answer feedback
      target_lemma?: string
    }
  | {
      item_id: string
      kind: 'translate'
      direction: 'to_en' | 'to_target'  // to_en = DE→EN, to_target = EN→target lang
      source: string                     // sentence to translate
      reference: string                  // model reference translation (shown as "Also correct")
      target_lemma?: string
    }

export interface GeneratedQuizWidget extends WidgetBase {
  type: 'generated-quiz'
  title: string         // short 2–5 word label, e.g. "Bakery Vocabulary"
  topic_hint?: string   // raw topic from caller; shown as dim second line
  items: GeneratedQuizItem[]
  cefr_level: string
}

export type GeneratedQuizItemAnswer =
  | { item_id: string; kind: 'multiple-choice'; selected_index: number }
  | { item_id: string; kind: 'fill-blank'; typed_answer: string }
  | { item_id: string; kind: 'gender-pick'; selected_article: 'der' | 'die' | 'das' }
  | { item_id: string; kind: 'freeform'; typed_answer: string }
  | { item_id: string; kind: 'translate'; typed_answer: string }

export interface GeneratedQuizResponse {
  type: 'widget_response'
  widget_id: string
  answers: GeneratedQuizItemAnswer[]
}

export type GeneratedQuizItemResult =
  | {
      item_id: string
      kind: 'multiple-choice'
      prompt: string
      options: string[]
      correct_index: number
      selected_index: number
      correct: boolean
      explanation?: string
    }
  | {
      item_id: string
      kind: 'fill-blank'
      sentence: string
      expected: string
      typed_answer: string
      correct: boolean
      almost?: boolean           // true = Haiku said "almost"
      feedback?: string          // short feedback line from Haiku grader
      wrong_token_start?: number // char index of wrong token in typed_answer
      wrong_token_end?: number   // exclusive end of wrong token
      replacement?: string       // correct replacement token
      reason?: string            // one-line grammatical reason (e.g. "Dativ nach mit")
      translation?: string       // English translation shown in results
    }
  | {
      item_id: string
      kind: 'gender-pick'
      noun: string
      correct_article: 'der' | 'die' | 'das'
      /** null when the learner never answered this item. */
      selected_article: 'der' | 'die' | 'das' | null
      correct: boolean
    }
  | {
      item_id: string
      kind: 'freeform'
      prompt: string
      expected: string
      typed_answer: string
      correct: boolean
      almost?: boolean           // true = Haiku said "almost"
      feedback?: string          // short feedback line from Haiku grader
      wrong_token_start?: number // char index of wrong token in typed_answer
      wrong_token_end?: number   // exclusive end of wrong token
      replacement?: string       // correct replacement token
      reason?: string            // one-line grammatical reason (e.g. "Dativ nach mit")
    }
  | {
      item_id: string
      kind: 'translate'
      direction: 'to_en' | 'to_target'
      source: string
      reference: string
      typed_answer: string
      correct: boolean
      almost?: boolean           // true = model said "almost correct"
      feedback?: string          // short feedback from grader
      wrong_token_start?: number
      wrong_token_end?: number
      replacement?: string
      reason?: string
      also_correct?: string      // reference translation shown when user's wording differs
    }

export interface GeneratedQuizResult {
  type: 'widget_result'
  widget_id: string
  widget_type: 'generated-quiz'
  score: number
  total: number
  items: GeneratedQuizItemResult[]
  work_on?: string  // Claude-generated "to work on" note from almost+wrong answers
}

// ---- Race Mode ----

export interface RaceQuestion {
  question_id: string
  prompt: string
  /** Options in their original (server) order. Client shuffles before display. */
  options: string[]
  /** Correct answer index into the original (unshuffled) options array. */
  correct_index: number
  cefr_level: string
}

/**
 * One ghost run: a pre-recorded (or seeded-pseudorandom) run of the same race.
 * timeline[i] = [seconds_on_question_i, was_correct]
 * Used to drive the ghost lanes in real-time.
 */
export interface GhostRun {
  name: string
  timeline: Array<[number, boolean]>
}

export interface RaceWidget extends WidgetBase {
  type: 'race'
  race_id: string
  questions: RaceQuestion[]
  ghost_runs: GhostRun[]
  /** User's best score on this race from prior runs; null if first attempt. */
  personal_best: number | null
}

export interface RaceRunResult {
  race_id: string
  score: number
  /** true = answered all questions before time ran out */
  finished: boolean
  /** Total elapsed milliseconds; null if timed out */
  time_ms: number | null
}

export interface RaceResult {
  type: 'widget_result'
  widget_id: string
  widget_type: 'race'
  run: RaceRunResult
}

// ---- Pronunciation Check ----

/** One scored unit (word or syllable) returned from Azure PA. */
export interface PronunciationUnit {
  /** The grapheme text for this unit (word text or syllable grapheme). */
  grapheme: string
  /** AccuracyScore 0–100 from Azure (HundredMark). */
  score: number
  /** Azure error type for this unit. */
  errorType: 'None' | 'Mispronunciation' | 'Omission' | 'Insertion'
}

/** One scored attempt, stored server-side and echoed to the client. */
export interface PronunciationAttempt {
  attempt_index: number
  /** Sentence → one entry per word. Single word → one entry per syllable. */
  units: PronunciationUnit[]
  overall_score: number
  /** Haiku-generated in-card reply for this attempt. */
  iris_reply: string
  /** true when every unit scored ≥ 80 (no flags). */
  all_good: boolean
}

/** Shared widget definition — used both in chat and (future) quiz questions. */
export interface PronunciationCheckWidget extends WidgetBase {
  type: 'pronunciation-check'
  /** The German word or phrase the learner should say. */
  reference_text: string
  /** English translation shown below the German text. */
  translation: string
  /**
   * Base64 MP3 data URL for the play button, pre-generated by the tool.
   * Optional — card shows play button only when present.
   */
  tts_audio_b64?: string
  /** Attempts collected so far (persisted for reload). */
  attempts?: PronunciationAttempt[]
  /** 'in_progress' | 'finished' | 'skipped' — set when status changes. */
  final_status?: 'finished' | 'skipped'
}

// ---- Character Scene Widget ----
//
// Observation-only widget: a cast of recurring Berlin characters act out
// a short scene while the learner watches. Not interactive — no answers,
// no results. Persisted via widget_sessions with status 'completed' once
// the scene has played through once (or been cancelled).
//
// speaker_id values for the launch cast: 'lena' | 'max' | 'sophie'

export type SceneSpeakerId = 'lena' | 'max' | 'sophie'

export interface CharacterSceneLine {
  line_id: string        // e.g. "scene_a1_cafe_01_line_0"
  speaker_id: SceneSpeakerId
  text_de: string
  text_en: string
  // audio_url is populated by the worker when it delivers the widget.
  // May be absent if audio generation failed — client falls back to silent.
  audio_url?: string
}

export interface CharacterSceneWidget extends WidgetBase {
  type: 'character-scene'
  script_id: string
  title_de: string
  title_en: string
  cefr_level: string
  where_de: string       // scene location in German, e.g. "ein Café in Prenzlauer Berg"
  lines: CharacterSceneLine[]
}

// ---- Discriminated Union ----

export type Widget =
  | FlashcardMatchingWidget
  | FlashcardFreeformWidget
  | DictationWidget
  | ComprehensionWidget
  | FillBlankWidget
  | GenderPickWidget
  | ArticleInContextWidget
  | PluralizationWidget
  | ConjugationWidget
  | DefinitionWidget
  | SentenceOrderWidget
  | GeneratedQuizWidget
  | RaceWidget
  | PronunciationCheckWidget
  | CharacterSceneWidget

// ---- Widget Result (generic envelope — extend per type) ----

export type WidgetResult =
  | FlashcardMatchingResult
  | FlashcardFreeformResult
  | GenderPickResult
  | DefinitionResult
  | FillBlankResult
  | GeneratedQuizResult
  | ConjugationResult
  | RaceResult
// Future: | DictationResult | ...

// ---- Cancel ----

export interface WidgetCancel {
  type: 'widget_cancel'
  widget_id: string
  reason: string
}

// ---- Persistence (stored in D1 messages.content as ContentBlock) ----

export interface WidgetContentBlock {
  type: 'widget'
  widget_type: Widget['type']
  widget_id: string
  payload: Widget
  response?:
    | FlashcardMatchingResponse
    | FlashcardFreeformResponse
    | GenderPickResponse
    | DefinitionResponse
    | FillBlankResponse
    | GeneratedQuizResponse
    | ConjugationResponse
    | null
  result?: WidgetResult | null
  status: 'active' | 'completed' | 'timed_out' | 'cancelled'
}

export interface TextContentBlock {
  type: 'text'
  text: string
}

/** Inline tool-call badge: rendered between text segments inside a chat bubble.
 *  TTS never reads this; it is display-only.
 *  `icon` is a Lucide icon name (kebab-case, e.g. "play-circle").
 *  `status` variants:
 *    success   — activity completed; spinner gone, activity bubble below.
 *    error     — activity failed; badge tappable, opens error popover.
 *    cancelled — user cancelled; badge reads "X · cancelled", muted.
 *  `error_detail` — human-readable error shown in the failed-badge popover.
 *  `error_heading` — heading for the error popover (e.g. "Couldn't start the quest").
 *    Defaults to a generic "Couldn't create the <label>" when absent.
 *  `tool_name` / `tool_input` — stored on error badges to enable "Try again". */
export interface ToolBadgeContentBlock {
  type: 'tool_badge'
  label: string
  status: 'success' | 'error' | 'cancelled'
  icon: string
  error_detail?: string
  error_heading?: string
  tool_name?: string
  tool_input?: Record<string, unknown>
}

/** Grammar lesson card — static content block, no interactive state, no server round-trip.
 *  Carries the pre-authored explanation + examples for one grammar topic.
 *  The `de` field in each example may contain `**word**` markup to highlight
 *  an article or key word with bold + 2px --accent underline. */
export interface LessonCardContentBlock {
  type: 'lesson-card'
  topic_slug: string
  title_en: string
  explanation_en: string
  examples: Array<{ de: string; en: string }>
}

// ---- Scene transcript content blocks (iris-character-scenes weblab) ----
//
// A scene in D1 is three kinds of rows sharing one scene_id.  Every row is
// character='__scene_start__' | 'lena'|'max'|'sophie' | '__scene_end__'.
// A hidden user-side model note (character='__scene_note__') is also inserted
// but excluded from loadHistoryForClient — the model sees it, the client does not.

/** Stored in the __scene_start__ row.  Carries scene bar payload. */
export interface SceneStartBlock {
  type: 'scene_start'
  scene_id: string
  script_id: string
  title_de: string
  title_en: string
  where_de: string
  cefr_level: string
}

/** Stored in each scene character-line row. */
export interface SceneLineBlock {
  type: 'scene_line'
  line_id: string
  scene_id: string
  text_de: string
  text_en: string
  audio_url?: string
  /** Real clip duration in ms, computed from Content-Length at TTS time.
   *  mp3_44100_128 → bytes / (128_000/8) * 1000.
   *  Missing when TTS failed or for very old rows; client falls back to
   *  text-length estimate (900 + text_de.length * 75). */
  clip_duration_ms?: number
}

/** Stored in the __scene_end__ row.  No DOM output; marks group boundary. */
export interface SceneEndBlock {
  type: 'scene_end'
  scene_id: string
}

export type ContentBlock =
  | TextContentBlock
  | WidgetContentBlock
  | ToolBadgeContentBlock
  | LessonCardContentBlock
  | SceneStartBlock
  | SceneLineBlock
  | SceneEndBlock

// ---- WS Protocol ----

export interface WidgetMessage {
  type: 'widget'
  widget: Widget
}

export interface WidgetResultMessage {
  type: 'widget_result'
  widget_id: string
  widget_type: Widget['type']
  score: number
  total: number
  cards:
    | FlashcardMatchingCardResult[]
    | GenderPickCardResult[]
    | DefinitionCardResult[]
    | FillBlankCardResult[]
    | GeneratedQuizItemResult[]
}

export interface WidgetCancelMessage {
  type: 'widget_cancel'
  widget_id: string
  reason: string
}

export interface WidgetResponseMessage {
  type: 'widget_response'
  widget_id: string
  answers:
    | FlashcardMatchingAnswer[]
    | GenderPickAnswer[]
    | DefinitionAnswer[]
    | FillBlankAnswer[]
    | GeneratedQuizItemAnswer[]
}

// ---- Retake ----

export interface WidgetRetakeMessage {
  type: 'widget_retake'
  widget_id: string
}
