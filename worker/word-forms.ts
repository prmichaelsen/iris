/**
 * Word inflection forms — kaikki.org primary, Claude-generated fallback.
 *
 * Data table: word_forms_wikt (CC BY-SA 4.0 — kept separate from Claude-generated content).
 * Sources: kaikki (primary — from migrations/0045 and 0056_kaikki_refresh);
 *          claude_generated (fallback for words not covered by kaikki).
 * Coverage: verbs + nouns + adjectives (comparative/superlative).
 *
 * Form-string conventions (matches preview.html mock):
 *   *word          → irregular highlight (amber .irr class)
 *   **word** rest  → bold auxiliary (sein/haben)
 *   plain text     → regular form
 *
 * Tip may contain <b>…</b> and <i>…</i> HTML.
 */

import Anthropic from '@anthropic-ai/sdk'

// ---- Types ----

export interface WordFormRow {
  label: string   // "ich" / "du" / "Nominative" etc.
  form:  string   // raw form; may start with * or **…** – see conventions above
}

export interface WordFormTab {
  name: string        // "Present" | "Simple past" | "Perfect" | "Singular" | "Plural"
  rows: WordFormRow[]
  tip:  string        // may contain <b> / <i> HTML
}

export interface WordFormTag {
  text: string
  warn: boolean       // true → amber warning style (irregular / noteworthy)
}

export interface WordForms {
  pos:  'verb' | 'noun' | 'adj'
  tabs: WordFormTab[]
  tags: WordFormTag[]
}

// ---- Validation ----

// Required tab names per POS, in order.
const VERB_TABS = ['Present', 'Simple past', 'Perfect'] as const
const VERB_ROW_COUNT = 6
const NOUN_TABS = ['Singular', 'Plural'] as const
const NOUN_ROW_COUNT = 4
const ADJ_TABS = ['Comparative', 'Superlative'] as const
const ADJ_ROW_COUNT = 1

/**
 * Validate that a WordForms object matches the shape the FORMS_PROMPT promises.
 *
 * Verbs:  3 tabs (Present / Simple past / Perfect), 6 rows each,
 *         every row's form is non-empty and not "N/A".
 * Nouns:  2 tabs (Singular / Plural), 4 rows each, same form rules.
 * Adj:    1–2 tabs (Comparative, Superlative), 1 row each.
 * Other:  rejected (pos must be verb/noun/adj).
 */
export function validateWordForms(forms: WordForms): boolean {
  if (!forms || typeof forms !== 'object') return false
  if (!forms.pos || !Array.isArray(forms.tabs)) return false
  if (forms.tabs.length === 0) return false

  // Every row in every tab must have a non-empty form that is not "N/A"
  for (const tab of forms.tabs) {
    if (!tab.name || !Array.isArray(tab.rows)) return false
    for (const row of tab.rows) {
      const f = (row.form ?? '').trim()
      if (!f || f === 'N/A') return false
    }
  }

  if (forms.pos === 'verb') {
    if (forms.tabs.length !== VERB_TABS.length) return false
    const names = forms.tabs.map(t => t.name)
    if (!VERB_TABS.every(n => names.includes(n))) return false
    return forms.tabs.every(t => t.rows.length === VERB_ROW_COUNT)
  }

  if (forms.pos === 'noun') {
    if (forms.tabs.length !== NOUN_TABS.length) return false
    const names = forms.tabs.map(t => t.name)
    if (!NOUN_TABS.every(n => names.includes(n))) return false
    return forms.tabs.every(t => t.rows.length === NOUN_ROW_COUNT)
  }

  if (forms.pos === 'adj') {
    if (forms.tabs.length < 1 || forms.tabs.length > ADJ_TABS.length) return false
    const names = forms.tabs.map(t => t.name)
    // At least one of Comparative/Superlative must be present
    if (!ADJ_TABS.some(n => names.includes(n))) return false
    return forms.tabs.every(t => t.rows.length === ADJ_ROW_COUNT)
  }

  return false
}

// ---- Public API ----

/**
 * Get inflection forms for a German word.
 * Returns null when the word has no known inflection (particles, conjunctions, etc.)
 * or when Claude cannot determine the POS reliably.
 *
 * Cache contract:
 *   - Cache reads are validated; an invalid cached row is treated as a miss,
 *     deleted, and replaced with a fresh generation.
 *   - Fresh generation is validated before caching; if validation fails the
 *     first time, one retry is attempted.  A second failure returns null
 *     without caching anything.
 */
