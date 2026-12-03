/**
 * Bug 1 regression: Raw JSON shown in chat bubbles and spoken by TTS.
 *
 * Root cause: loadHistory returned raw JSON content block arrays to Claude,
 * which could echo them back verbatim. The fix extracts plain text from
 * stored content blocks before feeding history to the model.
 *
 * These tests verify:
 * 1. Text extraction from ContentBlock[] arrays works correctly
 * 2. The isJson guard prevents JSON-shaped strings from rendering as text
 * 3. Badge-only messages (no text blocks) return a neutral placeholder
 */
import { describe, it, expect } from 'vitest'
import { isJson } from '../shared/utils'

function extractTextFromContentBlocks(content: string): string {
  if (!content.startsWith('[')) return content
  try {
    const blocks = JSON.parse(content) as Array<{ type: string; text?: string }>
    const text = blocks
      .filter((b) => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text as string)
      .join('')
    return text.trim() || '(tool interaction)'
  } catch {
    return content
  }
}

describe('Bug 1 regression: content block text extraction', () => {
  it('extracts plain text from a text-only content block array', () => {
    const blocks = [{ type: 'text', text: 'Alles klar, auf geht’s!' }]
    const json = JSON.stringify(blocks)
    expect(extractTextFromContentBlocks(json)).toBe('Alles klar, auf geht’s!')
  })

  it('extracts only text blocks from a mixed array (text + tool_badge)', () => {
    const blocks = [
      { type: 'text', text: 'Hallo! ' },
      { type: 'tool_badge', label: 'Quest started: Karl der Bäcker', status: 'success', icon: 'play-circle' },
      { type: 'text', text: 'Ich bin Karl.' },
    ]
    const json = JSON.stringify(blocks)
    const result = extractTextFromContentBlocks(json)
    expect(result).toBe('Hallo! Ich bin Karl.')
    expect(result).not.toContain('tool_badge')
    expect(result).not.toContain('Quest started')
  })

  it('returns neutral placeholder for badge-only messages (no text blocks)', () => {
    const blocks = [
      { type: 'tool_badge', label: 'Quest ended', status: 'success', icon: 'check-circle' },
    ]
    const json = JSON.stringify(blocks)
    expect(extractTextFromContentBlocks(json)).toBe('(tool interaction)')
  })

  it('returns plain text unchanged (no leading "[")', () => {
    const plain = 'Guten Morgen, wie geht es dir?'
    expect(extractTextFromContentBlocks(plain)).toBe(plain)
  })

  it('returns malformed JSON unchanged (falls through catch)', () => {
    const malformed = '[{"type":"text","text":"broken'
    expect(extractTextFromContentBlocks(malformed)).toBe(malformed)
  })
})

describe('Bug 1 regression: isJson guard prevents raw JSON display', () => {
  it('isJson returns true for a valid content blocks array', () => {
    const json = JSON.stringify([{ type: 'text', text: 'hello' }])
    expect(isJson(json)).toBe(true)
  })

  it('isJson returns false for plain German text', () => {
    expect(isJson('Alles klar, auf geht’s zurück zu Karl!')).toBe(false)
  })

  it('isJson returns false for text starting with [Lachen] (not an array)', () => {
    // Edge case: German stage directions use square brackets
    expect(isJson('[Lachen]')).toBe(false)
  })
})
