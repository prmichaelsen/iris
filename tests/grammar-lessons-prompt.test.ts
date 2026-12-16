import { describe, it, expect } from 'vitest'
import { buildSystemPromptAsync } from '../worker/system-prompt'

// Regression: the DO passes German as code 'deu' (ISO 639-3). The grammar
// path block must inject for 'deu', and only when iris-grammar-lessons is T1.

function stubDb(rows: Array<Record<string, unknown>>): D1Database {
  const stmt = {
    bind: () => stmt,
    all: async () => ({ results: rows }),
    first: async () => null,
    run: async () => ({}),
  }
  return { prepare: () => stmt } as unknown as D1Database
}

const GERMAN = { code: 'deu', name: 'Deutsch', english: 'German' }
const rows = [
  { slug: 'v2-word-order', title_en: 'V2 Word Order and Questions', sort_order: 4, status: null },
]

async function build(enabled: boolean, lang = GERMAN) {
  return buildSystemPromptAsync(
    lang, [], undefined, stubDb(rows), 'u1', 'iris', undefined, 'berlin',
    '', '', false, enabled,
  )
}

describe('grammar lessons block in the system prompt', () => {
  it('injects for German code deu when the weblab is on', async () => {
    const p = await build(true)
    expect(p).toContain('Grammar lessons (use the start_grammar_lesson tool)')
    expect(p).toContain('4. v2-word-order — V2 Word Order and Questions — not yet taken')
  })

  it('is absent when the weblab is off', async () => {
    const p = await build(false)
    expect(p).not.toContain('Grammar lessons (use the start_grammar_lesson tool)')
  })

  it('is absent for a non-German target language', async () => {
    const p = await build(true, { code: 'spa', name: 'Español', english: 'Spanish' })
    expect(p).not.toContain('Grammar lessons (use the start_grammar_lesson tool)')
  })
})
