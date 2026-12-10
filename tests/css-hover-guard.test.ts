/**
 * CSS hover-guard lint
 *
 * Close-button :hover rules must be wrapped in @media (hover: hover).
 * Without the guard, iOS tap events leave a sticky hover highlight on
 * whatever element ends up under the finger after an overlay closes
 * (e.g., the quiz X inheriting the highlight from the Word-details X).
 *
 * Rule: any selector matching /\..*-close-btn:hover/ in client/styles.css
 * must appear inside an @media (hover: hover) block, not at the top level.
 */
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, it, expect } from 'vitest'

describe('CSS hover-guard lint', () => {
  it('close-button :hover rules are wrapped in @media (hover: hover)', () => {
    const cssPath = resolve(__dirname, '../client/styles.css')
    const css = readFileSync(cssPath, 'utf-8')

    // Strip block comments to avoid false positives from commented examples.
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')

    // Track nesting depth across media blocks to know if a rule is inside
    // @media (hover: hover).  Walk line by line.
    const lines = stripped.split('\n')
    let inHoverMedia = false   // currently inside @media (hover: hover) { }
    let hoverDepth = 0         // brace depth at which the media block opened
    let braceDepth = 0

    const violations: string[] = []

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const trimmed = line.trim()

      // Count braces on this line to track nesting.
      const opens = (line.match(/\{/g) ?? []).length
      const closes = (line.match(/\}/g) ?? []).length

      // Before counting braces: detect @media (hover: hover) opening.
      if (trimmed.startsWith('@media') && trimmed.includes('(hover: hover)')) {
        inHoverMedia = true
        hoverDepth = braceDepth  // depth BEFORE the opening brace
      }

      braceDepth += opens
      braceDepth -= closes

      // After closing braces: if we dropped back to hoverDepth, we've exited.
      if (inHoverMedia && braceDepth <= hoverDepth) {
        inHoverMedia = false
      }

      // Check for close-button :hover declarations.
      // Pattern: .something-close-btn:hover  (the class must end in -close-btn)
      if (/\.[a-z][a-z-]*-close-btn:hover\b/.test(trimmed) && !trimmed.startsWith('//')) {
        if (!inHoverMedia) {
          violations.push(`line ${i + 1}: ${trimmed}`)
        }
      }
    }

    expect(
      violations,
      `Close-button :hover rules must be wrapped in @media (hover: hover).\n` +
        `Without the guard, iOS touch events leave a sticky highlight.\n` +
        `Violations:\n${violations.join('\n')}`,
    ).toEqual([])
  })
})
