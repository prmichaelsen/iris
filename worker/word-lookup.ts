/**
 * Word definition lookup for hover/tap translation popover.
 *
 * Hybrid strategy:
 *   0. Check dialect_forms (Berlin Vernacular → standard German; instant)
 *   1. Check word_definitions cache (instant)
 *   2. Check vocab_cards (instant for items already in user curriculum)
 *   3. Fall through to Claude (slowest path, result cached for future hits)
 */

import Anthropic from '@anthropic-ai/sdk'

export interface WordDefinition {
  lemma: string
  article: string | null
  gloss: string
  cefr_level: string | null
  example_de: string | null
  example_en: string | null
  example_de_2: string | null
  example_en_2: string | null
  dialect_note: string | null
  source: 'cache' | 'vocab_cards' | 'claude' | 'dialect'
}

const NORMALIZE_RE = /[.,!?;:"'„"()\[\]…—–]/g

export function normalizeWord(word: string): string {
  return word.trim().toLowerCase().replace(NORMALIZE_RE, '').trim()
}

/**
 * Compute the display lemma for a cached word definition.
 *
 * Rules:
 * - German nouns (langCode='de', article non-null): always capitalise the
 *   first character of cacheKey.  We do this deterministically rather than
 *   relying on Claude, which sometimes returns lowercase for noun inputs.
 * - Everything else: use def.lemma when it differs from cacheKey (e.g.
 *   Claude returned a specifically-cased form like a proper noun), or null
 *   to signal "fall back to cacheKey on read".
 *
 * Exported for unit testing.
 */
/** Returns true when langCode indicates German (accepts 'de' and 'deu'). */
function isGerman(langCode: string): boolean {
  return langCode === 'de' || langCode === 'deu'
}

export function computeDisplayLemma(
  cacheKey: string,
  langCode: string,
  article: string | null,
  defLemma: string,
): string | null {
  if (isGerman(langCode) && article && cacheKey.length > 0) {
    return cacheKey.charAt(0).toUpperCase() + cacheKey.slice(1)
  }
  return defLemma !== cacheKey ? defLemma : null
}

export async function lookupWord(
  db: D1Database,
  anthropicApiKey: string | undefined,
  word: string,
  targetLangCode: string,
): Promise<WordDefinition | { error: string; lemma: string }> {
  const lemma = normalizeWord(word)
  if (!lemma) return { error: 'empty_word', lemma }

  // 0. Dialect form check (Berlin Vernacular → standard German)
  const dialectRow = await db
    .prepare(`SELECT standard_lemma, note FROM dialect_forms WHERE form = ? AND region = 'berlin'`)
    .bind(lemma)
    .first<{ standard_lemma: string; note: string | null }>()

  if (dialectRow) {
    const dialectNote = dialectRow.note ?? `${lemma}: Berlinerisch for ${dialectRow.standard_lemma}`
    const stdResult = await lookupWordCore(db, anthropicApiKey, dialectRow.standard_lemma, targetLangCode)
    if (!('error' in stdResult)) {
      return { ...stdResult, dialect_note: dialectNote, source: 'dialect' }
    }
  }

  return lookupWordCore(db, anthropicApiKey, lemma, targetLangCode)
}

async function lookupWordCore(
  db: D1Database,
  anthropicApiKey: string | undefined,
  word: string,
  targetLangCode: string,
): Promise<WordDefinition | { error: string; lemma: string }> {
  const lemma = normalizeWord(word)
  if (!lemma) return { error: 'empty_word', lemma }

  // 1. Cache hit
  const cached = await db
    .prepare(
      `SELECT display_lemma, lemma, article, gloss, cefr_level, example_de, example_en,
              example_de_2, example_en_2, source
       FROM word_definitions WHERE lemma = ? AND target_lang_code = ?`,
    )
    .bind(lemma, targetLangCode)
    .first<Omit<WordDefinition, 'source' | 'dialect_note'> & { source: string; display_lemma: string | null }>()

  if (cached) {
    return {
      ...cached,
      lemma: cached.display_lemma ?? cached.lemma,
      example_de_2: cached.example_de_2 ?? null,
      example_en_2: cached.example_en_2 ?? null,
      dialect_note: null,
      source: 'cache',
    }
  }

  // 2. vocab_items hit — join an example sentence if available
  // Language code mapping: frontend/study_list uses 'de', DB uses 'deu' (ISO 639-3)
  const langCodeDb = targetLangCode === 'de' ? 'deu' : targetLangCode
  const vocabRow = await db
    .prepare(
      `SELECT v.lemma, v.article, v.gloss_en as gloss, v.cefr_level,
              ex.sentence_de as example_de, ex.sentence_en as example_en
       FROM vocab_items v
       LEFT JOIN vocab_examples ex ON ex.vocab_item_id = v.id
       WHERE LOWER(v.lemma) = ? AND v.language = ?
       LIMIT 1`,
    )
    .bind(lemma, langCodeDb)
    .first<{
      lemma: string
      article: string | null
      gloss: string | null
      cefr_level: string | null
      example_de: string | null
      example_en: string | null
    }>()

  if (vocabRow && vocabRow.gloss) {
    const result: WordDefinition = {
      lemma: vocabRow.lemma,
      article: vocabRow.article,
      gloss: vocabRow.gloss,
      cefr_level: vocabRow.cefr_level,
      example_de: vocabRow.example_de,
      example_en: vocabRow.example_en,
      example_de_2: null,
      example_en_2: null,
      dialect_note: null,
      source: 'vocab_cards',
    }
    await cacheResult(db, lemma, targetLangCode, result)
    return result
  }

  // 3. Claude fallback
  if (!anthropicApiKey) return { error: 'no_api_key', lemma }
  try {
    const claudeResult = await askClaudeForDefinition(anthropicApiKey, lemma, targetLangCode)
    if (!claudeResult) return { error: 'lookup_failed', lemma }
    const result: WordDefinition = { ...claudeResult, dialect_note: null, source: 'claude' }
    await cacheResult(db, lemma, targetLangCode, result)
    return result
  } catch (err) {
    console.error('Claude word lookup failed:', err)
    return { error: 'lookup_failed', lemma }
  }
}

