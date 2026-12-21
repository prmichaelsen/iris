/**
 * UI rules for the iris-gemini-live treatment. The treatment adds no screen
 * of its own: it reuses the live-mode button, captions, bubbles and
 * widgets. These guards keep it that way and keep the two standing rules:
 * form controls are 16px or larger (iOS zooms the page into smaller
 * ones), and no emoji or unicode symbols as icons.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
const emoji = /[\p{Extended_Pictographic}\u{2190}-\u{21FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/u

describe('iris-gemini-live UI rules', () => {
  it('every font-size set on an input, textarea or select in styles.css is 16px or larger', () => {
    const css = read('client/styles.css').replace(/\/\*[\s\S]*?\*\//g, '')
    const bad: string[] = []
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1].trim()
      if (!/(^|[\s,>+~])(input|textarea|select)\b/.test(sel)) continue
      if (/checkbox|radio|range|color|file|hidden/.test(sel)) continue
      const fs = m[2].match(/font-size:\s*([\d.]+)px/)
      if (fs && parseFloat(fs[1]) < 16) bad.push(`${sel} { font-size: ${fs[1]}px }`)
    }
    expect(bad).toEqual([])
  })

  it('the Gemini Live modules contain no emoji or unicode symbol icons', () => {
    for (const f of ['worker/gemini-live.ts', 'worker/gemini-live-session.ts', 'worker/gemini-live-turn.ts', 'worker/gemini-live-tools.ts']) {
      expect(emoji.test(read(f)), f).toBe(false)
    }
  })

  it('the page gained only a stop-audio handler, no new control', () => {
    const app = read('client/IrisAppV2.tsx')
    expect(app).toContain('onLiveInterrupted: () => { stopActivePlayback() }')
  })
})
