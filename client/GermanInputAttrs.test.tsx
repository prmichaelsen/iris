// @vitest-environment jsdom
/**
 * Regression tests: German-entry inputs must carry autocorrect-off attrs.
 *
 * autoCapitalize="none" is the HTML spec value that disables autocapitalize
 * on iOS. The older "off" value is non-standard; "none" is the correct form.
 *
 * Tests:
 *   FillBlankActive — German fill-blank input:
 *     - has lang="de", autoCorrect="off", autoCapitalize="none",
 *       autoComplete="off", spellCheck=false
 *
 *   GeneratedQuiz fill-blank — German fill-blank input:
 *     - has lang="de", autoCorrect="off", autoCapitalize="none",
 *       autoComplete="off", spellCheck=false
 *
 *   GeneratedQuiz freeform — German freeform input:
 *     - has lang="de", autoCorrect="off", autoCapitalize="none",
 *       autoComplete="off", spellCheck=false
 *
 *   GeneratedQuiz translate (to_de) — textarea targets German:
 *     - has lang="de", autoCorrect="off", autoCapitalize="none",
 *       autoComplete="off", spellCheck=false
 *
 *   GeneratedQuiz translate (to_en) — textarea targets English:
 *     - has lang="en" (not "de"); autoCorrect/autoCapitalize/autoComplete
 *       "off"/"none", spellCheck false
 *
 *   ConjugationDrillActive — German conjugation input:
 *     - has lang="de", autoCorrect="off", autoCapitalize="none",
 *       autoComplete="off", spellCheck=false
 *
 *   FlashcardFreeformActive — English-answer input:
 *     - does NOT have lang="de"
 *
 *   LettersPage reply textarea — German letter composition:
 *     - has lang="de", autoCorrect="off", autoCapitalize="none",
 *       autoComplete="off", spellCheck=false
 *
 * Requires: jsdom, @testing-library/react
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { FillBlankActive } from './widgets/FillBlank'
import { QuizFullScreen } from './widgets/GeneratedQuiz'
import { ConjugationDrillActive } from './widgets/ConjugationDrill'
import { FlashcardFreeformActive } from './widgets/FlashcardFreeform'
import LettersPage from './LettersPage'
import type { FillBlankWidget } from '../shared/types/widgets'
import type { GeneratedQuizWidget } from '../shared/types/widgets'
import type { ConjugationWidget } from '../shared/types/widgets'
import type { FlashcardFreeformWidget } from '../shared/types/widgets'

afterEach(cleanup)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const GERMAN_ATTRS = {
  lang: 'de',
  autoCorrect: 'off',
  autoCapitalize: 'none',  // HTML spec value; 'off' is non-standard
  autoComplete: 'off',
  spellCheck: false,
}

function assertGermanAttrs(el: Element | null, label: string) {
  expect(el, `${label}: element not found`).toBeTruthy()
  if (!el) return
  expect(el.getAttribute('lang'), `${label}: lang`).toBe(GERMAN_ATTRS.lang)
  expect(el.getAttribute('autocorrect'), `${label}: autocorrect`).toBe(GERMAN_ATTRS.autoCorrect)
  expect(el.getAttribute('autocapitalize'), `${label}: autocapitalize`).toBe(GERMAN_ATTRS.autoCapitalize)
  expect(el.getAttribute('autocomplete'), `${label}: autocomplete`).toBe(GERMAN_ATTRS.autoComplete)
  expect(el.getAttribute('spellcheck'), `${label}: spellcheck`).toBe('false')
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeFillBlankWidget(): FillBlankWidget {
  return {
    type: 'fill-blank',
    widget_id: 'fb-w1',
    cefr_level: 'A2',
    cards: [
      {
        card_id: 'c1',
        sentence: 'Ich gehe ___ die Schule.',
        vocab_id: 'v1',
      },
    ],
  }
}

function makeQuizWidget(kind: 'fill-blank' | 'freeform' | 'translate-de' | 'translate-en'): GeneratedQuizWidget {
  const baseItems = (() => {
    if (kind === 'fill-blank') {
      return [{ kind: 'fill-blank' as const, item_id: 'i1', sentence: 'Ich bin ___ Schule.', expected: 'in der' }]
    }
    if (kind === 'freeform') {
      return [{ kind: 'freeform' as const, item_id: 'i1', prompt: 'What is the German word for "bread"?' }]
    }
    if (kind === 'translate-de') {
      return [{ kind: 'translate' as const, item_id: 'i1', source: 'The cat is on the mat.', direction: 'to_de' as const, reference: 'Die Katze liegt auf der Matte.' }]
    }
    // translate-en
    return [{ kind: 'translate' as const, item_id: 'i1', source: 'Die Katze liegt auf der Matte.', direction: 'to_en' as const, reference: 'The cat is on the mat.' }]
  })()
  return {
    type: 'generated-quiz',
    widget_id: 'q1',
    title: 'Test',
    cefr_level: 'A2',
    items: baseItems,
  }
}

function makeConjWidget(): ConjugationWidget {
  return {
    type: 'conjugation',
    widget_id: 'cj1',
    verbs: [{
      verb_id: 'v1',
      infinitive: 'fahren',
      english: 'to drive',
      tense: 'Present tense',
      forms: {
        'ich': 'fahre',
        'du': 'fährst',
        'er/sie/es': 'fährt',
        'wir': 'fahren',
        'ihr': 'fahrt',
        'sie/Sie': 'fahren',
      },
    }],
  }
}

function makeFcfWidget(): FlashcardFreeformWidget {
  return {
    type: 'flashcard-freeform',
    widget_id: 'fcf1',
    word: 'Brot',
    expected_answer: 'bread',
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('German-entry input autocorrect attrs', () => {

  it('FillBlankActive: input has German attrs', () => {
    render(<FillBlankActive widget={makeFillBlankWidget()} onSubmit={vi.fn()} />)
    const input = document.querySelector('.fb-input')
    assertGermanAttrs(input, 'FillBlankActive .fb-input')
  })

  it('GeneratedQuiz fill-blank: input has German attrs', () => {
    render(
      <QuizFullScreen
        widget={makeQuizWidget('fill-blank')}
        initialIndex={0}
        onComplete={vi.fn()}
        onClose={vi.fn()}
      />
    )
    const input = document.querySelector('.quiz-input')
    assertGermanAttrs(input, 'QuizFullScreen fill-blank .quiz-input')
  })

  it('GeneratedQuiz freeform: input has German attrs', () => {
    render(
      <QuizFullScreen
        widget={makeQuizWidget('freeform')}
        initialIndex={0}
        onComplete={vi.fn()}
        onClose={vi.fn()}
      />
    )
    const input = document.querySelector('.quiz-input')
    assertGermanAttrs(input, 'QuizFullScreen freeform .quiz-input')
  })

  it('GeneratedQuiz translate to_de: textarea has lang=de and autocorrect attrs', () => {
    render(
      <QuizFullScreen
        widget={makeQuizWidget('translate-de')}
        initialIndex={0}
        onComplete={vi.fn()}
        onClose={vi.fn()}
      />
    )
    const ta = document.querySelector('.tr-area')
    expect(ta, 'translate-de: textarea not found').toBeTruthy()
    if (!ta) return
    expect(ta.getAttribute('lang'), 'translate-de: lang').toBe('de')
    expect(ta.getAttribute('autocorrect'), 'translate-de: autocorrect').toBe('off')
    expect(ta.getAttribute('autocapitalize'), 'translate-de: autocapitalize').toBe('none')
    expect(ta.getAttribute('autocomplete'), 'translate-de: autocomplete').toBe('off')
    expect(ta.getAttribute('spellcheck'), 'translate-de: spellcheck').toBe('false')
  })

  it('GeneratedQuiz translate to_en: textarea has lang=en (not de)', () => {
    render(
      <QuizFullScreen
        widget={makeQuizWidget('translate-en')}
        initialIndex={0}
        onComplete={vi.fn()}
        onClose={vi.fn()}
      />
    )
    const ta = document.querySelector('.tr-area')
    expect(ta, 'translate-en: textarea not found').toBeTruthy()
    if (!ta) return
    expect(ta.getAttribute('lang'), 'translate-en: lang should be en').toBe('en')
    expect(ta.getAttribute('autocorrect'), 'translate-en: autocorrect').toBe('off')
    expect(ta.getAttribute('autocomplete'), 'translate-en: autocomplete').toBe('off')
  })

  it('ConjugationDrillActive: inputs have German attrs', () => {
    render(
      <ConjugationDrillActive
        widget={makeConjWidget()}
        xpAward={null}
        onSubmit={vi.fn()}
        onClose={vi.fn()}
      />
    )
    const inputs = document.querySelectorAll('.cj-answer')
    expect(inputs.length, 'conjugation inputs count').toBeGreaterThan(0)
    inputs.forEach((inp, i) => {
      assertGermanAttrs(inp, `ConjugationDrill input[${i}]`)
    })
  })

  it('FlashcardFreeformActive: English-answer input does NOT have lang=de', () => {
    render(<FlashcardFreeformActive widget={makeFcfWidget()} onSubmit={vi.fn()} />)
    const input = document.querySelector('.fcf-input')
    expect(input, 'fcf-input not found').toBeTruthy()
    if (!input) return
    expect(input.getAttribute('lang'), 'fcf-input: should not have lang=de').not.toBe('de')
  })

  it('LettersPage reply textarea has German attrs', async () => {
    const letterRow = {
      id: 'l1',
      sender: { id: 's1', name: 'Hans Müller', place: 'Berlin' },
      sent_at: 1700000000,
      preview: 'Hallo, wie geht es dir?',
      unread: true,
    }
    const letterDetail = {
      id: 'l1',
      sender: letterRow.sender,
      sent_at: letterRow.sent_at,
      content: 'Hallo, wie geht es dir? Ich hoffe, alles ist gut.',
      content_en: null,
    }

    // Mock fetch: first call returns letter list, second returns detail
    let callCount = 0
    vi.stubGlobal('fetch', vi.fn(() => {
      callCount++
      if (callCount === 1) {
        return Promise.resolve({ json: () => Promise.resolve({ letters: [letterRow] }) })
      }
      return Promise.resolve({ json: () => Promise.resolve(letterDetail) })
    }))

    render(<LettersPage onClose={vi.fn()} />)

    // Click the letter row to open detail
    const letterBtn = await waitFor(() => {
      const el = document.querySelector('.letters-row')
      expect(el).toBeTruthy()
      return el!
    })
    fireEvent.click(letterBtn)

    // Wait for textarea to appear
    const ta = await waitFor(() => {
      const el = document.querySelector('.letters-reply-textarea')
      expect(el, 'letters-reply-textarea not found after click').toBeTruthy()
      return el!
    })

    assertGermanAttrs(ta, 'LettersPage .letters-reply-textarea')

    vi.unstubAllGlobals()
  })

})