async function cacheResult(
  db: D1Database,
  cacheKey: string,  // lowercase lookup key (from normalizeWord)
  langCode: string,
  def: WordDefinition,
): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  const displayLemma = computeDisplayLemma(cacheKey, langCode, def.article, def.lemma)
  try {
    await db
      .prepare(
        `INSERT INTO word_definitions
           (lemma, target_lang_code, article, gloss, cefr_level,
            example_de, example_en, example_de_2, example_en_2, source, display_lemma, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (lemma, target_lang_code) DO UPDATE SET
           article = excluded.article,
           gloss = excluded.gloss,
           cefr_level = excluded.cefr_level,
           example_de = excluded.example_de,
           example_en = excluded.example_en,
           example_de_2 = excluded.example_de_2,
           example_en_2 = excluded.example_en_2,
           source = excluded.source,
           display_lemma = excluded.display_lemma`,
      )
      .bind(
        cacheKey,
        langCode,
        def.article,
        def.gloss,
        def.cefr_level,
        def.example_de,
        def.example_en,
        def.example_de_2 ?? null,
        def.example_en_2 ?? null,
        def.source === 'cache' ? 'claude' : def.source, // never store 'cache' as source
        displayLemma,
        now,
      )
      .run()
  } catch (err) {
    console.error('Failed to cache word definition:', err)
  }
}

/**
 * Re-ask Claude for a word definition and update the cache.
 *
 * Called in the background (via ctx.waitUntil) when a cache hit returns
 * example_de_2 === null, indicating a pre-migration-0044 entry that was
 * cached before the prompt asked for a second example. The user gets the
 * old result immediately; the next open gets the fresh one.
 *
 * Not called again after a successful regen because the new Claude prompt
 * stores '' (empty string) rather than NULL when it finds no second example,
 * so example_de_2 == null no longer matches.
 */
export async function regenStaleWordDefinition(
  db: D1Database,
  anthropicApiKey: string | undefined,
  lemma: string,
  targetLangCode: string,
): Promise<void> {
  if (!anthropicApiKey) return
  try {
    const freshResult = await askClaudeForDefinition(anthropicApiKey, lemma, targetLangCode)
    if (!freshResult) return
    const result: WordDefinition = { ...freshResult, dialect_note: null, source: 'claude' }
    await cacheResult(db, lemma, targetLangCode, result)
  } catch (err) {
    console.error('regenStaleWordDefinition failed:', err)
  }
}

async function askClaudeForDefinition(
  apiKey: string,
  lemma: string,
  targetLangCode: string,
): Promise<Omit<WordDefinition, 'source'> | null> {
  const languageName = targetLangCode === 'de' ? 'German' : targetLangCode

  const prompt = `You are a concise ${languageName} → English dictionary. The user is looking up a word in context of language learning.

Word: "${lemma}"

Return a JSON object with these exact fields (no other text, no markdown):
{
  "lemma": "<base form, lowercase for non-nouns, capitalized for German nouns>",
  "article": "<der|die|das if noun, or null>",
  "gloss": "<concise English translation, 1-5 words>",
  "cefr_level": "<A1|A2|B1|B2|C1|C2 or null if unknown>",
  "example_de": "<first short natural example sentence in ${languageName}>",
  "example_en": "<English translation of the first example>",
  "example_de_2": "<second short natural example sentence using the word in a different context>",
  "example_en_2": "<English translation of the second example>"
}

Grammar rules for German example sentences:
- After modal verbs (möchten, können, wollen, müssen, dürfen, sollen), use the plain infinitive — NEVER "zu" + infinitive.
  Correct: "Ich möchte das lernen." Wrong: "Ich möchte das zu lernen."
- Separable verbs (kennenlernen, aufmachen, etc.) keep the base infinitive form after modals: "Ich möchte sie kennenlernen." (not "kennenzulernen").
- Every example sentence must be grammatically correct standard German.

If the word is not a real word or can't be identified, still return JSON with gloss set to "unknown word" and other fields null.`

  const anthropic = new Anthropic({ apiKey })
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)

  try {
    const response = await anthropic.messages.create(
      {
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 300,
        messages: [{ role: 'user', content: prompt }],
      },
      { signal: controller.signal },
    )
    clearTimeout(timeout)

    const textBlock = response.content.find((b) => b.type === 'text')
    if (!textBlock || textBlock.type !== 'text') return null

    const raw = textBlock.text.trim()
    // Strip markdown code fences if Claude added them
    const jsonStr = raw
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim()

    const parsed = JSON.parse(jsonStr) as Omit<WordDefinition, 'source'>
    return {
      lemma: parsed.lemma || lemma,
      article: parsed.article ?? null,
      gloss: parsed.gloss || 'unknown word',
      cefr_level: parsed.cefr_level ?? null,
      example_de: parsed.example_de ?? null,
      example_en: parsed.example_en ?? null,
      // Use '' (empty string) as sentinel meaning "Claude was asked, found no second example".
      // NULL means "pre-migration 0044 entry, never asked Claude for a second example."
      // The display guard (example_de_2?.trim()) handles both correctly.
      example_de_2: parsed.example_de_2 || '',
      example_en_2: parsed.example_en_2 || '',
    }
  } catch (err) {
    clearTimeout(timeout)
    console.error('askClaudeForDefinition error:', err)
    return null
  }
}
