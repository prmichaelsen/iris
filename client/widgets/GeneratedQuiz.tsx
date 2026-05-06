import { useState } from 'react'
import type {
  GeneratedQuizWidget,
  GeneratedQuizItem,
  GeneratedQuizItemAnswer,
  GeneratedQuizItemResult,
} from '../../shared/types/widgets'

interface ActiveProps {
  widget: GeneratedQuizWidget
  onSubmit: (answers: GeneratedQuizItemAnswer[]) => void
}

export function GeneratedQuizActive({ widget, onSubmit }: ActiveProps) {
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Map<string, GeneratedQuizItemAnswer>>(
    new Map(),
  )
  const [draft, setDraft] = useState('')

  const item = widget.items[index]
  const isLast = index === widget.items.length - 1
  const submitted = answers.has(item?.item_id)

  const advance = (next: Map<string, GeneratedQuizItemAnswer>) => {
    if (isLast) {
      const ordered = widget.items
        .map((it) => next.get(it.item_id))
        .filter((a): a is GeneratedQuizItemAnswer => Boolean(a))
      setTimeout(() => onSubmit(ordered), 250)
    } else {
      setDraft('')
      setTimeout(() => setIndex((i) => i + 1), 250)
    }
  }

  const recordAnswer = (a: GeneratedQuizItemAnswer) => {
    const next = new Map(answers)
    next.set(a.item_id, a)
    setAnswers(next)
    advance(next)
  }

  const submitText = (kind: 'fill-blank' | 'freeform') => {
    if (!item) return
    const text = draft.trim()
    if (!text) return
    const a: GeneratedQuizItemAnswer =
      kind === 'fill-blank'
        ? { item_id: item.item_id, kind: 'fill-blank', typed_answer: text }
        : { item_id: item.item_id, kind: 'freeform', typed_answer: text }
    recordAnswer(a)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return
    if (item.kind === 'fill-blank') {
      e.preventDefault()
      submitText('fill-blank')
    } else if (item.kind === 'freeform') {
      e.preventDefault()
      submitText('freeform')
    }
  }

  if (!item) return null

  return (
    <div className="gq-widget">
      <div className="gq-header">
        <div className="gq-title">{widget.title}</div>
        <div className="gq-progress">
          {index + 1} / {widget.items.length}
        </div>
      </div>

      {renderItem(item, {
        submitted,
        draft,
        setDraft,
        onPick: recordAnswer,
        onKeyDown,
        onSubmitText: submitText,
      })}
    </div>
  )
}

interface ItemRenderArgs {
  submitted: boolean
  draft: string
  setDraft: (s: string) => void
  onPick: (a: GeneratedQuizItemAnswer) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void
  onSubmitText: (kind: 'fill-blank' | 'freeform') => void
}

function renderItem(item: GeneratedQuizItem, args: ItemRenderArgs) {
  if (item.kind === 'multiple-choice') {
    return (
      <>
        <div className="gq-prompt">{item.prompt}</div>
        <div className="gq-options">
          {item.options.map((opt, i) => (
            <button
              key={i}
              className="gq-option"
              disabled={args.submitted}
              onClick={() =>
                args.onPick({
                  item_id: item.item_id,
                  kind: 'multiple-choice',
                  selected_index: i,
                })
              }
            >
              {opt}
            </button>
          ))}
        </div>
      </>
    )
  }
  if (item.kind === 'fill-blank') {
    const parts = item.sentence.split('___')
    return (
      <>
        <div className="gq-sentence">
          {parts[0]}
          <span className="gq-blank">___</span>
          {parts[1]}
        </div>
        {item.hint && <div className="gq-hint">{item.hint}</div>}
        <div className="gq-input-row">
          <input
            type="text"
            className="gq-input"
            value={args.draft}
            disabled={args.submitted}
            onChange={(e) => args.setDraft(e.target.value)}
            onKeyDown={args.onKeyDown}
            placeholder="Type the missing word…"
            autoFocus
          />
          <button
            className="gq-submit"
            disabled={args.submitted || !args.draft.trim()}
            onClick={() => args.onSubmitText('fill-blank')}
          >
            next
          </button>
        </div>
      </>
    )
  }
  if (item.kind === 'gender-pick') {
    return (
      <>
        <div className="gq-prompt">Welcher Artikel?</div>
        <div className="gq-noun">{item.noun}</div>
        <div className="gq-options gq-options-articles">
          {(['der', 'die', 'das'] as const).map((article) => (
            <button
              key={article}
              className="gq-option"
              disabled={args.submitted}
              onClick={() =>
                args.onPick({
                  item_id: item.item_id,
                  kind: 'gender-pick',
                  selected_article: article,
                })
              }
            >
              {article}
            </button>
          ))}
        </div>
      </>
    )
  }
  // freeform
  return (
    <>
      <div className="gq-prompt">{item.prompt}</div>
      <div className="gq-input-row">
        <input
          type="text"
          className="gq-input"
          value={args.draft}
          disabled={args.submitted}
          onChange={(e) => args.setDraft(e.target.value)}
          onKeyDown={args.onKeyDown}
          placeholder="Type your answer…"
          autoFocus
        />
        <button
          className="gq-submit"
          disabled={args.submitted || !args.draft.trim()}
          onClick={() => args.onSubmitText('freeform')}
        >
          next
        </button>
      </div>
    </>
  )
}

