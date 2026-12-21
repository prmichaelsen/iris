/**
 * iris-gemini-live helpers: what is sent to Gemini at setup (tutor prompt,
 * voices, tools), how audio and server messages are converted, and what a
 * usage block costs.
 */
import { describe, it, expect } from 'vitest'
import {
  buildSetupMessage, toGeminiSchema, toGeminiFunctionDeclarations, geminiVoiceFor, GEMINI_VOICES,
  pcmToWav, PcmBatcher, parseServerMessage, historyToGeminiTurns, estimateUsageUsd,
  bytesToBase64, base64ToBytes,
} from '../worker/gemini-live'
import { getTools, FEATURE_GATED_TOOLS } from '../worker/tools'
import { GEMINI_EXCLUDED_TOOLS } from '../worker/gemini-live-tools'
import { getCharacter } from '../worker/characters'

const GERMAN = { code: 'deu', name: 'Deutsch', english: 'German' }
const allFeatures = new Set(Object.values(FEATURE_GATED_TOOLS))

describe('Gemini setup message', () => {
  it('carries the tutor system prompt, the voice, transcription and the tools', () => {
    const tools = getTools(GERMAN, allFeatures).filter((t) => !GEMINI_EXCLUDED_TOOLS.has(t.name))
    const { setup } = buildSetupMessage({ model: 'gemini-3.8-live', systemPrompt: 'You are Iris, a German tutor.', tools, voiceName: 'Aoede' }) as { setup: Record<string, any> }
    expect(setup.model).toBe('models/gemini-3.8-live')
    expect(setup.systemInstruction.parts[0].text).toContain('You are Iris')
    expect(setup.generationConfig.responseModalities).toEqual(['AUDIO'])
    expect(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe('Aoede')
    expect(setup.inputAudioTranscription).toEqual({})
    expect(setup.outputAudioTranscription).toEqual({})
    const names = setup.tools[0].functionDeclarations.map((d: { name: string }) => d.name)
    for (const t of tools) expect(names).toContain(t.name)
    expect(names).toContain('quests')
    expect(names).toContain('show_scene')
    expect(names).not.toContain('check_pronunciation')
  })

  it('has a Gemini voice for each of Karl, Jule, Mila and Iris, and a different one for each', () => {
    const ids = ['iris', 'char_karl_baker', 'char_jule_lighting_tech', 'mila']
    for (const id of ids) expect(getCharacter(id)).toBeTruthy()
    const voices = ids.map(geminiVoiceFor)
    expect(new Set(voices).size).toBe(4)
    expect(Object.keys(GEMINI_VOICES).sort()).toEqual([...ids].sort())
    expect(geminiVoiceFor('unknown-character')).toBe(GEMINI_VOICES.iris)
  })
})

describe('tool schema conversion', () => {
  it('drops keys Gemini refuses and keeps the shape', () => {
    const s = toGeminiSchema({
      type: 'object', additionalProperties: false, $schema: 'x',
      properties: {
        a: { type: 'string', enum: ['x', 'y'], default: 'x' },
        b: { type: ['integer', 'null'] },
        c: { anyOf: [{ type: 'null' }, { type: 'array', items: { type: 'string' } }] },
      },
      required: ['a'],
    }) as Record<string, any>
    expect(s.additionalProperties).toBeUndefined()
    expect(s.$schema).toBeUndefined()
    expect(s.properties.a).toEqual({ type: 'string', enum: ['x', 'y'] })
    expect(s.properties.b).toEqual({ type: 'integer', nullable: true })
    expect(s.properties.c).toEqual({ type: 'array', items: { type: 'string' } })
    expect(s.required).toEqual(['a'])
  })

  it('every Iris tool converts to a declaration with no unsupported keys', () => {
    const tools = getTools(GERMAN, allFeatures)
    const decls = toGeminiFunctionDeclarations(tools)
    expect(decls.length).toBe(tools.length)
    const text = JSON.stringify(decls)
    expect(text).not.toContain('additionalProperties')
    expect(text).not.toContain('"$schema"')
    for (const d of decls) {
      if (d.parameters) expect(Object.keys(d.parameters.properties as object).length).toBeGreaterThan(0)
    }
  })
})

describe('audio', () => {
  it('wraps PCM in a 24 kHz mono 16-bit WAV header', () => {
    const wav = pcmToWav(new Uint8Array(480))
    const v = new DataView(wav.buffer)
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF')
    expect(String.fromCharCode(...wav.subarray(8, 12))).toBe('WAVE')
    expect(v.getUint32(24, true)).toBe(24000)
    expect(v.getUint16(22, true)).toBe(1)
    expect(v.getUint16(34, true)).toBe(16)
    expect(v.getUint32(40, true)).toBe(480)
    expect(wav.length).toBe(44 + 480)
  })

  it('base64 round trips big buffers', () => {
    const b = new Uint8Array(100_000).map((_, i) => i % 251)
    expect(base64ToBytes(bytesToBase64(b))).toEqual(b)
  })

  it('PcmBatcher sends a small first chunk, bigger ones after, and never splits a sample', () => {
    const out: number[] = []
    const b = new PcmBatcher((wav) => out.push(wav.length - 44), 4800, 14400)
    b.push(new Uint8Array(3000))
    expect(out).toEqual([])
    b.push(new Uint8Array(2001)) // 5001 >= 4800, odd byte stays behind
    expect(out).toEqual([5000])
    b.push(new Uint8Array(15000))
    expect(out.length).toBe(2)
    b.flush()
    expect(out.reduce((a, n) => a + n, 0) % 2).toBe(0)
  })
})

describe('server messages', () => {
  it('turns one message into ordered events', () => {
    const evs = parseServerMessage({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: bytesToBase64(new Uint8Array([1, 2, 3, 4])) } }] },
        inputTranscription: { text: 'Hallo' },
        outputTranscription: { text: 'Hi' },
        turnComplete: true,
      },
    })
    expect(evs.map((e) => e.kind)).toEqual(['audio', 'inputText', 'outputText', 'turnComplete'])
  })

  it('reads tool calls with ids and args, interruptions and goAway', () => {
    const evs = parseServerMessage({ toolCall: { functionCalls: [{ id: 'f1', name: 'quests', args: { action: 'activate' } }, { name: 'x' }] } })
    expect(evs[0]).toMatchObject({ kind: 'toolCall' })
    const calls = (evs[0] as { calls: { id: string; name: string; args: object }[] }).calls
    expect(calls[0]).toEqual({ id: 'f1', name: 'quests', args: { action: 'activate' } })
    expect(calls[1].id).toBeTruthy()
    expect(parseServerMessage({ serverContent: { interrupted: true } }).map((e) => e.kind)).toEqual(['interrupted'])
    expect(parseServerMessage({ goAway: { timeLeft: '50s' } })).toEqual([{ kind: 'goAway', timeLeft: '50s' }])
    expect(parseServerMessage({ setupComplete: {} })).toEqual([{ kind: 'setupComplete' }])
  })
})

