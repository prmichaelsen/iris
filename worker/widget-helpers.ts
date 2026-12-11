/// <reference types="@cloudflare/workers-types" />
/**
 * Widget session helpers shared between the v1 handleWebSocket handler
 * and the v2 IrisConversationDO.
 *
 * gradeWidgetItem — grade one item from any widget session type
 * computeFinalScore — compute fraction-correct score from widget_answers rows
 * buildWidgetResult — build the widget_result payload sent after widget_finish
 */

import Anthropic from '@anthropic-ai/sdk'
import type {
  GeneratedQuizItemAnswer,
  GeneratedQuizItemResult,
  ConjugationDrillVerb,
  ConjugationPerson,
  ConjugationFormResult,
} from '../shared/types/widgets'
import { CONJUGATION_PERSONS } from '../shared/types/widgets'
import {
  gradeItemAsync,
  normalizeGerman,
  gradeVerbForms,
  type QuizItemSpec,
} from './tools'

// Row type for widget_sessions D1 table.
export interface WidgetSessionRow {
  id: string
  conversation_id: string
  message_id: string
  type: string
  content: string
  status: 'in_progress' | 'finished' | 'abandoned'
  position: number
  current_item: number
  running_score: number | null
  score: number | null
  created_at: number
  finished_at: number | null
}

/** Grade one item from any widget session type. Returns null grading when
 *  not applicable (definition) or on failure. */
export async function gradeWidgetItem(
  sessionType: string,
  content: Record<string, unknown>,
  itemIndex: number,
  answer: unknown,
  anthropic: Anthropic,
): Promise<{ isCorrect: boolean | null; gradingData: Record<string, unknown> | null }> {
  try {
    if (sessionType === 'flashcard-matching') {
      const cards = content.cards as Array<{ card_id: string; options?: string[] }>
      const correctMap = content.correct_map as Record<
        string,
        { correct_index: number; correct_answer?: string; valid_answers?: string[] }
      >
      const card = cards?.[itemIndex]
      if (!card) return { isCorrect: null, gradingData: null }
      const ans = answer as { selected_index?: number }
      if (typeof ans?.selected_index !== 'number') return { isCorrect: null, gradingData: null }
      const info = correctMap[card.card_id]
      if (!info) return { isCorrect: null, gradingData: null }
      if (ans.selected_index === (info.correct_index ?? -2)) return { isCorrect: true, gradingData: null }
      const validAnswers = info.valid_answers
      if (validAnswers && validAnswers.length > 1) {
        const selectedOption = card.options?.[ans.selected_index]
        if (selectedOption) {
          const isCorrect = validAnswers.some(
            (va) => va.toLowerCase().trim() === selectedOption.toLowerCase().trim()
          )
          return { isCorrect, gradingData: null }
        }
      }
      return { isCorrect: false, gradingData: null }
    }
    if (sessionType === 'gender-pick') {
      const cards = content.cards as Array<{ card_id: string }>
      const correctMap = content.correct_map as Record<string, { article: string }>
      const card = cards?.[itemIndex]
      if (!card) return { isCorrect: null, gradingData: null }
      const ans = answer as { selected_article?: string }
      if (!ans?.selected_article) return { isCorrect: null, gradingData: null }
      return { isCorrect: ans.selected_article === correctMap[card.card_id]?.article, gradingData: null }
    }
    if (sessionType === 'fill-blank') {
      const cards = content.cards as Array<{ card_id: string }>
      const serverState = content.server_state as Record<string, { expected: string }>
      const card = cards?.[itemIndex]
      if (!card) return { isCorrect: null, gradingData: null }
      const expected = serverState?.[card.card_id]?.expected
      if (!expected) return { isCorrect: null, gradingData: null }
      const typed = (answer as { typed_answer?: string })?.typed_answer ?? ''
      return { isCorrect: normalizeGerman(typed) === normalizeGerman(expected), gradingData: null }
    }
    if (sessionType === 'generated-quiz') {
      const specs = content.specs as QuizItemSpec[]
      const spec = specs?.[itemIndex]
      if (!spec) return { isCorrect: null, gradingData: null }
      const result = await gradeItemAsync(
        spec,
        answer as GeneratedQuizItemAnswer | undefined,
        anthropic,
      )
      const gradingData: Record<string, unknown> = {
        verdict: result.correct ? 'correct' : (result as { almost?: boolean }).almost ? 'almost' : 'wrong',
        feedback: (result as { feedback?: string }).feedback ?? null,
      }
      if (result.kind === 'fill-blank' || result.kind === 'freeform' || result.kind === 'translate') {
        if (result.wrong_token_start !== undefined) gradingData.wrong_token_start = result.wrong_token_start
        if (result.wrong_token_end !== undefined) gradingData.wrong_token_end = result.wrong_token_end
        if (result.replacement) gradingData.replacement = result.replacement
        if (result.reason) gradingData.reason = result.reason
      }
      if (result.kind === 'translate') {
        const r = result as { also_correct?: string }
        if (r.also_correct) gradingData.also_correct = r.also_correct
      }
      return { isCorrect: result.correct, gradingData }
    }
    if (sessionType === 'flashcard-freeform') {
      const correctAnswer = content.correct_answer as string
      if (!correctAnswer) return { isCorrect: null, gradingData: null }
      const typed = (answer as { typed_answer?: string })?.typed_answer ?? ''
      const u = typed.toLowerCase().trim()
      const e = correctAnswer.toLowerCase().trim()
      return { isCorrect: u === e || u.includes(e) || e.includes(u), gradingData: null }
    }
    if (sessionType === 'conjugation') {
      const verbs = content.verbs as ConjugationDrillVerb[]
      const verb = verbs?.[itemIndex]
      if (!verb) return { isCorrect: null, gradingData: null }
      const ans = answer as { verb_id?: string; typed_forms?: Record<string, string> }
      if (!ans?.typed_forms) return { isCorrect: null, gradingData: null }
      const { correct, formResults } = gradeVerbForms(ans.typed_forms, verb.forms)
      // isCorrect = all 6 forms correct (strict); gradingData carries per-form breakdown
      return {
        isCorrect: correct === 6,
        gradingData: {
          correct_count: correct,
          total: 6,
          form_results: formResults,
        },
      }
    }
    return { isCorrect: null, gradingData: null }
  } catch {
    return { isCorrect: null, gradingData: null }
  }
}

