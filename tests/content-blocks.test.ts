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
    const blocks = [{ type: 'text', text: "Alles klar, auf geht's!" }]
    const json = JSON.stringify(blocks)
    expect(extractTextFromContentBlocks(json)).toBe("Alles klar, auf geht's!")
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
    expect(isJson("Alles klar, auf geht's zurück zu Karl!")).toBe(false)
  })

  it('isJson returns false for text starting with [Lachen] (not an array)', () => {
    // Edge case: German stage directions use square brackets
    expect(isJson('[Lachen]')).toBe(false)
  })
})

/**
 * Hallucination sanitizer: assistant messages with known narration patterns
 * ("nochmal aktiviert", "wechsle zu Karl", quiz start claims) are detected
 * and neutralized so the model doesn't imitate them from conversation history.
 */
const HALLUCINATION_PATTERNS = [
  // Quest/character switch narration
  /nochmal\s+aktiviert/i,
  /\bwechs\w*\s+(jetzt\s+)?zu\s+karl/i,
  /\bwechs\w*\s+(jetzt\s+)?zu\s+mila/i,
  /jetzt\s+(spreche?\s+ich\s+als|bin\s+ich)\s+karl/i,
  /jetzt\s+(spreche?\s+ich\s+als|bin\s+ich)\s+mila/i,
  /switching\s+(into|to)\s+karl/i,
  /switching\s+(into|to)\s+mila/i,
  /karl\s+ist\s+(jetzt\s+)?bereit/i,
  /als\s+karl\s+(spreche|antwort)/i,
  // Quiz narration without tool call
  /\bsiehst\s+du\s+es\s+jetzt\b/i,
  /\banzeigeproblem\b/i,
  /\bapp\s+kurz\s+zu\s+schlie[sß]en\b/i,
  /\bneu\s+zu\s+[öo]ffnen\b/i,
  /\bich\s+hab(?:e\s+es|[']\s*s)\s+gestartet\b/i,
  /quiz\s+(wurde\s+)?(schon\s+)?gestartet/i,
  /\b(nochmals?|nochmal)\s+gestartet\b/i,
  /\bdisplay\s+(problem|issue)\b/i,
  /\breload\s+(the\s+)?app\b/i,
  /\brestart\s+(the\s+)?app\b/i,
]

function hasHallucinationPattern(text: string): boolean {
  return HALLUCINATION_PATTERNS.some((re) => re.test(text))
}

describe('Hallucination sanitizer: detecting old narration errors', () => {
  it('detects "nochmal aktiviert"', () => {
    expect(hasHallucinationPattern('Alles klar, nochmal aktiviert!')).toBe(true)
  })

  it('detects "wechsle zu Karl"', () => {
    expect(hasHallucinationPattern('Ich wechsle jetzt zu Karl!')).toBe(true)
  })

  it('detects "switching to Karl"', () => {
    expect(hasHallucinationPattern('OK, switching to Karl now.')).toBe(true)
  })

  it('detects "Karl ist bereit"', () => {
    expect(hasHallucinationPattern('Karl ist jetzt bereit.')).toBe(true)
  })

  it('does NOT flag normal German text', () => {
    expect(hasHallucinationPattern('Das ist sehr gut! Wie geht es dir?')).toBe(false)
  })

  it('does NOT flag Karl speaking in character (no narration phrase)', () => {
    expect(hasHallucinationPattern('Willkommen in meiner Bäckerei! Was möchtest du?')).toBe(false)
  })

  it('does NOT flag mentions of Karl in user questions', () => {
    expect(hasHallucinationPattern('Kann ich mit Karl sprechen?')).toBe(false)
  })
})

describe('Hallucination sanitizer: quiz narration patterns', () => {
  it('detects "Siehst du es jetzt?" (quiz display claim)', () => {
    expect(hasHallucinationPattern('Siehst du es jetzt? Das Quiz sollte oben sehen.')).toBe(true)
  })

  it('detects "Anzeigeproblem" (display problem narrative)', () => {
    expect(hasHallucinationPattern('Es gab ein Anzeigeproblem, schließ die App kurz.')).toBe(true)
  })

  it('detects "App kurz zu schließen"', () => {
    expect(hasHallucinationPattern('Versuche die App kurz zu schließen und neu zu öffnen.')).toBe(true)
  })

  it('detects "neu zu öffnen" (reopen claim)', () => {
    expect(hasHallucinationPattern('Bitte die App neu zu öffnen.')).toBe(true)
  })

  it('detects "Ich hab\'s gestartet" (quiz started claim)', () => {
    expect(hasHallucinationPattern("Ich hab's gestartet! Siehst du das Quiz?")).toBe(true)
  })

  it('detects "Ich habe es gestartet" variant', () => {
    expect(hasHallucinationPattern('Ich habe es gestartet, schau mal oben.')).toBe(true)
  })

  it('detects "Quiz gestartet" phrase', () => {
    expect(hasHallucinationPattern('Das Quiz wurde gestartet, prüf mal die App.')).toBe(true)
  })

  it('detects "nochmal gestartet"', () => {
    expect(hasHallucinationPattern('Ich habe das Quiz nochmal gestartet.')).toBe(true)
  })

  it('detects "display problem" (English variant)', () => {
    expect(hasHallucinationPattern("There seems to be a display problem.")).toBe(true)
  })

  it('detects "reload the app"', () => {
    expect(hasHallucinationPattern('Please reload the app and try again.')).toBe(true)
  })

  it('detects "restart the app"', () => {
    expect(hasHallucinationPattern('Try to restart the app.')).toBe(true)
  })

  it('does NOT flag "Sure! Let me put together a quiz..." (correct pre-quiz line)', () => {
    expect(hasHallucinationPattern('Sure! Let me put together a quiz for you.')).toBe(false)
  })

  it('does NOT flag normal quiz discussion', () => {
    expect(hasHallucinationPattern('Das Quiz hat 5 Fragen über Bäckerei-Vokabular.')).toBe(false)
  })
})

/**
 * Tool-call badge block layout: each badge segment must be its own entry
 * in the segments array, separated from adjacent text segments. This
 * is the data contract that drives the "badge on its own line" rendering —
 * the renderer wraps each 'badge' segment in a block <div> so it
 * appears between text segments, not smashed inline with them.
 */
type TurnSegment =
  | { kind: 'text'; text: string }
  | { kind: 'badge'; label: string; status: 'success' | 'error'; icon: string }

function segmentsFromContentBlocks(blocks: Array<{ type: string; text?: string; label?: string; status?: string; icon?: string }>): TurnSegment[] | undefined {
  const hasBadge = blocks.some((b) => b.type === 'tool_badge')
  if (!hasBadge) return undefined
  const segs: TurnSegment[] = []
  for (const b of blocks) {
    if (b.type === 'text' && typeof b.text === 'string') {
      segs.push({ kind: 'text', text: b.text })
    } else if (b.type === 'tool_badge') {
      segs.push({ kind: 'badge', label: b.label ?? '', status: (b.status ?? 'success') as 'success' | 'error', icon: b.icon ?? '' })
    }
  }
  return segs.length > 0 ? segs : undefined
}

describe('Tool-call badge block layout: segmentsFromContentBlocks', () => {
  it('returns undefined when there are no tool_badge blocks (plain text needs no segments)', () => {
    const blocks = [{ type: 'text', text: 'Hallo!' }]
    expect(segmentsFromContentBlocks(blocks)).toBeUndefined()
  })

  it('places badge as its own segment between text segments', () => {
    const blocks = [
      { type: 'text', text: 'So, du bist wieder bei mir. ' },
      { type: 'tool_badge', label: 'Quest ended', status: 'success', icon: 'check-circle' },
      { type: 'text', text: ' Wie war es?' },
    ]
    const segs = segmentsFromContentBlocks(blocks)!
    expect(segs).toHaveLength(3)
    expect(segs[0]).toEqual({ kind: 'text', text: 'So, du bist wieder bei mir. ' })
    expect(segs[1]).toEqual({ kind: 'badge', label: 'Quest ended', status: 'success', icon: 'check-circle' })
    expect(segs[2]).toEqual({ kind: 'text', text: ' Wie war es?' })
  })

  it('badge segment exists independently — not merged into adjacent text', () => {
    const blocks = [
      { type: 'tool_badge', label: 'Quest started', status: 'success', icon: 'play-circle' },
      { type: 'text', text: 'Ich bin Karl der Bäcker.' },
    ]
    const segs = segmentsFromContentBlocks(blocks)!
    // Badge is index 0, text is index 1 — not concatenated
    expect(segs[0].kind).toBe('badge')
    expect(segs[1].kind).toBe('text')
    if (segs[1].kind === 'text') {
      expect(segs[1].text).not.toContain('Quest started')
    }
  })

  it('badge-only blocks produce a single badge segment', () => {
    const blocks = [
      { type: 'tool_badge', label: 'XP earned: 10', status: 'success', icon: 'star' },
    ]
    const segs = segmentsFromContentBlocks(blocks)!
    expect(segs).toHaveLength(1)
    expect(segs[0].kind).toBe('badge')
  })
})
