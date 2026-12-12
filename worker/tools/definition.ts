import Anthropic from '@anthropic-ai/sdk'
import type {
  DefinitionWidget,
  DefinitionCard,
  DefinitionAnswer,
  WidgetContentBlock,
} from '../../shared/types/widgets'
import { pickVocab, ensureGlossesAndDistractors, newId, nowSec, type ToolContext, type ToolRegistration, type Env } from './shared'

// TTS for speak-mode definition drills.
// Uses the same ElevenLabs model as the conversation; returns a data URL
// so the client can play audio without a separate HTTP round-trip.
const ELEVEN_API_BASE = 'https://api.elevenlabs.io/v1'
const ELEVEN_TTS_MODEL_DEF = 'eleven_v4_turbo'
const SPEAK_FALLBACK_VOICE = 'XB0fDUnXU5powFXDhCwa' // Iris tutor voice

async function generateWordAudioDataUrl(
  env: Env,
  word: string,
  /** ElevenLabs voice_settings.speed (0.7–1.2). Default 1.0 = normal. */
  speed = 1.0,
): Promise<string | null> {
  try {
    const voiceId = env.ELEVENLABS_VOICE_ID || SPEAK_FALLBACK_VOICE
    const url = `${ELEVEN_API_BASE}/text-to-speech/${voiceId}?output_format=mp3_44100_128`
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': env.ELEVENLABS_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: word,
        model_id: ELEVEN_TTS_MODEL_DEF,
        voice_settings: { stability: 0.5, similarity_boost: 0.75, speed },
      }),
    })
    if (!res.ok) {
      console.warn(`[iris] definition TTS ${res.status} for "${word}"`)
      return null
    }
    const buffer = await res.arrayBuffer()
    const bytes = new Uint8Array(buffer)
    // Build base64 without spread operator (safe for large buffers in Workers)
    let binary = ''
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i])
    return `data:audio/mpeg;base64,${btoa(binary)}`
  } catch (err) {
    console.warn(`[iris] definition TTS error for "${word}":`, err)
    return null
  }
}

export const definitionTool: ToolRegistration = {
  tool: {
    name: 'definition',
    description: `Start a definition drill. Shows German words (or speaks them aloud) and asks the user to type the English meaning. Tests active vocabulary recall. Use when the user wants to practice word meanings, test their vocabulary, or work on listening comprehension.`,
    input_schema: {
      type: 'object' as const,
      properties: {
        speak: {
          type: 'boolean',
          description: 'If true, speak the word via TTS (tests listening + meaning). If false (default), show the word as text (tests reading + meaning).'
        },
        count: {
          type: 'integer',
          minimum: 1,
          maximum: 20,
          description: 'Number of words. Default 10.'
        },
        cefr_level: {
          type: 'string',
          enum: ['A1', 'A2', 'B1'],
          description: 'Target CEFR level. Omit to use the user\'s current level.'
        },
      },
      required: [],
    },
  },
  execute: executeDefinition,
}

