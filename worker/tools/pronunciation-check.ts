/// check_pronunciation — tool that creates a pronunciation check widget in chat.
/// The DO handles the actual Azure scoring when the user submits audio.

import type { ToolRegistration, ToolContext, Env } from './shared'
import { newId, nowSec } from './shared'
import type { PronunciationCheckWidget, WidgetContentBlock } from '../../shared/types/widgets'

const ELEVEN_API_BASE = 'https://api.elevenlabs.io/v1'
const ELEVEN_TTS_MODEL = 'eleven_v4_turbo'
const SPEAK_FALLBACK_VOICE = 'XB0fDUnXU5powFXDhCwa'

/** Generate TTS audio for the reference text as a base64 data URL.
 *  Returns null on any error — the play button is optional. */
async function generateReferenceAudio(
  env: Env,
  text: string,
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
        text,
        model_id: ELEVEN_TTS_MODEL,
        voice_settings: { stability: 0.4, similarity_boost: 0.8 },
      }),
    })
    if (!res.ok) {
      console.warn(`[iris] pronunciation TTS ${res.status} for "${text}"`)
      return null
    }
    const buffer = await res.arrayBuffer()
    const bytes = new Uint8Array(buffer)
    let binary = ''
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i])
    return `data:audio/mpeg;base64,${btoa(binary)}`
  } catch (err) {
    console.warn(`[iris] pronunciation TTS error:`, err)
    return null
  }
}

export const pronunciationCheckTool: ToolRegistration = {
  tool: {
    name: 'check_pronunciation',
    description: `Ask the learner to say a German word or phrase out loud so their pronunciation can be scored. Use this when the user asks to practice pronunciation, asks if they're saying something correctly, or when you notice a pronunciation challenge worth practicing. You choose the reference text: the word the user named, the sentence you just corrected, or something that trains a sound they struggle with. German only. Keep the reference text short — a single word or one short sentence is best. After calling this tool, do NOT say the same thing in text — the widget already shows the reference text and instructions.`,
    input_schema: {
      type: 'object' as const,
      properties: {
        reference_text: {
          type: 'string',
          description:
            'The German word or phrase the learner should say. A single word or short sentence. No punctuation beyond what is natural in German.',
        },
        translation: {
          type: 'string',
          description: 'The English translation shown below the German text.',
        },
      },
      required: ['reference_text', 'translation'],
    },
  },

  async execute(
    input: Record<string, unknown>,
    ctx: ToolContext,
  ): Promise<string> {
    const referenceText = (input.reference_text as string | undefined)?.trim() ?? ''
    const translation = (input.translation as string | undefined)?.trim() ?? ''

    if (!referenceText) return 'Error: reference_text is required'

    const widgetId = newId()
    const ttsAudio = await generateReferenceAudio(ctx.env, referenceText)

    const widget: PronunciationCheckWidget = {
      widget_id: widgetId,
      type: 'pronunciation-check',
      reference_text: referenceText,
      translation,
      ...(ttsAudio ? { tts_audio_b64: ttsAudio } : {}),
      attempts: [],
    }

    // Create the widget_sessions row so the DO can look it up for audio routing.
    const sessionId = widgetId  // use widget_id as session ID for simplicity
    await ctx.env.DB
      .prepare(
        `INSERT INTO pronunciation_check_sessions
         (id, conversation_id, message_id, reference_text, translation, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'in_progress', ?)`,
      )
      .bind(sessionId, ctx.conversationId, ctx.currentAssistantMsgId, referenceText, translation, nowSec())
      .run()

    const contentBlock: WidgetContentBlock = {
      type: 'widget',
      widget_type: 'pronunciation-check',
      widget_id: widgetId,
      payload: widget,
      status: 'active',
    }
    ctx.turnWidgetBlocks.push(contentBlock)

    // Broadcast widget to client so it renders the card in the chat.
    ctx.send({ type: 'widget', widget })

    // Signal the DO to enter pronunciation-check mode for the next audio blob.
    // This message is intercepted by interceptSend and sets DO routing state;
    // it is NOT forwarded to clients.
    ctx.send({
      type: 'pronunciation_check_start',
      widget_id: widgetId,
      session_id: sessionId,
      reference_text: referenceText,
      widget: widget,
    })

    return JSON.stringify({ widget_id: widgetId, status: 'widget_sent' })
  },
}
