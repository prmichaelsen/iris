import { describe, it, expect } from 'vitest'
import {
  IrisProviderError,
  classifyElevenLabsStatus,
  classifyAnthropicError,
  friendlyMessage,
  SUPPORT_EMAIL,
} from '../worker/provider-errors'

describe('classifyElevenLabsStatus', () => {
  it('classifies 401 as billing', () => {
    expect(classifyElevenLabsStatus(401, '')).toBe('billing')
  })

  it('classifies 402 as billing', () => {
    expect(classifyElevenLabsStatus(402, '')).toBe('billing')
  })

  it('classifies quota_exceeded body as billing', () => {
    expect(
      classifyElevenLabsStatus(422, '{"detail":{"status":"quota_exceeded"}}'),
    ).toBe('billing')
  })

  it('classifies insufficient_credits body as billing', () => {
    expect(
      classifyElevenLabsStatus(429, '{"detail":"insufficient_credits"}'),
    ).toBe('billing')
  })

  it('classifies max_character_limit_exceeded as billing', () => {
    expect(
      classifyElevenLabsStatus(422, 'max_character_limit_exceeded error'),
    ).toBe('billing')
  })

  it('classifies monthly_character_limit_exceeded as billing', () => {
    expect(
      classifyElevenLabsStatus(422, 'monthly_character_limit_exceeded'),
    ).toBe('billing')
  })

  it('classifies 429 without billing body as temporary', () => {
    expect(classifyElevenLabsStatus(429, 'rate limit exceeded')).toBe(
      'temporary',
    )
  })

  it('classifies 500 as temporary', () => {
    expect(classifyElevenLabsStatus(500, 'internal server error')).toBe(
      'temporary',
    )
  })

  it('classifies 503 as temporary', () => {
    expect(classifyElevenLabsStatus(503, '')).toBe('temporary')
  })
})

describe('classifyAnthropicError', () => {
  it('classifies 401 status as billing', () => {
    const err = Object.assign(new Error('auth error'), { status: 401 })
    expect(classifyAnthropicError(err)).toBe('billing')
  })

  it('classifies 403 status as billing', () => {
    const err = Object.assign(new Error('permission denied'), { status: 403 })
    expect(classifyAnthropicError(err)).toBe('billing')
  })

  it('classifies "credit" in message as billing', () => {
    expect(classifyAnthropicError(new Error('insufficient credit balance'))).toBe(
      'billing',
    )
  })

  it('classifies "billing" in message as billing', () => {
    expect(classifyAnthropicError(new Error('billing error'))).toBe('billing')
  })

  it('classifies "invalid api key" in message as billing', () => {
    expect(classifyAnthropicError(new Error('invalid api key provided'))).toBe(
      'billing',
    )
  })

  it('classifies "invalid x-api-key" in message as billing', () => {
    expect(
      classifyAnthropicError(new Error('invalid x-api-key: check your key')),
    ).toBe('billing')
  })

  it('classifies 429 status as temporary', () => {
    const err = Object.assign(new Error('rate limit'), { status: 429 })
    expect(classifyAnthropicError(err)).toBe('temporary')
  })

  it('classifies 529 status as temporary', () => {
    const err = Object.assign(new Error('overloaded'), { status: 529 })
    expect(classifyAnthropicError(err)).toBe('temporary')
  })

  it('classifies generic Error as temporary', () => {
    expect(classifyAnthropicError(new Error('something went wrong'))).toBe(
      'temporary',
    )
  })

  it('classifies non-Error as temporary', () => {
    expect(classifyAnthropicError('oops')).toBe('temporary')
    expect(classifyAnthropicError(null)).toBe('temporary')
  })
})

describe('friendlyMessage', () => {
  it('never contains raw status codes or JSON brackets', () => {
    for (const source of ['tts', 'stt', 'ai'] as const) {
      for (const kind of ['billing', 'temporary'] as const) {
        const msg = friendlyMessage(kind, source)
        expect(msg).not.toMatch(/^\d{3}/)   // no leading HTTP status
        expect(msg).not.toContain('{')       // no JSON
        expect(msg).not.toContain('quota_exceeded')
      }
    }
  })

  it('includes support email for billing errors', () => {
    expect(friendlyMessage('billing', 'tts')).toContain(SUPPORT_EMAIL)
    expect(friendlyMessage('billing', 'stt')).toContain(SUPPORT_EMAIL)
    expect(friendlyMessage('billing', 'ai')).toContain(SUPPORT_EMAIL)
  })

  it('does NOT include support email for temporary errors', () => {
    expect(friendlyMessage('temporary', 'tts')).not.toContain(SUPPORT_EMAIL)
    expect(friendlyMessage('temporary', 'stt')).not.toContain(SUPPORT_EMAIL)
    expect(friendlyMessage('temporary', 'ai')).not.toContain(SUPPORT_EMAIL)
  })

  it('tts messages mention that the reply is shown', () => {
    expect(friendlyMessage('billing', 'tts')).toMatch(/reply is shown/i)
    expect(friendlyMessage('temporary', 'tts')).toMatch(/reply is shown/i)
  })

  it('non-tts messages do NOT say the reply is shown', () => {
    expect(friendlyMessage('billing', 'ai')).not.toMatch(/reply is shown/i)
    expect(friendlyMessage('temporary', 'stt')).not.toMatch(/reply is shown/i)
  })

  it('all messages are bilingual (contain German text)', () => {
    // German indicator: contains "Iris" in a German context
    for (const source of ['tts', 'stt', 'ai'] as const) {
      for (const kind of ['billing', 'temporary'] as const) {
        const msg = friendlyMessage(kind, source)
        // All messages contain \n\n separating EN and DE paragraphs
        expect(msg).toContain('\n\n')
        // German paragraphs contain recognisable German words
        const [, de] = msg.split('\n\n')
        expect(de).toBeTruthy()
        expect(de).toMatch(/Iris|Bitte|nicht|verfügbar|Probleme/)
      }
    }
  })
})

describe('IrisProviderError', () => {
  it('preserves the raw message for server logging', () => {
    const raw = 'TTS 402: {"detail":{"status":"quota_exceeded"}}'
    const err = new IrisProviderError('billing', 'tts', raw)
    expect(err.message).toBe(raw)
    expect(err.kind).toBe('billing')
    expect(err.source).toBe('tts')
    expect(err.name).toBe('IrisProviderError')
    expect(err instanceof Error).toBe(true)
  })
})