async function executeDefinition(
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<string> {
  const { env, userId, send, targetLang, conversationId, currentAssistantMsgId } = ctx

  if (!targetLang) return 'Please select a language first.'
  const count = Math.max(1, Math.min(20, Number(input.count) || 10))
  const cefrLevel = (input.cefr_level as string) || undefined
  const speak = Boolean(input.speak)

  // seenOnly=true: only drill words the learner has already been introduced to.
  // The safety valve in pickVocab falls back to unrestricted if no words have
  // been introduced yet (e.g., mid-tutorial), so this never blocks the flow.
  const vocabCards = await pickVocab(env.DB, userId, targetLang.code, count, cefrLevel, true)
  if (vocabCards.length === 0) {
    return `No vocabulary available for ${targetLang.english}. Try a different CEFR level.`
  }

  // Ensure glosses exist
  await ensureGlossesAndDistractors(env, vocabCards, targetLang.code)

  const widgetId = newId()

  // Build all card data first (D1 queries serialized)
  type ServerState = { card_id: string; vocab_id: number; word: string; lemma: string; expected_meaning: string }
  const preCards: Array<{ card: DefinitionCard; state: ServerState }> = []

  for (const vc of vocabCards) {
    const cardId = newId()
    const vocabRow = await env.DB
      .prepare("SELECT id, gloss_en FROM vocab_items WHERE lemma = ? AND language = ? AND source = 'goethe' LIMIT 1")
      .bind(vc.lemma, targetLang.code)
      .first<{ id: number; gloss_en: string | null }>()

    if (!vocabRow?.gloss_en) continue
    const word = vc.article ? `${vc.article} ${vc.lemma}` : vc.lemma

    preCards.push({
      card: { card_id: cardId, word },
      state: {
        card_id: cardId,
        vocab_id: vocabRow.id ?? -1,
        word,
        lemma: vc.lemma,
        expected_meaning: vocabRow.gloss_en,
      },
    })
  }

  if (preCards.length === 0) {
    return 'No vocabulary with glosses available. Please try again.'
  }

  // Generate TTS in parallel when speak=true; fall back gracefully on error
  if (speak && preCards.length > 0) {
    const ttsSpeed = ctx.ttsSpeed ?? 1.0
    const audioUrls = await Promise.all(
      preCards.map((pc) => generateWordAudioDataUrl(env, pc.card.word, ttsSpeed))
    )
    for (let i = 0; i < preCards.length; i++) {
      if (audioUrls[i]) preCards[i].card.audio_url = audioUrls[i]!
    }
  }

  const cards = preCards.map((pc) => pc.card)
  const serverState = preCards.map((pc) => pc.state)
  const cefrLevelActual = vocabCards[0]?.cefr_level || 'A1'

  const widget: DefinitionWidget = {
    type: 'definition',
    widget_id: widgetId,
    cards,
    cefr_level: cefrLevelActual,
    speak,
  }

  send({ type: 'widget', widget })

  const widgetBlock: WidgetContentBlock = {
    type: 'widget',
    widget_type: 'definition',
    widget_id: widgetId,
    payload: widget,
    status: 'active',
  }
  ctx.turnWidgetBlocks.push(widgetBlock)

  const t = nowSec()
  const content = JSON.stringify({
    type: 'definition',
    cefr_level: cefrLevelActual,
    cards,
    server_state: serverState,
    speak,
  })
  await env.DB.prepare(
    `INSERT INTO widget_sessions
     (id, conversation_id, message_id, type, content, status, position, current_item, created_at)
     VALUES (?, ?, ?, 'definition', ?, 'in_progress', ?, 0, ?)`
  ).bind(widgetId, conversationId, currentAssistantMsgId, content, t, t).run()

  return `Definition widget started — ${cards.length} words ready.`
}

// gradeDefinitions is exported for use in the widget_answer handler (Step D).
export async function gradeDefinitions(
  env: Env,
  serverState: Array<{ card_id: string; word: string; expected_meaning: string }>,
  answers: DefinitionAnswer[],
): Promise<Array<{ card_id: string; correct: boolean; feedback: string }>> {
  const answerMap = new Map(answers.map((a) => [a.card_id, a.answer.trim()]))

  const cardsForGrading = serverState.map((s) => ({
    card_id: s.card_id,
    word: s.word,
    expected: s.expected_meaning,
    user_answer: answerMap.get(s.card_id) ?? '',
  }))

  const cardLines = cardsForGrading
    .map((c) => `- card_id: ${c.card_id}, word: "${c.word}", expected: "${c.expected}", user_answer: "${c.user_answer}"`)
    .join('\n')

  const gradingClient = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })

  try {
    const response = await gradingClient.messages.create({
      model: 'claude-haiku-4-5',
      max_tokens: 4096,
      messages: [
        {
          role: 'user',
          content: `Grade these German vocabulary answers. For each card, the user was asked to provide the English meaning of a German word.

Accept as correct:
- Exact matches
- Synonyms (e.g., "departure" ≈ "leaving")
- Paraphrases (e.g., "the act of departing")
- Partial answers if they capture the core meaning

Reject as incorrect:
- Completely unrelated words
- Wrong part of speech (e.g., verb for a noun) unless contextually acceptable

Return JSON array: [{ card_id: string, correct: boolean, feedback: string }]
Feedback should be 1 sentence max, friendly tone.

Cards:
${cardLines}

Output JSON only, no markdown.`,
        },
      ],
    })

    const text = response.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as Anthropic.TextBlock).text)
      .join('')

    // Parse JSON from Claude's response
    const json = JSON.parse(text) as Array<{ card_id: string; correct: boolean; feedback: string }>
    return json
  } catch (err) {
    console.error('[iris] Grading failed:', err)
    // Lenient fallback: non-empty answers are correct
    return cardsForGrading.map((c) => ({
      card_id: c.card_id,
      correct: c.user_answer.length > 0,
      feedback: 'Grading unavailable, scored leniently',
    }))
  }
}
