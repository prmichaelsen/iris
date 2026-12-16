/**
 * text-only-mode-live.spec.ts — live check of text-only mode (text input
 * mock option C, 2026-12-16) against https://askiris.chat with the shared
 * E2E account.
 *
 * Covers what the unit tests cannot:
 *  1. Mic gate (permission "prompt") shows "Type instead"; tapping it turns
 *     text-only mode on and opens the chat with the text footer.
 *  2. A typed turn round-trips through `text_input`: the learner bubble and
 *     an Iris reply appear, and no TTS audio frames are streamed.
 *  3. The setting persists server-side: after a reload the text footer is
 *     back and the gate never shows. Settings shows the switch on.
 *  4. Turning it off in Settings restores hold-to-talk.
 *  5. Mic permission "denied" also offers "Type instead" (no dead end).
 *  6. The text box computes to >= 16px.
 *
 * Screenshots (390x844) go to tests/e2e/screenshots/text-only-mode/.
 * Run: npx playwright test tests/e2e/text-only-mode-live.spec.ts
 */
import { test, expect, chromium, type Page, type BrowserContext } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript } from './voice-helpers'

const SHOTS = path.resolve('tests/e2e/screenshots/text-only-mode')
fs.mkdirSync(SHOTS, { recursive: true })

test.describe.configure({ mode: 'serial' })
test.setTimeout(150_000)

/** Make navigator.permissions report the given mic state. */
function permScript(state: 'prompt' | 'denied') {
  return (s: string) => {
    const orig = navigator.permissions?.query?.bind(navigator.permissions)
    ;(navigator.permissions as any).query = (desc: PermissionDescriptor) =>
      (desc as { name: string }).name === 'microphone'
        ? Promise.resolve({ state: s, onchange: null } as unknown as PermissionStatus)
        : orig!(desc)
    // getUserMedia refuses, as a denied / unavailable mic would.
    if (navigator.mediaDevices) {
      ;(navigator.mediaDevices as any).getUserMedia = () =>
        Promise.reject(new DOMException('denied', 'NotAllowedError'))
    }
  }
}

async function newCtx(state: 'prompt' | 'denied'): Promise<{ ctx: BrowserContext; page: Page }> {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  await ctx.addCookies([{
    name: 'iris_session', value: SESSION_COOKIE, domain: 'askiris.chat', path: '/',
    httpOnly: true, secure: true, sameSite: 'Lax',
  }])
  const page = await ctx.newPage()
  await page.addInitScript(wsAndAudioTapScript)
  await page.addInitScript(permScript(state), state)
  return { ctx, page }
}

async function setTextOnly(page: Page, on: boolean): Promise<void> {
  const ok = await page.evaluate(async (v) => {
    const r = await fetch('/api/settings', {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text_only_mode: v }),
    })
    try { localStorage.removeItem(Object.keys(localStorage).find((k) => k.startsWith('iris.textOnlyMode.')) ?? '') } catch {}
    return r.ok
  }, on)
  expect(ok).toBe(true)
}

