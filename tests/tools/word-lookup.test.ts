import { describe, it, expect } from 'vitest'
import { normalizeWord, computeDisplayLemma } from '../../worker/word-lookup'

// ---- normalizeWord ----

describe('normalizeWord', () => {
  it('lowercases input', () => {
    expect(normalizeWord('Feierabend')).toBe('feierabend')
  })
  it('trims whitespace', () => {
    expect(normalizeWord('  hallo  ')).toBe('hallo')
  })
  it('strips punctuation', () => {
    expect(normalizeWord('schön,')).toBe('schön')
  })
  it('returns empty string for punctuation-only input', () => {
    expect(normalizeWord('...')).toBe('')
  })
})

// ---- computeDisplayLemma ----

describe('computeDisplayLemma — German nouns', () => {
  it('capitalises Feierabend (noun, article=der)', () => {
    expect(computeDisplayLemma('feierabend', 'de', 'der', 'feierabend')).toBe('Feierabend')
  })
  it('capitalises even when Claude returned lowercase', () => {
    expect(computeDisplayLemma('tisch', 'de', 'der', 'tisch')).toBe('Tisch')
  })
  it('capitalises when Claude returned correctly-cased lemma', () => {
    // Claude returned 'Tisch'; we still compute from cacheKey — same result
    expect(computeDisplayLemma('tisch', 'de', 'der', 'Tisch')).toBe('Tisch')
  })
  it('capitalises die-article nouns', () => {
    expect(computeDisplayLemma('sprache', 'de', 'die', 'sprache')).toBe('Sprache')
  })
  it('capitalises das-article nouns', () => {
    expect(computeDisplayLemma('haus', 'de', 'das', 'haus')).toBe('Haus')
  })
  it('leaves single-character nouns capitalised correctly', () => {
    expect(computeDisplayLemma('o', 'de', 'der', 'o')).toBe('O')
  })
})

describe('computeDisplayLemma — German nouns (deu lang code)', () => {
  it('capitalises Feierabend when lang=deu (the client-sent code)', () => {
    // Client sends "deu" (ISO 639-3); migration 0054 backfill only covered
    // target_lang_code="de", so "deu" rows were never backfilled.
    expect(computeDisplayLemma('feierabend', 'deu', 'der', 'feierabend')).toBe('Feierabend')
  })
  it('capitalises nouns for deu same as de', () => {
    expect(computeDisplayLemma('tisch', 'deu', 'der', 'tisch')).toBe('Tisch')
  })
})

describe('computeDisplayLemma — German non-nouns (no article)', () => {
  it('returns null when lemma equals cacheKey (lowercase verb)', () => {
    expect(computeDisplayLemma('gehen', 'de', null, 'gehen')).toBeNull()
  })
  it('returns defLemma when Claude returned a differently-cased form', () => {
    // Hypothetical: Claude returned 'gehen' but input was different token
    expect(computeDisplayLemma('geht', 'de', null, 'gehen')).toBe('gehen')
  })
})

describe('computeDisplayLemma — non-German', () => {
  it('returns null when lemma equals cacheKey (English noun)', () => {
    expect(computeDisplayLemma('table', 'en', null, 'table')).toBeNull()
  })
  it('returns defLemma when different from cacheKey', () => {
    // E.g. Claude normalised an irregular form
    expect(computeDisplayLemma('tables', 'en', null, 'table')).toBe('table')
  })
  it('does NOT capitalise English nouns even with an article analogue', () => {
    // article field is nullable in non-German; hypothetically set
    expect(computeDisplayLemma('city', 'en', 'the', 'city')).toBeNull()
  })
})

describe('computeDisplayLemma — edge cases', () => {
  it('returns null for empty cacheKey on German noun (guard)', () => {
    // length guard: cacheKey.length > 0 must hold
    expect(computeDisplayLemma('', 'de', 'der', '')).toBeNull()
  })
})
