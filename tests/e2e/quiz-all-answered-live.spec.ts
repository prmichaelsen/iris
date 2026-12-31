/* @scry.entry
id: code.iris-quiz-all-answered-live-spec~1af79de3
kind: code
status: active
weight: 0.5
tags: ["topic:iris", "iris", "topic:quiz", "quiz", "topic:testing", "testing"]
summary: >
  Live check on askiris.chat with the shared E2E account, phone size: a quiz is answered in full over the socket with no widget_finish (the state that read "6/5 questions"), then the page is reloaded. The card must show the score, and Iris must not speak about it. Also: 6/5 questions, lost widget_finish, quiet finish, resume.
rationale: >
  Checks the real server path: stored answers, resume, quiet finish and the result.
applies: >
  verifying a deploy that changes how iris resumes or finishes a quiz
seeded_questions:
  - "How do I check the 6/5 quiz card fix on production?"
  - "live quiz all answered resume spec"
@scry.entry.end */
import { test, expect, chromium } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript, navigateAndConnect, sendText, resetConversation } from './voice-helpers'

const SHOTS = path.resolve('tests/e2e/screenshots/quiz-all-answered')
fs.mkdirSync(SHOTS, { recursive: true })
test.setTimeout(240_000)

test('a quiz with every question answered shows its score after a reload', async () => {
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  await ctx.addCookies([{
    name: 'iris_session', value: SESSION_COOKIE, domain: 'askiris.chat', path: '/',
    httpOnly: true, secure: true, sameSite: 'Lax',
  }])
  await ctx.addInitScript(wsAndAudioTapScript)
  const page = await ctx.newPage()
  console.log('site', SITE)
  await navigateAndConnect(page)
  await resetConversation(page)

  await sendText(page, 'Start a short quiz with 3 multiple choice questions about the home.')
  const card = page.locator('.quiz-entry').last()
  await card.waitFor({ state: 'visible', timeout: 90_000 })
  await page.waitForTimeout(8_000)

  // Answer every item and send no widget_finish.
  const widget = await page.evaluate(() => {
    const msgs = (window as unknown as { __irisMessages: Array<{ type: string; widget?: { type: string; widget_id: string; items: Array<{ kind: string }> } }> }).__irisMessages
    return msgs.filter((m) => m.type === 'widget' && m.widget?.type === 'generated-quiz').pop()!.widget!
  })
  const total = widget.items.length
  console.log('quiz', widget.widget_id, total, widget.items.map((i) => i.kind).join(','))
  await page.evaluate(({ id, items }) => {
    const send = (window as unknown as { __sendToIris: (m: object) => boolean }).__sendToIris
    items.forEach((item, i) => {
      const answer = item.kind === 'multiple-choice' ? { kind: item.kind, item_id: item.item_id, selected_index: 0 }
        : item.kind === 'gender-pick' ? { kind: item.kind, item_id: item.item_id, selected_article: 'der' }
        : { kind: item.kind, item_id: item.item_id, typed_answer: 'Haus' }
      send({ type: 'widget_answer', widget_id: id, item_index: i, client_answer_id: `${id}-${i}`, answer })
    })
  }, { id: widget.widget_id, items: widget.items as Array<{ kind: string; item_id: string }> })
  await page.waitForTimeout(8_000)

  await page.reload()
  await navigateAndConnect(page)
  const after = page.locator('.quiz-entry').last()
  await after.waitFor({ state: 'visible', timeout: 30_000 })
  await expect(after.locator('.quiz-entry-meta')).toHaveText(new RegExp(`^\\d/${total} correct`), { timeout: 30_000 })
  await page.waitForTimeout(10_000)
  const meta = await after.locator('.quiz-entry-meta').textContent()
  const spoken = await page.evaluate(() =>
    (window as unknown as { __irisMessages: Array<{ type: string }> }).__irisMessages
      .filter((m) => m.type === 'transcript_delta' || m.type === 'text_delta' || m.type === 'done').length)
  console.log('card', meta, 'turn messages after reload', spoken)
  await after.scrollIntoViewIfNeeded()
  await page.screenshot({ path: path.join(SHOTS, 'card-after-reload-phone.png') })
  expect(spoken).toBe(0)

  // A second reload reads the stored result from history.
  await page.reload()
  await navigateAndConnect(page)
  await expect(page.locator('.quiz-entry').last().locator('.quiz-entry-meta')).toHaveText(meta!, { timeout: 30_000 })
  await browser.close()
})