/** Compute final score (fraction correct) from stored widget_answers rows. */
export async function computeFinalScore(
  db: D1Database,
  widgetId: string,
): Promise<number | null> {
  const result = await db
    .prepare(
      `SELECT CAST(SUM(is_correct) AS REAL) / NULLIF(COUNT(is_correct), 0) AS score
       FROM widget_answers WHERE widget_session_id = ? AND is_correct IS NOT NULL`,
    )
    .bind(widgetId)
    .first<{ score: number | null }>()
  return result?.score ?? null
}

/** Build the widget_result payload sent to the client after widget_finish. */
export async function buildWidgetResult(
  db: D1Database,
  session: WidgetSessionRow,
  finalScore: number | null,
): Promise<Record<string, unknown>> {
  const content = JSON.parse(session.content) as Record<string, unknown>
  const answersRes = await db
    .prepare(
      `SELECT item_index, answer, is_correct, grading_data
       FROM widget_answers WHERE widget_session_id = ? ORDER BY item_index ASC`,
    )
    .bind(session.id)
    .all<{ item_index: number; answer: string; is_correct: number | null; grading_data: string | null }>()
  const savedAnswers = (answersRes.results || []).map((a) => ({
    item_index: a.item_index,
    answer: JSON.parse(a.answer) as unknown,
    is_correct: a.is_correct === null ? null : a.is_correct === 1,
    grading_data: a.grading_data ? JSON.parse(a.grading_data) as Record<string, unknown> : null,
  }))

  const base = { type: 'widget_result', widget_id: session.id }

  if (session.type === 'flashcard-matching') {
    const cards = content.cards as Array<{ card_id: string; word: string; options: string[] }>
    const correctMap = content.correct_map as Record<string, { correct_index: number; correct_answer: string }>
    const cardResults = cards.map((card, i) => {
      const saved = savedAnswers.find((a) => a.item_index === i)
      return {
        card_id: card.card_id, word: card.word,
        correct_answer: correctMap[card.card_id]?.correct_answer ?? '',
        correct_index: correctMap[card.card_id]?.correct_index ?? 0,
        selected_index: (saved?.answer as { selected_index?: number })?.selected_index ?? -1,
        correct: saved?.is_correct ?? false,
      }
    })
    return { ...base, widget_type: 'flashcard-matching', score: cardResults.filter((c) => c.correct).length, total: cards.length, cards: cardResults }
  }
  if (session.type === 'gender-pick') {
    const cards = content.cards as Array<{ card_id: string; noun: string }>
    const correctMap = content.correct_map as Record<string, { article: string }>
    const cardResults = cards.map((card, i) => {
      const saved = savedAnswers.find((a) => a.item_index === i)
      return {
        card_id: card.card_id, noun: card.noun,
        correct_article: correctMap[card.card_id]?.article ?? 'der',
        selected_article: (saved?.answer as { selected_article?: string })?.selected_article ?? 'der',
        correct: saved?.is_correct ?? false,
      }
    })
    return { ...base, widget_type: 'gender-pick', score: cardResults.filter((c) => c.correct).length, total: cards.length, cards: cardResults }
  }
  if (session.type === 'fill-blank') {
    const cards = content.cards as Array<{ card_id: string; sentence: string }>
    const serverState = content.server_state as Record<string, { expected: string }>
    const cardResults = cards.map((card, i) => {
      const saved = savedAnswers.find((a) => a.item_index === i)
      return {
        card_id: card.card_id, sentence: card.sentence,
        expected: serverState?.[card.card_id]?.expected ?? '',
        typed_answer: (saved?.answer as { typed_answer?: string })?.typed_answer ?? '',
        correct: saved?.is_correct ?? false,
      }
    })
    return { ...base, widget_type: 'fill-blank', score: cardResults.filter((c) => c.correct).length, total: cards.length, cards: cardResults }
  }
  if (session.type === 'definition') {
    const cards = content.cards as Array<{ card_id: string; word: string }>
    const serverStateArr = content.server_state as Array<{ card_id: string; expected_meaning: string }>
    const stateMap = Object.fromEntries((serverStateArr || []).map((s) => [s.card_id, s.expected_meaning]))
    const cardResults = cards.map((card, i) => {
      const saved = savedAnswers.find((a) => a.item_index === i)
      return {
        card_id: card.card_id, word: card.word,
        user_answer: (saved?.answer as { answer?: string })?.answer ?? '',
        expected_meaning: stateMap[card.card_id] ?? '',
        correct: saved?.is_correct ?? false,
        feedback: '',
      }
    })
    return { ...base, widget_type: 'definition', score: cardResults.filter((c) => c.correct).length, total: cards.length, cards: cardResults }
  }
  if (session.type === 'flashcard-freeform') {
    const word = content.word as string
    const correctAnswer = content.correct_answer as string
    const saved = savedAnswers[0]
    const isCorrect = saved?.is_correct ?? false
    return {
      ...base, widget_type: 'flashcard-freeform', score: isCorrect ? 1 : 0, total: 1,
      word, correct_answer: correctAnswer,
      user_answer: (saved?.answer as { typed_answer?: string })?.typed_answer ?? '',
      correct: isCorrect, grading_method: 'exact',
    }
  }
  if (session.type === 'generated-quiz') {
    const specs = content.specs as QuizItemSpec[]
    const items = (specs || []).map((spec, i) => {
      const saved = savedAnswers.find((a) => a.item_index === i)
      const ans = saved?.answer as GeneratedQuizItemAnswer | undefined
      const isCorrect = saved?.is_correct ?? false
      const gd = saved?.grading_data ?? null
      const isAlmost = (gd?.verdict as string | undefined) === 'almost'
      if (spec.kind === 'multiple-choice') {
        return {
          item_id: spec.item_id, kind: 'multiple-choice', prompt: spec.prompt,
          options: spec.options, correct_index: spec.correct_index,
          selected_index: (ans && ans.kind === 'multiple-choice') ? ans.selected_index : -1,
          correct: isCorrect, explanation: spec.explanation,
        }
      }
      if (spec.kind === 'fill-blank') {
        return {
          item_id: spec.item_id, kind: 'fill-blank', sentence: spec.sentence,
          expected: spec.expected,
          typed_answer: (ans && ans.kind === 'fill-blank') ? ans.typed_answer : '',
          correct: isCorrect, almost: isAlmost || undefined,
          feedback: (gd?.feedback as string | undefined) || undefined,
          wrong_token_start: gd?.wrong_token_start as number | undefined,
          wrong_token_end: gd?.wrong_token_end as number | undefined,
          replacement: gd?.replacement as string | undefined,
          reason: gd?.reason as string | undefined,
        }
      }
      if (spec.kind === 'gender-pick') {
        return {
          item_id: spec.item_id, kind: 'gender-pick', noun: spec.noun,
          correct_article: spec.correct_article,
          selected_article: (ans && ans.kind === 'gender-pick') ? ans.selected_article : 'der',
          correct: isCorrect,
        }
      }
      if (spec.kind === 'translate') {
        return {
          item_id: spec.item_id, kind: 'translate',
          direction: spec.direction, source: spec.source, reference: spec.reference,
          typed_answer: (ans && ans.kind === 'translate') ? ans.typed_answer : '',
          correct: isCorrect, almost: isAlmost || undefined,
          feedback: (gd?.feedback as string | undefined) || undefined,
          wrong_token_start: gd?.wrong_token_start as number | undefined,
          wrong_token_end: gd?.wrong_token_end as number | undefined,
          replacement: gd?.replacement as string | undefined,
          reason: gd?.reason as string | undefined,
          also_correct: gd?.also_correct as string | undefined,
        }
      }
      return {
        item_id: spec.item_id, kind: 'freeform', prompt: spec.prompt,
        expected: spec.expected,
        typed_answer: (ans && ans.kind === 'freeform') ? ans.typed_answer : '',
        correct: isCorrect, almost: isAlmost || undefined,
        feedback: (gd?.feedback as string | undefined) || undefined,
        wrong_token_start: gd?.wrong_token_start as number | undefined,
        wrong_token_end: gd?.wrong_token_end as number | undefined,
        replacement: gd?.replacement as string | undefined,
        reason: gd?.reason as string | undefined,
      }
    })
    const correctCount = items.filter((it) => it.correct).length
    return { ...base, widget_type: 'generated-quiz', score: correctCount, total: items.length, items }
  }
  if (session.type === 'conjugation') {
    const verbs = content.verbs as ConjugationDrillVerb[]
    const verbResults = verbs.map((verb, i) => {
      const saved = savedAnswers.find((a) => a.item_index === i)
      const gd = saved?.grading_data ?? null
      const typedForms = (saved?.answer as { typed_forms?: Record<string, string> })?.typed_forms ?? {}
      // Re-derive per-form results from grading_data or recompute
      let formResults: ConjugationFormResult[]
      let correctCount = 0
      if (gd?.form_results) {
        formResults = gd.form_results as ConjugationFormResult[]
        correctCount = formResults.filter((r) => r.correct).length
      } else {
        // Recompute from stored forms (fallback if grading_data missing)
        const { correct, formResults: computed } = gradeVerbForms(typedForms, verb.forms)
        formResults = computed
        correctCount = correct
      }
      return {
        verb_id: verb.verb_id,
        infinitive: verb.infinitive,
        score: correctCount,
        total: 6,
        form_results: formResults,
      }
    })
    const totalCorrect = verbResults.reduce((s, r) => s + r.score, 0)
    return {
      ...base,
      widget_type: 'conjugation',
      score: totalCorrect,
      total: verbs.length * 6,
      verb_results: verbResults,
    }
  }
  return { ...base, total: 0 }
}