interface ResultProps {
  widget: GeneratedQuizWidget
  items: GeneratedQuizItemResult[]
  score: number
  total: number
  onRetake?: () => void
}

export function GeneratedQuizResult({
  widget,
  items,
  score,
  total,
  onRetake,
}: ResultProps) {
  return (
    <div className="gq-widget gq-result">
      <div className="gq-header">
        <div className="gq-title">{widget.title}</div>
        <div className="gq-score">
          {score} / {total} <span className="gq-score-label">correct</span>
        </div>
      </div>
      <div className="gq-result-items">
        {items.map((r) => (
          <ResultRow key={r.item_id} result={r} />
        ))}
      </div>
      {onRetake && (
        <button className="gq-retake" onClick={onRetake}>
          retake
        </button>
      )}
    </div>
  )
}

function ResultRow({ result }: { result: GeneratedQuizItemResult }) {
  const cls = `gq-result-item ${result.correct ? 'gq-correct' : 'gq-incorrect'}`
  const mark = result.correct ? '✓' : '✗'

  if (result.kind === 'multiple-choice') {
    const picked = result.selected_index >= 0 ? result.options[result.selected_index] : '(no answer)'
    const correct = result.options[result.correct_index]
    return (
      <div className={cls}>
        <span className="gq-result-mark">{mark}</span>
        <div className="gq-result-body">
          <div className="gq-result-prompt">{result.prompt}</div>
          {!result.correct && (
            <div className="gq-result-correction">
              <span className="gq-result-user">{picked}</span>
              <span className="gq-result-arrow">→</span>
              <span className="gq-result-expected">{correct}</span>
            </div>
          )}
          {result.explanation && (
            <div className="gq-result-explanation">{result.explanation}</div>
          )}
        </div>
      </div>
    )
  }
  if (result.kind === 'fill-blank') {
    return (
      <div className={cls}>
        <span className="gq-result-mark">{mark}</span>
        <div className="gq-result-body">
          <div className="gq-result-sentence">
            {result.sentence.replace('___', `[${result.expected}]`)}
          </div>
          {!result.correct && (
            <div className="gq-result-correction">
              <span className="gq-result-user">{result.typed_answer || '(empty)'}</span>
              <span className="gq-result-arrow">→</span>
              <span className="gq-result-expected">{result.expected}</span>
            </div>
          )}
        </div>
      </div>
    )
  }
  if (result.kind === 'gender-pick') {
    return (
      <div className={cls}>
        <span className="gq-result-mark">{mark}</span>
        <div className="gq-result-body">
          <div className="gq-result-prompt">{result.noun}</div>
          {result.correct ? (
            <div className="gq-result-expected-only">{result.correct_article}</div>
          ) : (
            <div className="gq-result-correction">
              <span className="gq-result-user">{result.selected_article}</span>
              <span className="gq-result-arrow">→</span>
              <span className="gq-result-expected">{result.correct_article}</span>
            </div>
          )}
        </div>
      </div>
    )
  }
  // freeform
  return (
    <div className={cls}>
      <span className="gq-result-mark">{mark}</span>
      <div className="gq-result-body">
        <div className="gq-result-prompt">{result.prompt}</div>
        {!result.correct && (
          <div className="gq-result-correction">
            <span className="gq-result-user">{result.typed_answer || '(empty)'}</span>
            <span className="gq-result-arrow">→</span>
            <span className="gq-result-expected">{result.expected}</span>
          </div>
        )}
      </div>
    </div>
  )
}
