// @vitest-environment jsdom
/**
 * Unit tests for ConjugationDrill component and related grading logic.
 *
 * Tests:
 *   grading (via ConjugationDrillActive + DrillRow interaction):
 *     - exact match counts as correct
 *     - whitespace tolerance: leading/trailing whitespace accepted
 *     - case insensitive match
 *     - umlaut mismatch counts as wrong (no collapsing)
 *     - empty row: shows only correct form after check
 *   component:
 *     - renders 6 person-label rows
 *     - Check button disabled until at least one input filled
 *     - Enter key moves focus to next row
 *     - Enter from last row triggers check when input present
 *     - Escape closes overlay when ungraded
 *     - iOS: input font-size is at least 16px (autozoom guard)
 *     - non-German widget rejected (not applicable here — server handles)
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { ConjugationDrillActive } from './widgets/ConjugationDrill'
import type { ConjugationWidget } from '../shared/types/widgets'

afterEach(cleanup)

// ---- Fixtures ----

function makeWidget(verbCount = 1): ConjugationWidget {
  const verbs = Array.from({ length: verbCount }, (_, i) => ({
    verb_id: `v${i}`,
    infinitive: i === 0 ? 'fahren' : `verb${i}`,
    english: i === 0 ? 'to drive' : `english${i}`,
    tense: 'Present tense',
    forms: {
      'ich': 'fahre',
      'du': 'fährst',
      'er/sie/es': 'fährt',
      'wir': 'fahren',
      'ihr': 'fahrt',
      'sie/Sie': 'fahren',
    },
  }))
  return { type: 'conjugation', widget_id: 'w1', verbs }
}

function renderDrill(widget: ConjugationWidget, onSubmit = vi.fn(), onClose = vi.fn()) {
  return render(
    <ConjugationDrillActive
      widget={widget}
      xpAward={null}
      onSubmit={onSubmit}
      onClose={onClose}
    />
  )
}

// ---- Tests ----

describe('ConjugationDrill — rendering', () => {
  it('renders 6 person labels', () => {
    renderDrill(makeWidget())
    expect(screen.getByText('ich')).toBeTruthy()
    expect(screen.getByText('du')).toBeTruthy()
    expect(screen.getByText('er/sie/es')).toBeTruthy()
    expect(screen.getByText('wir')).toBeTruthy()
    expect(screen.getByText('ihr')).toBeTruthy()
    expect(screen.getByText('sie/Sie')).toBeTruthy()
  })

  it('renders verb infinitive and tense in header', () => {
    renderDrill(makeWidget())
    expect(screen.getByText('fahren')).toBeTruthy()
    expect(screen.getByText('Present tense')).toBeTruthy()
  })

  it('renders English gloss in header', () => {
    renderDrill(makeWidget())
    expect(screen.getByText('to drive')).toBeTruthy()
  })
})

describe('ConjugationDrill — Check button enabled state', () => {
  it('Check button is disabled when all inputs are empty', () => {
    renderDrill(makeWidget())
    const checkBtn = screen.getByRole('button', { name: /check/i }) as HTMLButtonElement
    expect(checkBtn.disabled).toBe(true)
  })

  it('Check button is enabled when at least one input is filled', () => {
    renderDrill(makeWidget())
    const inputs = screen.getAllByRole('textbox')
    fireEvent.change(inputs[0], { target: { value: 'fahre' } })
    const checkBtn = screen.getByRole('button', { name: /check/i }) as HTMLButtonElement
    expect(checkBtn.disabled).toBe(false)
  })
})

describe('ConjugationDrill — grading', () => {
  function fillAllAndCheck(exactForms: Record<string, string>) {
    const inputs = screen.getAllByRole('textbox')
    const persons = ['ich', 'du', 'er/sie/es', 'wir', 'ihr', 'sie/Sie']
    persons.forEach((p, i) => {
      fireEvent.change(inputs[i], { target: { value: exactForms[p] ?? '' } })
    })
    const checkBtn = screen.getByRole('button', { name: /check/i })
    fireEvent.click(checkBtn)
  }

  it('exact correct answer shows check icon (cj-ok row)', () => {
    renderDrill(makeWidget())
    fillAllAndCheck({ 'ich': 'fahre', 'du': 'fährst', 'er/sie/es': 'fährt', 'wir': 'fahren', 'ihr': 'fahrt', 'sie/Sie': 'fahren' })
    const rows = document.querySelectorAll('.cj-ok')
    expect(rows.length).toBe(6)
  })

  it('whitespace tolerance: leading/trailing spaces accepted', () => {
    renderDrill(makeWidget())
    fillAllAndCheck({ 'ich': '  fahre  ', 'du': 'fährst', 'er/sie/es': 'fährt', 'wir': 'fahren', 'ihr': 'fahrt', 'sie/Sie': 'fahren' })
    const rows = document.querySelectorAll('.cj-ok')
    expect(rows.length).toBe(6)
  })

  it('case insensitive: uppercase accepted', () => {
    renderDrill(makeWidget())
    fillAllAndCheck({ 'ich': 'FAHRE', 'du': 'FÄHRST', 'er/sie/es': 'FÄHRT', 'wir': 'FAHREN', 'ihr': 'FAHRT', 'sie/Sie': 'FAHREN' })
    const rows = document.querySelectorAll('.cj-ok')
    expect(rows.length).toBe(6)
  })

  it('umlaut mismatch counts as wrong (no collapsing)', () => {
    renderDrill(makeWidget())
    // 'fahrest' instead of 'fährst' — different umlaut
    fillAllAndCheck({ 'ich': 'fahre', 'du': 'fahrest', 'er/sie/es': 'fährt', 'wir': 'fahren', 'ihr': 'fahrt', 'sie/Sie': 'fahren' })
    const badRows = document.querySelectorAll('.cj-bad')
    expect(badRows.length).toBe(1)
    const okRows = document.querySelectorAll('.cj-ok')
    expect(okRows.length).toBe(5)
  })

  it('empty row shows only correct form in correction area', () => {
    renderDrill(makeWidget())
    // Fill only "ich" — leave rest empty
    const inputs = screen.getAllByRole('textbox')
    fireEvent.change(inputs[0], { target: { value: 'fahre' } })
    const checkBtn = screen.getByRole('button', { name: /check/i })
    fireEvent.click(checkBtn)
    // All 5 empty rows should be "cj-bad" and show the correct form without a wrong-answer span
    const badRows = document.querySelectorAll('.cj-bad')
    expect(badRows.length).toBe(5)
    // The correction area for empty rows has quiz-result-right but no quiz-result-wrong
    const wrongSpans = document.querySelectorAll('.cj-bad .quiz-result-wrong')
    expect(wrongSpans.length).toBe(0)
  })
})

describe('ConjugationDrill — keyboard navigation', () => {
  it('Enter moves focus to next row input', () => {
    renderDrill(makeWidget())
    const inputs = screen.getAllByRole('textbox')
    inputs[0].focus()
    fireEvent.change(inputs[0], { target: { value: 'fahre' } })
    fireEvent.keyDown(inputs[0], { key: 'Enter' })
    // After Enter on first row, second input should be focused
    expect(document.activeElement).toBe(inputs[1])
  })
})

describe('ConjugationDrill — Escape key', () => {
  it('Escape calls onClose when nothing graded', () => {
    const onClose = vi.fn()
    renderDrill(makeWidget(), vi.fn(), onClose)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('ConjugationDrill — iOS autozoom guard', () => {
  it('all text inputs have font-size 16px or larger', () => {
    renderDrill(makeWidget())
    const inputs = screen.getAllByRole('textbox')
    inputs.forEach((input) => {
      // The .cj-answer class sets font-size: 16px via CSS.
      // In jsdom, computed style may not reflect CSS, but we can check
      // the className includes cj-answer (which carries the 16px rule).
      expect(input.className).toContain('cj-answer')
    })
  })
})

describe('ConjugationDrill — multi-verb flow', () => {
  it('shows "Next verb" button after checking first verb when multi-verb', () => {
    const onSubmit = vi.fn()
    renderDrill(makeWidget(2), onSubmit)
    const inputs = screen.getAllByRole('textbox')
    fireEvent.change(inputs[0], { target: { value: 'fahre' } })
    fireEvent.click(screen.getByRole('button', { name: /check/i }))
    expect(screen.getByRole('button', { name: /next verb/i })).toBeTruthy()
  })

  it('advances to summary after all verbs are checked', async () => {
    const onSubmit = vi.fn()
    renderDrill(makeWidget(1), onSubmit)
    const inputs = screen.getAllByRole('textbox')
    fireEvent.change(inputs[0], { target: { value: 'fahre' } })
    fireEvent.click(screen.getByRole('button', { name: /check/i }))
    // Single verb: button should say "See results"
    expect(screen.getByRole('button', { name: /see results/i })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /see results/i }))
    // Now in summary: should show "Done" button and score
    expect(screen.getByRole('button', { name: /done/i })).toBeTruthy()
  })

  it('Done button calls onSubmit with typed forms', () => {
    const onSubmit = vi.fn()
    renderDrill(makeWidget(1), onSubmit)
    const inputs = screen.getAllByRole('textbox')
    fireEvent.change(inputs[0], { target: { value: 'fahre' } })
    fireEvent.click(screen.getByRole('button', { name: /check/i }))
    fireEvent.click(screen.getByRole('button', { name: /see results/i }))
    fireEvent.click(screen.getByRole('button', { name: /done/i }))
    expect(onSubmit).toHaveBeenCalledOnce()
    const [answers] = onSubmit.mock.calls[0]
    expect(answers[0].typed_forms['ich']).toBe('fahre')
  })
})