export async function getWordForms(
  db: D1Database,
  anthropicApiKey: string | undefined,
  lemma: string,
  langCode = 'de',
): Promise<WordForms | null> {
  if (!lemma) return null

  // 1. Cache hit — validate before serving
  const cached = await db
    .prepare(`SELECT forms_json FROM word_forms_wikt WHERE lemma = ? AND lang_code = ?`)
    .bind(lemma, langCode)
    .first<{ forms_json: string }>()

  if (cached) {
    try {
      const parsed = JSON.parse(cached.forms_json) as WordForms
      if (validateWordForms(parsed)) return parsed
      // Invalid cached row — delete it so it regenerates below
      console.warn(`[word-forms] invalid cached row for "${lemma}"; deleting and regenerating`)
      await db
        .prepare(`DELETE FROM word_forms_wikt WHERE lemma = ? AND lang_code = ?`)
        .bind(lemma, langCode)
        .run()
        .catch((e: unknown) => console.warn('[word-forms] cache delete failed:', e))
    } catch {
      // Corrupt JSON — fall through and re-generate
    }
  }

  // 2. Claude generation (with one retry on validation failure)
  if (!anthropicApiKey) return null
  try {
    const forms = await generateWordFormsViaClaude(anthropicApiKey, lemma, langCode)
    if (forms && validateWordForms(forms)) {
      await cacheWordForms(db, lemma, langCode, forms, 'claude_generated')
      return forms
    }
    if (forms && !validateWordForms(forms)) {
      // Retry once
      console.warn(`[word-forms] first attempt for "${lemma}" failed validation; retrying`)
      const retry = await generateWordFormsViaClaude(anthropicApiKey, lemma, langCode)
      if (retry && validateWordForms(retry)) {
        await cacheWordForms(db, lemma, langCode, retry, 'claude_generated')
        return retry
      }
      console.warn(`[word-forms] retry for "${lemma}" also failed validation; not caching`)
      return null
    }
    return null
  } catch (err) {
    console.error('word-forms generation failed:', err)
    return null
  }
}

// ---- Cache write ----

async function cacheWordForms(
  db: D1Database,
  lemma: string,
  langCode: string,
  forms: WordForms,
  source: 'claude_generated' | 'kaikki',
): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  try {
    await db
      .prepare(
        `INSERT INTO word_forms_wikt (lemma, lang_code, pos, forms_json, source, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (lemma, lang_code) DO UPDATE SET
           pos = excluded.pos,
           forms_json = excluded.forms_json,
           source = excluded.source`,
      )
      .bind(lemma, langCode, forms.pos, JSON.stringify(forms), source, now)
      .run()
  } catch (err) {
    console.error('Failed to cache word forms:', err)
  }
}

// ---- Claude generation ----

const FORMS_PROMPT = `You are a German grammar reference. Given a German lemma, return its inflection table in JSON.

Rules:
- Verbs: return Present / Simple past / Perfect tabs, 6 persons each.
- Nouns: return Singular / Plural tabs, 4 cases each (with the full article: "die Tüte", "der Tüte"…).
- Adjectives: return Comparative and Superlative tabs, 1 row each.
- Particles, conjunctions, prepositions, pronouns, adverbs: return null.

Form-string conventions:
  - Regular form: plain text, e.g. "fahre"
  - Irregular form: prefix with *, e.g. "*fährt"  (shown as amber highlight)
  - Bold auxiliary: wrap with **, e.g. "**bin** gefahren"  (shown bold)

ADJECTIVE FORMS:
  - Comparative tab: one row, label "comparative", form is the comparative (e.g. "schneller").
    For irregular adjectives (gut→besser, viel→mehr), prefix with * (e.g. "*besser").
  - Superlative tab: one row, label "superlative", form is the predicative superlative
    (e.g. "am schnellsten"). For irregular, prefix with * (e.g. "*am besten").

NOUN ARTICLE HIGHLIGHTING:
  For nouns, the nominative singular article is the base form (der/die/das).
  Prefix the ENTIRE FORM with * whenever the article differs from nominative.
  Example for masculine noun (der Mann):
    Singular: "der Mann" (nominative, no *), "*des Mannes" (genitive, article changes),
              "*dem Mann" (dative), "*den Mann" (accusative)
  Example for feminine noun (die Frau): all singular cases use "die" so none get *.
  For plural: prefix * on any form whose article differs from the base plural article.
  Add a tip for each noun tab that explains its key features.

Tip may include <b>…</b> and <i>…</i>.

Tag with warn:true if it describes an irregularity (stem change, strong verb, etc.).
Always include a "verb", "noun", or "adj" tag with warn:false at the end.

Return ONLY valid JSON matching this schema (no markdown, no commentary):
{
  "pos": "verb" | "noun" | "adj",
  "tabs": [ ... ],
  "tags": [ {"text": "...", "warn": true|false} ]
}

Return null (the JSON literal null) if the word is not a verb, noun, or adjective, or cannot be determined.`

async function generateWordFormsViaClaude(
  apiKey: string,
  lemma: string,
  langCode: string,
): Promise<WordForms | null> {
  const languageName = langCode === 'de' ? 'German' : langCode

  const client = new Anthropic({ apiKey })
  const message = await client.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 1024,
    messages: [
      {
        role: 'user',
        content: `${FORMS_PROMPT}\n\nWord: "${lemma}" (${languageName})`,
      },
    ],
  })

  const text = message.content.find((b) => b.type === 'text')?.text?.trim()
  if (!text || text === 'null') return null

  try {
    const parsed = JSON.parse(text) as WordForms | null
    if (!parsed || !parsed.pos || !Array.isArray(parsed.tabs)) return null
    return parsed
  } catch {
    // Try extracting JSON block if Claude wrapped it in backticks despite instruction
    const match = text.match(/```(?:json)?\s*([\s\S]+?)\s*```/)
    if (match) {
      try {
        const parsed = JSON.parse(match[1]) as WordForms | null
        if (!parsed || !parsed.pos || !Array.isArray(parsed.tabs)) return null
        return parsed
      } catch {
        return null
      }
    }
    return null
  }
}
