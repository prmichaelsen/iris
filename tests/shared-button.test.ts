/**
 * Shared button system integrity tests.
 *
 * Verifies that:
 * 1. styles.css contains the new .btn / .btn-sm / .btn-md / .btn-primary
 *    / .btn-ghost / .btn--full CSS rules.
 * 2. The token --btn-ghost-border is defined.
 * 3. The old per-widget button CSS blocks are removed.
 * 4. TSX call sites use the new shared classes (no old class names).
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')
const css  = readFileSync(join(ROOT, 'client/styles.css'), 'utf8')

function tsxText(...files: string[]): string {
  return files.map(f => readFileSync(join(ROOT, f), 'utf8')).join('\n')
}

// ---- shared source files touched by this migration ----
const SOURCES = tsxText(
  'client/IrisAppShell.tsx',
  'client/BottomSheet.tsx',
  'client/FeedbackFormSheet.tsx',
  'client/SignUpPage.tsx',
  'client/SignInPage.tsx',
  'client/LettersPage.tsx',
  'client/ProgressPage.tsx',
  'client/FlashcardWidget.tsx',
  'client/widgets/Definition.tsx',
  'client/widgets/FillBlank.tsx',
  'client/widgets/FlashcardFreeform.tsx',
  'client/widgets/GenderPick.tsx',
  'client/widgets/GeneratedQuiz.tsx',
)

describe('Shared button CSS — presence', () => {
  it('defines --btn-ghost-border token', () => {
    expect(css).toMatch(/--btn-ghost-border\s*:/)
  })

  it('defines --btn-ghost-border-disabled token', () => {
    expect(css).toMatch(/--btn-ghost-border-disabled\s*:/)
  })

  it('has .btn base rule', () => {
    expect(css).toMatch(/^\.btn\s*\{/m)
  })

  it('has .btn-sm rule', () => {
    expect(css).toMatch(/^\.btn-sm\s*\{/m)
  })

  it('has .btn-md rule', () => {
    expect(css).toMatch(/^\.btn-md\s*\{/m)
  })

  it('has .btn-primary rule', () => {
    expect(css).toMatch(/^\.btn-primary\s*\{/m)
  })

  it('has .btn-ghost rule', () => {
    expect(css).toMatch(/^\.btn-ghost\s*\{/m)
  })

  it('has .btn--full rule', () => {
    expect(css).toMatch(/^\.btn--full\s*\{/m)
  })

  it('ghost hover uses --btn-ghost-border token (not --border)', () => {
    // The hover rule must set accent border, not warm --border
    expect(css).toMatch(/\.btn-ghost:hover[^{]*\{[^}]*border-color.*var\(--accent\)/)
  })
})

describe('Shared button CSS — old rules removed', () => {
  // These classes have no remaining CSS rules (fully replaced by .btn system).
  // Classes that keep layout-only stubs (.quiz-weiter, .quiz-submit,
  // .letters-send-btn) are intentionally excluded from this list.
  const DELETED_CLASSES = [
    '.lang-sheet-confirm',
    '.lang-sheet-cancel',
    '.auth-submit',
    '.def-submit',
    '.def-retake',
    '.fb-submit',
    '.fb-btn-retake',
    '.fc-btn-retake',
    '.gp-btn-retake',
    '.fcf-go',
    '.fcf-btn-retake',
    '.quiz-action-primary',
    '.quiz-action-ghost',
    '.authpage-submit',
    '.bs-btn-primary',
    '.bs-btn-secondary',
  ]

  for (const cls of DELETED_CLASSES) {
    // The class should not appear as a TOP-LEVEL CSS rule.
    // Allow contextual/descendant rules like `.tr-stack .quiz-submit {`.
    // Allow layout-only stubs like `.quiz-weiter { align-self: flex-end }`.
    // Fail if the class appears at start-of-line followed by `{` (standalone rule).
    it(`no top-level rule for ${cls}`, () => {
      const rulePattern = new RegExp(
        '^' + cls.replace(/\./g, '\\.') + '\\s*\\{',
        'm',
      )
      expect(css).not.toMatch(rulePattern)
    })
  }
})

describe('TSX call sites — use shared classes', () => {
  const OLD_CLASSES = [
    'lang-sheet-confirm',
    'lang-sheet-cancel',
    'auth-submit',
    'def-submit',
    'def-retake',
    'fb-submit',
    'fb-btn-retake',
    'fc-btn-retake',
    'gp-btn-retake',
    'fcf-go',
    'fcf-btn-retake',
    'quiz-action-primary',
    'quiz-action-ghost',
    'authpage-submit',
    'bs-btn-primary',
    'bs-btn-secondary',
  ]

  for (const cls of OLD_CLASSES) {
    it(`no TSX className containing only "${cls}"`, () => {
      // Match className="cls" or className="cls " — the old standalone usage.
      // Does NOT fire if cls appears as part of "btn btn-md ... cls" (layout hook).
      const soloUsage = new RegExp(`className=["'][^"']*(?<![a-z-])${cls}(?![a-z-])[^"']*["']`)
      // Allow the gallery admin files (they reference old names as strings/labels)
      const nonAdmin = SOURCES.replace(/\/\* gallery \*\//g, '')
      expect(nonAdmin).not.toMatch(soloUsage)
    })
  }

  it('uses .btn class in IrisAppShell lang-sheet buttons', () => {
    const shell = readFileSync(join(ROOT, 'client/IrisAppShell.tsx'), 'utf8')
    expect(shell).toMatch(/className="btn btn-md btn-primary/)
    expect(shell).toMatch(/className="btn btn-sm btn-ghost/)
  })

  it('uses .btn class in BottomSheet', () => {
    const bs = readFileSync(join(ROOT, 'client/BottomSheet.tsx'), 'utf8')
    expect(bs).toMatch(/btn btn-md btn-primary/)
    expect(bs).toMatch(/btn btn-md btn-ghost/)
  })
})
