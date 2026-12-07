/**
 * CSS font-family lint
 *
 * Enforces the typography token rule: every font-family declaration in
 * client/styles.css must be one of the three allowed values.
 *
 * Allowed values:
 *   inherit           — element inherits the page default (:root serif)
 *   var(--font-serif) — Iris voice, characters, German text, headings,
 *                       logo, primary buttons
 *   var(--font-sans)  — interface labels, counts, tabs, badges, timestamps,
 *                       form helper text
 *
 * Token definitions (--font-serif: ... and --font-sans: ...) are custom
 * properties, not font-family declarations, so they are not matched.
 *
 * To add a new font family: add a CSS custom property in :root, document
 * it in client/theme-tokens.ts, and add its var() reference to ALLOWED
 * below.
 */
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, it, expect } from 'vitest'

const ALLOWED = new Set([
  'inherit',
  'var(--font-serif)',
  'var(--font-sans)',
])

describe('CSS font-family lint', () => {
  it('styles.css only uses token-defined font-family values', () => {
    const cssPath = resolve(__dirname, '../client/styles.css')
    const css = readFileSync(cssPath, 'utf-8')

    // Strip block comments so token-definition lines inside comments
    // don't generate false positives.
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')

    // Match font-family property declarations (not custom property defs).
    // Custom properties are --foo: ...; this regex only matches font-family.
    const pattern = /^\s*font-family\s*:\s*(.+?)\s*;/gm
    const violations: string[] = []
    let match: RegExpExecArray | null

    while ((match = pattern.exec(stripped)) !== null) {
      const value = match[1].trim()
      if (!ALLOWED.has(value)) {
        violations.push(value)
      }
    }

    expect(
      violations,
      `font-family values must be inherit, var(--font-serif), or var(--font-sans).\n` +
        `Add new families as tokens and register them in ALLOWED.\n` +
        `Found: ${violations.map((v) => JSON.stringify(v)).join(', ')}`,
    ).toEqual([])
  })
})
