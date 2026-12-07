import { describe, it, expect } from 'vitest'
import {
  stripLeadingCharLabel,
  stripInlineMarkdown,
} from '../../worker/char-label-strip'

// ---- stripLeadingCharLabel ----

describe('stripLeadingCharLabel', () => {
  it('strips a well-formed label', () => {
    expect(stripLeadingCharLabel('[Karl der Bäcker:] Hallo!')).toBe('Hallo!')
  })
  it('strips a short label', () => {
    expect(stripLeadingCharLabel('[Mila:] Guten Tag')).toBe('Guten Tag')
  })
  it('strips all repeated leading labels', () => {
    expect(stripLeadingCharLabel('[Karl:] [Karl:] text')).toBe('text')
  })
  it('leaves non-label text alone', () => {
    expect(stripLeadingCharLabel('Hallo! Wie geht es?')).toBe('Hallo! Wie geht es?')
  })
  it('leaves text with label too far from start alone', () => {
    const longName = '[' + 'A'.repeat(51) + ':] text'
    expect(stripLeadingCharLabel(longName)).toBe(longName)
  })
  it('leaves empty string alone', () => {
    expect(stripLeadingCharLabel('')).toBe('')
  })
})

// ---- stripInlineMarkdown ----

describe('stripInlineMarkdown', () => {
  it('strips bold markers', () => {
    expect(stripInlineMarkdown('**NÄCHSTER!**')).toBe('NÄCHSTER!')
  })
  it('strips italic markers', () => {
    expect(stripInlineMarkdown('*hello*')).toBe('hello')
  })
  it('leaves normal text alone', () => {
    expect(stripInlineMarkdown('Hallo Welt!')).toBe('Hallo Welt!')
  })
  it('strips stray asterisks not in pairs', () => {
    expect(stripInlineMarkdown('loose * asterisk')).toBe('loose  asterisk')
  })
  it('handles mixed bold and italic', () => {
    expect(stripInlineMarkdown('**bold** and *italic*')).toBe(
      'bold and italic',
    )
  })
  it('strips from middle of a sentence', () => {
    expect(stripInlineMarkdown('Some text **NEXT!** more text')).toBe(
      'Some text NEXT! more text',
    )
  })
})
