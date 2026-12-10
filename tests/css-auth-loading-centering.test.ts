/**
 * CSS regression: .auth-loading must center its child horizontally.
 *
 * AuthGate renders a full-viewport loading screen (.auth-loading) that
 * contains a single InlineSpinner.  The shared .auth, .auth-loading rule
 * sets flex-direction: column and justify-content: center — that handles
 * vertical centering only.  A standalone .auth-loading rule must add
 * align-items: center so the spinner is horizontally centered.
 *
 * Without this rule the spinner sits at the left edge of the 420 px column
 * (the flex cross-axis default is flex-start).
 */
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, it, expect } from 'vitest'

describe('CSS auth-loading centering', () => {
  it('.auth-loading has align-items: center so the spinner is horizontally centered', () => {
    const cssPath = resolve(__dirname, '../client/styles.css')
    const css = readFileSync(cssPath, 'utf-8')

    // Strip block comments to avoid matching commented-out examples.
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')

    // Find each .auth-loading rule block (not the shared .auth, .auth-loading one).
    // We want a rule whose selector is ONLY .auth-loading (no .auth prefix).
    // Strategy: scan for lines that contain ".auth-loading" as a standalone
    // selector (not part of ".auth, .auth-loading") and collect the declarations
    // inside the following braces.
    const lines = stripped.split('\n')
    let inBlock = false
    let braceDepth = 0
    let foundAlignItems = false

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim()

      if (!inBlock) {
        // Match a line that is exactly ".auth-loading {" or ".auth-loading{"
        // (sole selector — not shared with .auth).
        if (/^\.auth-loading\s*\{/.test(trimmed)) {
          inBlock = true
          braceDepth = 1
        }
      } else {
        const opens = (lines[i].match(/\{/g) ?? []).length
        const closes = (lines[i].match(/\}/g) ?? []).length
        braceDepth += opens - closes

        if (/align-items\s*:\s*center/.test(trimmed)) {
          foundAlignItems = true
        }

        if (braceDepth <= 0) {
          // End of the block — stop scanning; we found what we needed or not.
          break
        }
      }
    }

    expect(
      foundAlignItems,
      '.auth-loading must have a standalone rule with align-items: center. ' +
        'Without it, the InlineSpinner rendered by AuthGate sits at the left ' +
        'edge of the flex column instead of being horizontally centered.',
    ).toBe(true)
  })
})
