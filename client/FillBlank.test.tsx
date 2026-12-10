// @vitest-environment jsdom
/**
 * Component tests for FillBlankActive hint/translation conditional rendering.
 *
 * Tests:
 *   FillBlankActive — fill-blank hint vs translation conditional:
 *     - hint shown when no translation present
 *     - hint hidden when translation present
 *     - both hidden when neither present
 *
 * Requires: jsdom, @testing-library/react
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup } from '@testing-library/react'
import { FillBlankActive } from './widgets/FillBlank'
import type { FillBlankWidget } from '../shared/types/widgets'

afterEach(cleanup)

function makeFillBlankWidget(opts: {
  hint?: string
  translation?: string
}): FillBlankWidget {
  return {
    type: 'fill-blank',
    widget_id: 'fb-w1',
    cefr_level: 'A2',
    cards: [
      {
        card_id: 'c1',
        sentence: 'Ich gehe ___ die Schule.',
        vocab_id: 'v1',
        hint: opts.hint,
        translation: opts.translation,
      },
    ],
  }
}

describe('FillBlankActive: hint/translation conditional', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('shows hint when no translation is present', () => {
    render(
      <FillBlankActive
        widget={makeFillBlankWidget({ hint: 'dative preposition' })}
        onSubmit={vi.fn()}
      />,
    )
    expect(document.querySelector('.fb-hint')).toBeTruthy()
    expect(document.querySelector('.fb-translation')).toBeNull()
  })

  it('hides hint when translation is present', () => {
    render(
      <FillBlankActive
        widget={makeFillBlankWidget({
          hint: 'dative preposition',
          translation: 'I go to school.',
        })}
        onSubmit={vi.fn()}
      />,
    )
    expect(document.querySelector('.fb-hint')).toBeNull()
    expect(document.querySelector('.fb-translation')).toBeTruthy()
  })

  it('shows neither when both absent', () => {
    render(
      <FillBlankActive
        widget={makeFillBlankWidget({})}
        onSubmit={vi.fn()}
      />,
    )
    expect(document.querySelector('.fb-hint')).toBeNull()
    expect(document.querySelector('.fb-translation')).toBeNull()
  })
})