describe('context replay', () => {
  it('keeps text turns, merges same-role runs and starts with the user', () => {
    const turns = historyToGeminiTurns([
      { role: 'assistant', content: 'Willkommen' },
      { role: 'user', content: 'Hallo' },
      { role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'x', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'Wie geht' }, { type: 'text', text: "'s?" }] },
      { role: 'assistant', content: 'Gut?' },
    ])
    expect(turns).toEqual([
      { role: 'user', parts: [{ text: 'Hallo' }] },
      { role: 'model', parts: [{ text: "Wie geht's?\nGut?" }] },
    ])
  })
})

describe('spend estimate', () => {
  it('matches reflect\'s measured price for gemini-3.8-live (high reading)', () => {
    // 10,000 audio-in + 5,000 text-in prompt tokens, 2,000 audio-out + 500 text-out.
    const usd = estimateUsageUsd({
      promptTokenCount: 15000, responseTokenCount: 2500,
      promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 10000 }, { modality: 'TEXT', tokenCount: 5000 }],
      responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 2000 }, { modality: 'TEXT', tokenCount: 500 }],
    })
    expect(usd).toBeCloseTo((10000 * 3 + 5000 * 0.75 + 2000 * 12 + 500 * 4.5) / 1e6, 8)
  })

  it('prices tokens with no modality detail as audio', () => {
    expect(estimateUsageUsd({ promptTokenCount: 1000, responseTokenCount: 1000 })).toBeCloseTo((1000 * 3 + 1000 * 12) / 1e6, 8)
  })
})