test('gate "Type instead", typed round trip, persistence, Settings', async () => {
  const { ctx, page } = await newCtx('prompt')
  await page.goto(SITE, { waitUntil: 'domcontentloaded' })
  await setTextOnly(page, false)
  await page.reload({ waitUntil: 'domcontentloaded' })

  // 1. Gate with its skip option.
  const gate = page.getByRole('dialog', { name: 'Microphone access required' })
  await expect(gate).toBeVisible({ timeout: 20_000 })
  const skip = page.getByTestId('mic-gate-type-instead')
  await expect(skip).toBeVisible()
  await page.screenshot({ path: path.join(SHOTS, '3-mic-gate-type-instead.png') })
  await skip.click()
  await expect(gate).toBeHidden()
  const input = page.getByLabel('Message Iris')
  await expect(input).toBeVisible()
  await expect(page.getByTestId('v2-talk-button')).toHaveCount(0)
  await expect(page.locator('.live-toggle')).toHaveCount(0)

  // 6. 16px.
  const px = await input.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  expect(px).toBeGreaterThanOrEqual(16)

  // 2. Typed round trip.
  await expect(page.getByTestId('v2-status')).toHaveText('Idle', { timeout: 30_000 })
  const before = await page.evaluate(() => ({
    frames: (window as any).__irisBinaryFrames as number,
    msgs: ((window as any).__irisMessages as unknown[]).length,
  }))
  const typed = 'Wie sagt man umbrella auf Deutsch?'
  await input.fill(typed)
  await input.press('Enter')
  await expect(input).toHaveValue('')
  await expect(page.locator('.turn-user').filter({ hasText: typed }).last()).toBeVisible({ timeout: 15_000 })
  await page.waitForFunction(
    (n) => ((window as any).__irisMessages as Array<{ type?: string }>).slice(n).some((m) => m.type === 'done'),
    before.msgs, { timeout: 90_000 },
  )
  await expect(page.getByTestId('v2-status')).toHaveText('Idle', { timeout: 15_000 })
  const after = await page.evaluate((n) => ({
    frames: (window as any).__irisBinaryFrames as number,
    ttsMsgs: ((window as any).__irisMessages as Array<{ type?: string }>).slice(n)
      .filter((m) => m.type === 'tts_chunk' || m.type === 'audio' || m.type === 'tts_end').length,
  }), before.msgs)
  expect(after.frames - before.frames, 'no TTS audio frames in text-only mode').toBe(0)
  expect(after.ttsMsgs).toBe(0)
  const reply = page.locator('.turn-assistant').last()
  await expect(reply).toBeVisible()
  expect(((await reply.textContent()) ?? '').length).toBeGreaterThan(5)
  await page.mouse.move(5, 300)  // no hover popover in the shot
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(SHOTS, '2-text-only-chat.png') })

  // 3. Persists: reload, no gate, text footer, typed turn in history.
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('iris.textOnlyMode.')) localStorage.removeItem(k)
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByLabel('Message Iris')).toBeVisible({ timeout: 20_000 })
  await page.waitForTimeout(1500)
  await expect(gate).toBeHidden()
  await expect(page.locator('.turn-user').filter({ hasText: typed }).last()).toBeVisible({ timeout: 15_000 })

  await page.getByTestId('more-btn').click()
  await page.getByTestId('settings-btn').click()
  const sw = page.getByRole('switch', { name: 'Text-only mode' })
  await expect(sw).toHaveAttribute('aria-checked', 'true', { timeout: 10_000 })
  await page.screenshot({ path: path.join(SHOTS, '1-settings-text-only-on.png') })

  // 4. Off again: voice footer returns.
  await sw.click()
  await expect(sw).toHaveAttribute('aria-checked', 'false')
  await page.getByRole('button', { name: 'Close Settings' }).click()
  await expect(page.getByLabel('Message Iris')).toHaveCount(0)
  await expect(page.getByTestId('v2-talk-button')).toHaveCount(1)
  await ctx.close()
})

test('mic denied offers "Type instead"', async () => {
  const { ctx, page } = await newCtx('denied')
  await page.goto(SITE, { waitUntil: 'domcontentloaded' })
  await setTextOnly(page, false)
  await page.reload({ waitUntil: 'domcontentloaded' })
  const gate = page.getByRole('dialog', { name: 'Microphone access required' })
  await expect(gate).toBeVisible({ timeout: 20_000 })
  await expect(gate).toContainText('Microphone access was denied')
  await page.screenshot({ path: path.join(SHOTS, '4-mic-denied-type-instead.png') })
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/settings') && r.request().method() === 'POST')
  await page.getByTestId('mic-gate-type-instead').click()
  await saved
  await expect(gate).toBeHidden()
  await expect(page.getByLabel('Message Iris')).toBeVisible()
  // Leave the shared E2E account in voice mode for other specs.
  await setTextOnly(page, false)
  await ctx.close()
})

test('no Permissions API: a refused mic at hold-to-talk shows the gate with "Type instead"', async () => {
  const { ctx, page } = await newCtx('denied')
  // Like browsers without navigator.permissions: the gate starts hidden.
  await page.addInitScript(() => { Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true }) })
  await page.goto(SITE, { waitUntil: 'domcontentloaded' })
  await setTextOnly(page, false)
  await page.reload({ waitUntil: 'domcontentloaded' })
  const gate = page.getByRole('dialog', { name: 'Microphone access required' })
  const talk = page.getByTestId('v2-talk-button')
  await expect(page.getByTestId('v2-status')).toHaveText('Idle', { timeout: 30_000 })
  await expect(gate).toBeHidden()
  await talk.dispatchEvent('mousedown')
  await expect(gate).toBeVisible({ timeout: 10_000 })
  await expect(gate).toContainText('Microphone access was denied')
  await expect(page.getByTestId('v2-status')).toHaveText('Idle')
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/settings') && r.request().method() === 'POST')
  await page.getByTestId('mic-gate-type-instead').click()
  await saved
  await expect(page.getByLabel('Message Iris')).toBeVisible()
  await setTextOnly(page, false)
  await ctx.close()
})
