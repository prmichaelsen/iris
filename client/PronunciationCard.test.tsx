// @vitest-environment jsdom
/**
 * Tests for PronunciationCard and related pronunciation-check logic.
 *
 * Card state coverage:
 *   - waiting (no attempts yet): plain uncolored words, skip button when active
 *   - result with Iris in-card reply: marks, overall bar, reply text
 *   - retry keeps grading: sq-still class when isActive=false with prior attempt
 *   - skipped: no skip button after final_status='skipped'
 *   - done: "nailed it" after final_status='finished'
 *
 * scoreClass / Azure mapping:
 *   - score ≥ 80 and errorType None → sq-good (green)
 *   - score 60–79 and errorType None → sq-almost (amber)
 *   - score < 60 → sq-missed (orange)
 *   - errorType !== 'None' → sq-missed regardless of score
 *
 * findFix:
 *   - returns a fix for z, w, ich-laut, ach-laut (reliable consonants)
 *   - returns null for plain vowels without a matching pattern
 *   - never flags harmless standard variants
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { PronunciationCard } from './widgets/PronunciationCard'
import { findFix } from '../shared/pronunciation-fix-list'
import type {
  PronunciationCheckWidget,
  PronunciationAttempt,
  PronunciationUnit,
} from '../shared/types/widgets'

afterEach(() => cleanup())

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeUnit(
  grapheme: string,
  score: number,
  errorType: PronunciationUnit['errorType'] = 'None',
): PronunciationUnit {
  return { grapheme, score, errorType }
}

function makeAttempt(
  units: PronunciationUnit[],
  overall_score: number,
  iris_reply = 'Good try!',
  all_good = false,
): PronunciationAttempt {
  return { attempt_index: 0, units, overall_score, iris_reply, all_good }
}

function makeWidget(
  overrides: Partial<PronunciationCheckWidget> = {},
): PronunciationCheckWidget {
  return {
    type: 'pronunciation-check',
    widget_id: 'w1',
    reference_text: 'Eichhörnchen',
    translation: 'squirrel',
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// PronunciationCard: waiting state (no attempts)
// ---------------------------------------------------------------------------

describe('PronunciationCard — waiting state', () => {
  it('renders the reference text', () => {
    render(
      <PronunciationCard
        widget={makeWidget()}
        isActive={false}
        onSkip={vi.fn()}
      />,
    )
    expect(screen.getByText(/Eichhörnchen/)).toBeTruthy()
  })

  it('renders the English translation', () => {
    render(
      <PronunciationCard
        widget={makeWidget()}
        isActive={false}
        onSkip={vi.fn()}
      />,
    )
    expect(screen.getByText('squirrel')).toBeTruthy()
  })

  it('shows skip button when isActive=true', () => {
    render(
      <PronunciationCard
        widget={makeWidget()}
        isActive={true}
        onSkip={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: /skip/i })).toBeTruthy()
  })

  it('does not show skip button when isActive=false', () => {
    render(
      <PronunciationCard
        widget={makeWidget()}
        isActive={false}
        onSkip={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: /skip/i })).toBeFalsy()
  })

  it('does not show Iris reply when no attempts', () => {
    render(
      <PronunciationCard
        widget={makeWidget()}
        isActive={false}
        onSkip={vi.fn()}
      />,
    )
    expect(screen.queryByText('Good try!')).toBeFalsy()
  })
})

// ---------------------------------------------------------------------------
// PronunciationCard: result state with Iris reply
// ---------------------------------------------------------------------------

describe('PronunciationCard — result state', () => {
  it('shows Iris in-card reply after an attempt', () => {
    const widget = makeWidget({
      attempts: [makeAttempt([makeUnit('Zeit', 55)], 55, 'Work on the z — it is "ts" not "z".')],
    })
    render(
      <PronunciationCard widget={widget} isActive={true} onSkip={vi.fn()} />,
    )
    expect(screen.getByText('Work on the z — it is "ts" not "z".')).toBeTruthy()
  })

  it('renders sq-missed on a low-score unit (<60)', () => {
    const unit = makeUnit('Zeit', 45)
    const widget = makeWidget({ attempts: [makeAttempt([unit], 45)] })
    const { container } = render(
      <PronunciationCard widget={widget} isActive={true} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-missed')).toBeTruthy()
  })

  it('renders sq-almost on a mid-score unit (60–79)', () => {
    const unit = makeUnit('schön', 70)
    const widget = makeWidget({
      reference_text: 'schön',
      translation: 'beautiful',
      attempts: [makeAttempt([unit], 70)],
    })
    const { container } = render(
      <PronunciationCard widget={widget} isActive={true} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-almost')).toBeTruthy()
  })

  it('renders sq-good on a high-score unit (≥80)', () => {
    const unit = makeUnit('Wasser', 92)
    const widget = makeWidget({
      reference_text: 'Wasser',
      translation: 'water',
      attempts: [makeAttempt([unit], 92)],
    })
    const { container } = render(
      <PronunciationCard widget={widget} isActive={true} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-good')).toBeTruthy()
  })

  it('renders sq-missed for errorType Mispronunciation even at score 85', () => {
    const unit = makeUnit('Wien', 85, 'Mispronunciation')
    const widget = makeWidget({
      reference_text: 'Wien',
      translation: 'Vienna',
      attempts: [makeAttempt([unit], 85)],
    })
    const { container } = render(
      <PronunciationCard widget={widget} isActive={true} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-missed')).toBeTruthy()
  })

  it('renders sq-missed for errorType Omission', () => {
    const unit = makeUnit('Buch', 0, 'Omission')
    const widget = makeWidget({
      reference_text: 'Buch',
      translation: 'book',
      attempts: [makeAttempt([unit], 0)],
    })
    const { container } = render(
      <PronunciationCard widget={widget} isActive={true} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-missed')).toBeTruthy()
  })

  it('shows try-again hint text when isActive and not all_good', () => {
    const unit = makeUnit('Zeit', 55)
    const widget = makeWidget({ attempts: [makeAttempt([unit], 55, 'Again!', false)] })
    render(
      <PronunciationCard widget={widget} isActive={true} onSkip={vi.fn()} />,
    )
    expect(screen.queryByText(/hold to say it again/i)).toBeTruthy()
  })

  it('calls onSkip when skip is clicked', () => {
    const onSkip = vi.fn()
    const unit = makeUnit('Zeit', 55)
    const widget = makeWidget({ attempts: [makeAttempt([unit], 55)] })
    render(<PronunciationCard widget={widget} isActive={true} onSkip={onSkip} />)
    fireEvent.click(screen.getByRole('button', { name: /skip/i }))
    expect(onSkip).toHaveBeenCalledOnce()
  })

  it('tapping a flagged word opens its hint', () => {
    // 'Zeit' has 'z' → z-ts fix is reliable; should show fix text
    const unit = makeUnit('Zeit', 45)
    const widget = makeWidget({
      reference_text: 'Zeit',
      translation: 'time',
      attempts: [makeAttempt([unit], 45)],
    })
    render(<PronunciationCard widget={widget} isActive={true} onSkip={vi.fn()} />)
    const tappable = screen.getByRole('button', { name: /Zeit/i })
    fireEvent.click(tappable)
    expect(screen.queryByText(/German z is always/i)).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// PronunciationCard: retry keeps grading (sq-still)
// ---------------------------------------------------------------------------

describe('PronunciationCard — retry keeps grading', () => {
  it('adds sq-still class when isActive=false and there is a prior attempt', () => {
    const unit = makeUnit('Zeit', 55)
    const widget = makeWidget({ attempts: [makeAttempt([unit], 55)] })
    const { container } = render(
      <PronunciationCard widget={widget} isActive={false} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-still')).toBeTruthy()
  })

  it('does NOT add sq-still class when isActive=true (new attempt in progress)', () => {
    const unit = makeUnit('Zeit', 55)
    const widget = makeWidget({ attempts: [makeAttempt([unit], 55)] })
    const { container } = render(
      <PronunciationCard widget={widget} isActive={true} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-still')).toBeFalsy()
  })

  it('does NOT add sq-still class when no attempt yet', () => {
    const widget = makeWidget()
    const { container } = render(
      <PronunciationCard widget={widget} isActive={false} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-still')).toBeFalsy()
  })
})

// ---------------------------------------------------------------------------
// PronunciationCard: skipped state
// ---------------------------------------------------------------------------

describe('PronunciationCard — skipped state', () => {
  it('does not render skip button after final_status=skipped', () => {
    const widget = makeWidget({ final_status: 'skipped' })
    render(
      <PronunciationCard widget={widget} isActive={false} onSkip={vi.fn()} />,
    )
    expect(screen.queryByRole('button', { name: /skip/i })).toBeFalsy()
  })
})

// ---------------------------------------------------------------------------
// PronunciationCard: done state
// ---------------------------------------------------------------------------

describe('PronunciationCard — done state', () => {
  it('shows "nailed it" when final_status=finished', () => {
    const unit = makeUnit('Zeit', 95)
    const widget = makeWidget({
      attempts: [makeAttempt([unit], 95, 'Well done!', true)],
      final_status: 'finished',
    })
    render(
      <PronunciationCard widget={widget} isActive={false} onSkip={vi.fn()} />,
    )
    expect(screen.getByText(/nailed it/i)).toBeTruthy()
  })

  it('does not show skip button after final_status=finished', () => {
    const unit = makeUnit('Zeit', 95)
    const widget = makeWidget({
      attempts: [makeAttempt([unit], 95, 'Well done!', true)],
      final_status: 'finished',
    })
    render(
      <PronunciationCard widget={widget} isActive={false} onSkip={vi.fn()} />,
    )
    expect(screen.queryByRole('button', { name: /skip/i })).toBeFalsy()
  })
})

// ---------------------------------------------------------------------------
// Azure score mapping (scoreClass thresholds)
// ---------------------------------------------------------------------------

describe('Azure score → color mapping', () => {
  it('maps score=80 + None → sq-good', () => {
    const unit = makeUnit('w', 80)
    const widget = makeWidget({
      reference_text: 'w',
      translation: 'w',
      attempts: [makeAttempt([unit], 80)],
    })
    const { container } = render(
      <PronunciationCard widget={widget} isActive={false} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-good')).toBeTruthy()
    expect(container.querySelector('.sq-almost')).toBeFalsy()
    expect(container.querySelector('.sq-missed')).toBeFalsy()
  })

  it('maps score=79 + None → sq-almost', () => {
    const unit = makeUnit('w', 79)
    const widget = makeWidget({
      reference_text: 'w',
      translation: 'w',
      attempts: [makeAttempt([unit], 79)],
    })
    const { container } = render(
      <PronunciationCard widget={widget} isActive={false} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-almost')).toBeTruthy()
    expect(container.querySelector('.sq-good')).toBeFalsy()
    expect(container.querySelector('.sq-missed')).toBeFalsy()
  })

  it('maps score=60 + None → sq-almost', () => {
    const unit = makeUnit('w', 60)
    const widget = makeWidget({
      reference_text: 'w',
      translation: 'w',
      attempts: [makeAttempt([unit], 60)],
    })
    const { container } = render(
      <PronunciationCard widget={widget} isActive={false} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-almost')).toBeTruthy()
  })

  it('maps score=59 + None → sq-missed', () => {
    const unit = makeUnit('w', 59)
    const widget = makeWidget({
      reference_text: 'w',
      translation: 'w',
      attempts: [makeAttempt([unit], 59)],
    })
    const { container } = render(
      <PronunciationCard widget={widget} isActive={false} onSkip={vi.fn()} />,
    )
    expect(container.querySelector('.sq-missed')).toBeTruthy()
  })
})

// ---------------------------------------------------------------------------
// findFix — fix list mapping
// ---------------------------------------------------------------------------

describe('findFix — Azure score to hint mapping', () => {
  it('returns z-ts fix for "Zeit" (z grapheme)', () => {
    const fix = findFix('Zeit', 'Zeit', 'Zeit')
    expect(fix).not.toBeNull()
    expect(fix?.id).toBe('z-ts')
    expect(fix?.reliable).toBe(true)
  })

  it('returns w-v fix for "Wasser" (w grapheme)', () => {
    const fix = findFix('Was', 'Wasser', 'Was')
    expect(fix).not.toBeNull()
    expect(fix?.id).toBe('w-v')
    expect(fix?.reliable).toBe(true)
  })

  it('returns ich-laut fix for syllable containing ch after soft vowel', () => {
    // "ich" — ch follows i, so it's ich-Laut
    const fix = findFix('ich', 'ich', 'ich')
    expect(fix?.id).toBe('ich-laut')
  })

  it('returns ach-laut fix for syllable containing ch after hard vowel', () => {
    // "nach" — ch follows a, so it's ach-Laut
    const fix = findFix('nach', 'Bach', 'nach')
    expect(fix?.id).toBe('ach-laut')
  })

  it('returns sp-shp fix for initial sp', () => {
    const fix = findFix('Spiel', 'Spiel', 'Spiel')
    expect(fix?.id).toBe('sp-shp')
    expect(fix?.reliable).toBe(true)
  })

  it('returns null for a word without a mapped pattern', () => {
    // "Mann" — no special consonant or vowel pattern in fix list
    const fix = findFix('Mann', 'Mann', 'Mann')
    expect(fix).toBeNull()
  })

  it('ö fix is NOT reliable (listen-and-compare)', () => {
    // Use 'kön' syllable from können — ö without a following ch to confuse the ch check
    // SOUND_FIXES iterates in order: long-oe is listed first, so it matches first
    const fix = findFix('können', 'können', 'kön')
    expect(fix?.id).toBe('long-oe')
    expect(fix?.reliable).toBe(false)
  })

  it('ü fix is NOT reliable (listen-and-compare)', () => {
    // "müde" — ü without a confounding ch
    const fix = findFix('müde', 'müde', 'mü')
    expect(fix?.id).toBe('long-ue')
    expect(fix?.reliable).toBe(false)
  })
})
