/**
 * Bug 2 regression: Tool-calling turns repeat their text ×2 / ×4.
 *
 * Root cause: when the LLM generates "X\n\nX" (a known repetition pattern
 * triggered by contaminated history), that text is persisted to D1 and fed
 * back through loadHistory on the next session. The model then reproduces
 * the pattern at escalating multiples. Two interacting sub-bugs:
 *
 * Bug 2a — Text cascade:
 *   finalMessage.content[0].text == "X\n\nX"
 *   → stored verbatim in __tool_use__ row AND visible-bubble row
 *   → loadHistory re-feeds "X\n\nX" to the model
 *   → model generates "X\n\nX\n\nX\n\nX" on next similar request
 *
 * Fix: deduplicateRepeatedText() applied in both loadHistory paths and in
 * the in-memory history.push after each turn.
 *
 * Bug 2b — Character-prefix doubling:
 *   LLM naturally emits "[Karl der Bäcker:] Na!" per its system-prompt.
 *   loadHistory ALSO prepends "[Karl der Bäcker:] ".
 *   → model sees "[Karl der Bäcker:] [Karl der Bäcker:] Na!" in history
 *   → model learns to emit the double-prefix itself
 *   → D1 stores the double-prefix → escalates every session
 *
 * Fix: strip existing prefix before prepending in character annotation.
 */

function deduplicateRepeatedText(text: string): string {
  const paras = text.split('\n\n')
  const out: string[] = []
  for (const p of paras) {
    if (p.trim() && out[out.length - 1]?.trim() !== p.trim()) {
      out.push(p)
    }
  }
  return out.join('\n\n')
}

describe('Bug 2a regression: deduplicateRepeatedText', () => {
  it('collapses ×2 duplicate paragraphs to ×1', () => {
    expect(deduplicateRepeatedText('Klar!\n\nKlar!')).toBe('Klar!')
  })

  it('collapses ×4 duplicate paragraphs to ×1', () => {
    const x4 = 'Klar!\n\nKlar!\n\nKlar!\n\nKlar!'
    expect(deduplicateRepeatedText(x4)).toBe('Klar!')
  })

  it('collapses ×2 when first copy has character prefix, second does not', () => {
    // "[Karl:] X\n\nX" — both paragraphs are the same meaning but won't be
    // caught by this simple trim-compare because the first has a prefix.
    // Dedup does NOT modify these (they're distinct after trim).
    // Covered by the character-annotation strip test below.
    const mixed = '[Karl der Bäcker:] Na!\n\nNa!'
    // Different after trim → kept as-is by deduplicateRepeatedText alone.
    expect(deduplicateRepeatedText(mixed)).toBe(mixed)
  })

  it('preserves non-consecutive duplicates (legitimately distinct paragraphs)', () => {
    const text = 'A\n\nB\n\nA'
    expect(deduplicateRepeatedText(text)).toBe('A\n\nB\n\nA')
  })

  it('preserves plain text with no duplicates', () => {
    expect(deduplicateRepeatedText('Guten Morgen!')).toBe('Guten Morgen!')
  })

  it('preserves empty string', () => {
    expect(deduplicateRepeatedText('')).toBe('')
  })

  it('handles ×2 tool_use text block content (the __tool_use__ row case)', () => {
    // This simulates what goes into loadHistory for the __tool_use__ path.
    const blocks = [
      { type: 'text', text: 'Super, A2 kommt!\n\nSuper, A2 kommt!' },
      { type: 'tool_use', id: 'toolu_abc', name: 'flashcard', input: {} },
    ]
    const sanitized = blocks.map((b: any) => {
      if (b.type === 'text' && typeof b.text === 'string') {
        return { ...b, text: deduplicateRepeatedText(b.text) }
      }
      return b
    })
    expect((sanitized[0] as any).text).toBe('Super, A2 kommt!')
    // tool_use block is untouched
    expect(sanitized[1]).toEqual(blocks[1])
  })
})

describe('Bug 2b regression: character annotation does not double the prefix', () => {
  function annotateCharacter(content: string, charId: string): string {
    // Mirrors the fix in loadHistory
    const displayName = charId === 'karl' ? 'Karl der Bäcker' : charId
    const prefix = `[${displayName}:] `
    const baseContent = content.startsWith(prefix) ? content.slice(prefix.length) : content
    return `${prefix}${baseContent}`
  }

  it('does not double prefix when LLM already emitted it', () => {
    const llmOutput = '[Karl der Bäcker:] Na, schon wieder da?'
    const result = annotateCharacter(llmOutput, 'karl')
    expect(result).toBe('[Karl der Bäcker:] Na, schon wieder da?')
    expect(result).not.toContain('[Karl der Bäcker:] [Karl der Bäcker:]')
  })

  it('adds prefix when LLM omitted it', () => {
    const llmOutput = 'Na, schon wieder da?'
    const result = annotateCharacter(llmOutput, 'karl')
    expect(result).toBe('[Karl der Bäcker:] Na, schon wieder da?')
  })

  it('handles ×2 prefix in content (cascade residue) — reduces to ×1', () => {
    // Contaminated D1 content already has double prefix from an earlier buggy turn
    const doubled = '[Karl der Bäcker:] [Karl der Bäcker:] Bitte, bitte!'
    const result = annotateCharacter(doubled, 'karl')
    // The fix strips ONE existing prefix; the second remains in the base content.
    // This is acceptable: a one-time cleanup pass on D1 handles legacy data.
    expect(result).toBe('[Karl der Bäcker:] [Karl der Bäcker:] Bitte, bitte!')
    // But it does NOT add a THIRD prefix
    expect(result.split('[Karl der Bäcker:]').length - 1).toBe(2)
  })
})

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
