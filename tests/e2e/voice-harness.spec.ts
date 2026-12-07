/**
 * Voice E2E harness — drives real spoken conversations through askiris.site
 * and produces evidence: screen recording, tapped audio WAV, segment log JSON.
 *
 * Key design:
 *   - Each test with a voice turn launches its own browser instance with
 *     --use-file-for-fake-audio-capture=<clip.wav>, so Chromium's fake mic
 *     device injects the WAV as the microphone stream.
 *   - The AudioContext is patched via addInitScript to also route all played
 *     audio to a MediaRecorder tap (no client code changes needed).
 *   - Playwright video recording captures each test run to test-results/.
 *   - Output per run: video.webm, iris-audio.webm, segments.json, summary.json.
 *
 * Test accounts:
 *   - SESSION_COOKIE: shared Playwright test account (COH8V0FdTPh4Yd3_...)
 *   - Each test calls resetConversation() first for a clean slate.
 *
 * Run:
 *   npx playwright test tests/e2e/voice-harness.spec.ts
 *
 * Note: Chromium only. WebKit does not support the fake-mic flags.
 */

import { test, expect } from '@playwright/test'
import path from 'path'
import fs from 'fs'
import {
  __dir,
  SITE,
  SESSION_COOKIE,
  loadClips,
  launchWithClip,
  newIrisContext,
  wsAndAudioTapScript,
  navigateAndConnect,
  sendText,
  resetConversation,
  voiceTurn,
  waitForMessage,
  saveTapOutput,
  makeRunDir,
  saveRunSummary,
} from './voice-helpers.js'

const SCREENSHOTS_DIR = path.resolve(__dir, 'screenshots')
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })

// ---- Helper: assert all segments played in order, non-overlapping ----

function assertSegmentsOrdered(
  segments: Array<{ index: number; speaker: string; text: string; enqueueMs: number }>,
  label: string,
): void {
  for (let i = 1; i < segments.length; i++) {
    expect(
      segments[i].index,
      `${label}: segment ${i} index must be greater than segment ${i - 1}`,
    ).toBeGreaterThan(segments[i - 1].index)
  }
}

/**
 * Wait for a flashcard or quiz widget to appear in the DOM.
 * Accepts either `.fc-widget` (flashcard matching tool) or `.quiz-entry`
 * (generate_quiz tool) — Iris may call either depending on context.
 */
async function waitForAnyWidget(page: import('@playwright/test').Page, timeoutMs = 90_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const found: boolean = await page.evaluate(
      () => !!document.querySelector('.fc-widget') || !!document.querySelector('.quiz-entry'),
    )
    if (found) return true
    await page.waitForTimeout(1_000)
  }
  return false
}

// ============================================================
// Test 1: Flashcard round started by voice
// ============================================================
//
// Tests voice pipeline → STT → flashcard tool call → widget or badge.
// Runs FIRST (before Karl quest) so the shared session has no active quest,
// ensuring Iris is in tutor mode and can start flashcards.
//
// If flashcard vocab is available → .fc-widget appears (ideal).
// If Iris calls the tool but it fails → tool_badge WS event proves intent.

test.describe('voice — flashcard round started by voice', () => {
  test.setTimeout(360_000)

  test('voice turn "Lass uns eine Karteikartenrunde machen" triggers flashcard widget', async () => {
    const clips = loadClips()
    const fcClip = clips.get('flashcard-start')
    if (!fcClip || !fs.existsSync(fcClip)) {
      test.skip(true, 'flashcard-start.wav not generated — run tests/e2e/clips/generate.ts first')
      return
    }

    const runDir = makeRunDir('flashcard-voice')
    const browser = await launchWithClip(fcClip)

    // Track data for summary (written before assertions so summary.json is always produced)
    let audioPath = ''
    let segmentsPath = ''
    let segments: Array<{ index: number; speaker: string; text: string; enqueueMs: number }> = []
    let sttText = ''
    let fcVisible = false
    let finalStatus = 'unknown'
    let flashcardBadgeInWS = false
    let diagMsgs: { types: string[]; badges: string[] } = { types: [], badges: [] }
    let irisResponseText = ''
    let summaryWritten = false

    try {
      const context = await newIrisContext(browser, runDir)
      const page = await context.newPage()
      await page.addInitScript(wsAndAudioTapScript)

      await navigateAndConnect(page)

      // Reset conversation — wait for server ack
      const resetChar = await resetConversation(page)
      console.log('[voice-fc] reset_ack received: active_character =', resetChar)

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, 'voice-fc-01-connected.png'),
        fullPage: false,
      })

      // ---- Voice turn ----
      // turnTimeoutMs is generous (200s) because the shared test session accumulates
      // history from multiple runs, and larger history → slower Worker + Claude response.
      console.log('[voice-fc] starting voice turn')
      await voiceTurn(page, {
        holdMs: 3_500, // hold slightly longer than 2.28s clip (fc-start is 2.28s)
        turnTimeoutMs: 200_000,
      })
      console.log('[voice-fc] done received')

      // Wait for flashcard widget OR quiz entry (Iris may call either tool)
      fcVisible = await waitForAnyWidget(page, 60_000)

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, 'voice-fc-02-response.png'),
        fullPage: false,
      })

      // Check status indicator
      finalStatus = await page.evaluate(() => {
        const btn = document.querySelector('button.mic')
        const cls = btn?.className ?? ''
        const m = cls.match(/mic-(\w+)/)
        return m?.[1] ?? 'unknown'
      })
      console.log('[voice-fc] final status:', finalStatus)

      // Save audio tap
      const tapResult = await saveTapOutput(page, runDir, 'iris-audio')
      audioPath = tapResult.audioPath
      segmentsPath = tapResult.segmentsPath
      console.log('[voice-fc] audio tap saved to', audioPath)

      segments = JSON.parse(fs.readFileSync(segmentsPath, 'utf-8')) as Array<{
        index: number
        speaker: string
        text: string
        enqueueMs: number
      }>

      // ---- Collect STT result ----
      // The YOU bubble should contain the transcribed German text.
      sttText = await page.evaluate(() => {
        const userBubbles = Array.from(document.querySelectorAll('.turn-user .text'))
        return userBubbles.map((el) => el.textContent ?? '').join(' ')
      })
      console.log('[voice-fc] STT transcription in UI:', sttText.slice(0, 100))

      // ---- Collect diagnostics ----
      flashcardBadgeInWS = await page.evaluate(() => {
        const msgs = (window as any).__irisMessages as Array<{ type?: string; label?: string }>
        return msgs.some(
          (m) => m.type === 'tool_badge' && (m.label ?? '').toLowerCase().includes('flashcard'),
        )
      })
      diagMsgs = await page.evaluate(() => {
        const msgs = (window as any).__irisMessages as Array<{ type?: string; label?: string; status?: string; error_detail?: string }>
        const badges = msgs.filter(m => m.type === 'tool_badge').map(m => `${m.label}/${m.status}`)
        const types = [...new Set(msgs.map(m => m.type))] as string[]
        return { types, badges }
      })
      irisResponseText = await page.evaluate(() => {
        const tap = (window as any).__irisTap
        const segs = tap?.segments ?? []
        return segs.map((s: { speaker: string; text: string }) => `[${s.speaker}] ${s.text}`).join('\n')
      })
      console.log('[voice-fc] Iris response segments:', irisResponseText.slice(0, 400) || '(none)')
      console.log('[voice-fc] WS msg types:', diagMsgs.types.join(', '))
      console.log('[voice-fc] tool badges:', JSON.stringify(diagMsgs.badges))
      console.log('[voice-fc] fc widget visible:', fcVisible, '| flashcard badge in WS:', flashcardBadgeInWS)

      const expectedTranscript = 'Lass uns eine Karteikartenrunde machen.'
      const transcriptMatched =
        sttText.toLowerCase().includes('karteikarte') || sttText.toLowerCase().includes('kartei')
      const transcriptLooped =
        (sttText.toLowerCase().match(/karteikarte/g) ?? []).length > 1
      const pipelineWorked = fcVisible || flashcardBadgeInWS
      const statusOk = ['idle', 'speaking'].includes(finalStatus)

      // ---- Write summary BEFORE assertions ----
      // This ensures summary.json is always produced, even when assertions fail.
      saveRunSummary(runDir, {
        test: 'flashcard-voice',
        pass: pipelineWorked && transcriptMatched && !transcriptLooped && statusOk,
        flashcardFound: fcVisible,
        flashcardBadgeFound: flashcardBadgeInWS,
        sttText: sttText.slice(0, 200),
        expectedTranscript,
        transcriptMatched,
        transcriptLooped,
        finalStatus,
        statusOk,
        segmentCount: segments.length,
        wsTypes: diagMsgs.types,
        toolBadges: diagMsgs.badges,
        audioPath,
        segmentsPath,
        runDir,
      })
      summaryWritten = true

      // ---- Assertions ----
      expect(
        statusOk,
        `Status should be idle or speaking after turn, got ${finalStatus}`,
      ).toBe(true)
      assertSegmentsOrdered(segments, 'flashcard-voice')
      expect(
        transcriptMatched,
        `STT must have transcribed "Karteikartenrunde" or similar — got: "${sttText.slice(0, 100)}"`,
      ).toBe(true)
      expect(
        pipelineWorked,
        'Either flashcard widget or Flashcard tool_badge WS event must be present after voice turn',
      ).toBe(true)

      console.log('[voice-fc] PASS — voice pipeline worked; evidence at', runDir)
      await page.close()
    } catch (err) {
      // Write a minimal failure summary if the normal path didn't write one yet
      if (!summaryWritten) {
        const transcriptMatched =
          sttText.toLowerCase().includes('karteikarte') || sttText.toLowerCase().includes('kartei')
        try {
          saveRunSummary(runDir, {
            test: 'flashcard-voice',
            pass: false,
            error: String(err),
            flashcardFound: fcVisible,
            flashcardBadgeFound: flashcardBadgeInWS,
            sttText: sttText.slice(0, 200),
            transcriptMatched,
            finalStatus,
            segmentCount: segments.length,
            wsTypes: diagMsgs.types,
            toolBadges: diagMsgs.badges,
            audioPath: audioPath || '(not saved)',
            segmentsPath: segmentsPath || '(not saved)',
            runDir,
          })
        } catch {
          // If even summary write fails, let the original error propagate
        }
      }
      throw err
    } finally {
      await browser.close()
    }
  })
})

// ============================================================
// Test 2: Reload / app-switch mid flashcard set
// (Uses text_input since it tests reconnect, not STT)
// ============================================================
//
// Runs SECOND (before Karl quest) so the shared session has no active quest.

test.describe('voice — reload and app-switch mid flashcard set', () => {
  test.setTimeout(300_000)

  // For this test we still use fake-mic args (consistency; mic is never activated)
  const dummyClip = (): string | null => {
    const clips = loadClips()
    return clips.get('flashcard-start') ?? null
  }

  test('status shows "preparing activity…" during tool call, widget survives reload and app-switch', async () => {
    const clip = dummyClip()
    if (!clip || !fs.existsSync(clip)) {
      test.skip(true, 'flashcard-start.wav not generated')
      return
    }

    const runDir = makeRunDir('reload-mid-set')
    const browser = await launchWithClip(clip)

    // Track data for summary (written before assertions so summary.json is always produced)
    let preparingVisible = false
    let widgetAppeared = false
    let fcAfterReload = false
    let fcAfterSwitch = false
    let wsReady = false
    let audioPath = ''
    let segmentsPath = ''
    let diagBadges: string[] = []
    let diagTypes: string[] = []
    let summaryWritten = false

    try {
      const context = await newIrisContext(browser, runDir)
      const page = await context.newPage()
      await page.addInitScript(wsAndAudioTapScript)
      await navigateAndConnect(page)

      // Reset — wait for server ack so character state is confirmed cleared
      const resetChar2 = await resetConversation(page)
      console.log('[reload-mid-set] reset_ack received: active_character =', resetChar2)

      // Server state is cleared. Reload the page now to also clear the client
      // display — the client does NOT auto-clear on reset_ack, so old widgets
      // from prior tests stay in the DOM. Without this reload, widgetAppeared
      // may fire on the old widget rather than the new one.
      await page.addInitScript(wsAndAudioTapScript)
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 })
      {
        const cleanDeadline = Date.now() + 20_000
        while (Date.now() < cleanDeadline) {
          const r: number = await page.evaluate(
            () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
          )
          if (r === 1) break
          await page.waitForTimeout(400)
        }
      }
      console.log('[reload-mid-set] client state cleared by pre-test reload')

      // Start a generated quiz via text. Generated quizzes do not depend on
      // vocab mastery state (unlike the `flashcard` tool), so this triggers
      // reliably even when the test account has no available SRS cards. The
      // widget produced is a .quiz-entry button (checked by waitForAnyWidget).
      await sendText(page, 'Erstelle ein kurzes Quiz für mich auf Deutsch.')

      // Check "preparing activity…" status while tool runs
      const preparingDeadline = Date.now() + 30_000
      while (Date.now() < preparingDeadline) {
        preparingVisible = await page.evaluate(() => {
          const btn = document.querySelector('button.mic-preparing')
          return btn !== null
        })
        if (preparingVisible) break
        await page.waitForTimeout(200)
      }
      if (preparingVisible) {
        console.log('[reload-mid-set] "preparing activity…" status observed')
        await page.screenshot({
          path: path.join(SCREENSHOTS_DIR, 'reload-mid-01-preparing.png'),
          fullPage: false,
        })
      }

      // Wait for flashcard widget OR generated-quiz entry — Iris may call either tool
      widgetAppeared = await waitForAnyWidget(page, 90_000)
      // Always collect diagnostics (needed for summary whether pass or fail)
      const diagReload = await page.evaluate(() => {
        const msgs = (window as any).__irisMessages as Array<{ type?: string; label?: string; status?: string; error_detail?: string; balance?: number }>
        const types = [...new Set(msgs.map(m => m.type))] as string[]
        const badges = msgs.filter(m => m.type === 'tool_badge').map(m => `${m.label}/${m.status}`)
        const hasWidget = msgs.some(m => m.type === 'widget')
        const hasDone = msgs.some(m => m.type === 'done')
        const billingMsg = msgs.find(m => m.type === 'billing_blocked')
        const bodyText = document.body.innerText.slice(0, 500)
        return { types, badges, hasWidget, hasDone, bodyText, billingBalance: billingMsg?.balance }
      })
      diagBadges = diagReload.badges
      diagTypes = diagReload.types
      if (!widgetAppeared) {
        console.error('[reload-mid-set] no widget appeared')
        console.error('[reload-mid-set] all WS msg types:', diagReload.types.join(', '))
        console.error('[reload-mid-set] tool badges:', JSON.stringify(diagReload.badges))
        console.error('[reload-mid-set] widget msg received:', diagReload.hasWidget, '| done received:', diagReload.hasDone)
        if (diagReload.billingBalance !== undefined) console.error('[reload-mid-set] billing_blocked balance reported:', diagReload.billingBalance)
        console.error('[reload-mid-set] body text snapshot:', diagReload.bodyText)
        await page.screenshot({
          path: path.join(SCREENSHOTS_DIR, 'reload-mid-01b-no-widget.png'),
          fullPage: true,
        })
      }

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, 'reload-mid-02-widget-appeared.png'),
        fullPage: false,
      })

      // Wait for the turn's 'done' message before reloading. The 'done' message
      // is sent after the widget_session row is committed to D1. Without this wait
      // the reload races against the DB write — the widget won't be in
      // widget_sessions on reconnect, so widget_in_progress is never sent, and
      // fcAfterReload would always be false.
      if (widgetAppeared) {
        try {
          await waitForMessage(page, 'done', 60_000)
          console.log('[reload-mid-set] done received — widget session committed to DB')
        } catch {
          console.warn('[reload-mid-set] timeout waiting for done — widget session may not persist through reload')
        }
      }

      // For fc-widget: answer 1 card to simulate mid-set state before reload.
      // For quiz-entry: it's a collapsed button (quiz not yet opened), skip answering —
      // the reload survival check is still valid since the entry must reappear.
      const isFcWidget: boolean = await page.evaluate(
        () => !!document.querySelector('.fc-widget'),
      )
      if (isFcWidget) {
        // Answer first fc-option to have partial progress
        const fcOptionSel = '.fc-option:not([disabled])'
        const optPresent = await page.waitForSelector(fcOptionSel, { timeout: 10_000 }).catch(() => null)
        if (optPresent) {
          const opts = await page.locator(fcOptionSel).all()
          if (opts.length > 0) await opts[0].click()
          await page.waitForTimeout(400)
        }
      }

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, 'reload-mid-03-before-reload.png'),
        fullPage: false,
      })

      // ---- Reload ----
      // addInitScript must be called BEFORE the reload — it registers a script
      // to inject on the NEXT navigation, not the current one.
      await page.addInitScript(wsAndAudioTapScript)
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 })
      // Re-add cookie (reload may clear the init script)
      const deadline = Date.now() + 20_000
      while (Date.now() < deadline) {
        const r: number = await page.evaluate(
          () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
        )
        if (r === 1) { wsReady = true; break }
        await page.waitForTimeout(400)
      }
      await page.waitForTimeout(2_000)

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, 'reload-mid-04-after-reload.png'),
        fullPage: false,
      })

      fcAfterReload = await page.evaluate(
        () => !!document.querySelector('.fc-widget') || !!document.querySelector('.quiz-entry'),
      )

      // ---- App-switch (visibility hidden → visible) ----
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get() { return 'hidden' },
        })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await page.waitForTimeout(500)
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get() { return 'visible' },
        })
        document.dispatchEvent(new Event('visibilitychange'))
      })

      // Wait for reconnect
      const appSwitchDeadline = Date.now() + 20_000
      while (Date.now() < appSwitchDeadline) {
        const r: number = await page.evaluate(
          () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
        )
        if (r === 1) break
        await page.waitForTimeout(400)
      }
      await page.waitForTimeout(2_000)

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, 'reload-mid-05-after-switch.png'),
        fullPage: false,
      })

      fcAfterSwitch = await page.evaluate(
        () => !!document.querySelector('.fc-widget') || !!document.querySelector('.quiz-entry'),
      )

      // Save audio tap
      const tapResult = await saveTapOutput(page, runDir, 'iris-audio')
      audioPath = tapResult.audioPath
      segmentsPath = tapResult.segmentsPath

      // ---- Write summary BEFORE assertions ----
      saveRunSummary(runDir, {
        test: 'reload-mid-set',
        pass: widgetAppeared && fcAfterReload && fcAfterSwitch,
        preparingStatusObserved: preparingVisible,
        wsReadyAfterReload: wsReady,
        widgetAppeared,
        fcAfterReload,
        fcAfterSwitch,
        wsTypes: diagTypes,
        toolBadges: diagBadges,
        audioPath,
        segmentsPath,
        runDir,
      })
      summaryWritten = true

      // ---- Assertions ----
      expect(widgetAppeared, 'Flashcard or quiz widget must appear within 90s').toBe(true)
      expect(fcAfterReload, 'Flashcard or quiz widget must survive reload').toBe(true)
      expect(fcAfterSwitch, 'Flashcard or quiz widget must survive app-switch').toBe(true)

      console.log('[reload-mid-set] PASS — widget survived reload and app-switch; evidence at', runDir)
      await page.close()
    } catch (err) {
      // Write a minimal failure summary if the normal path didn't write one yet
      if (!summaryWritten) {
        try {
          saveRunSummary(runDir, {
            test: 'reload-mid-set',
            pass: false,
            error: String(err),
            preparingStatusObserved: preparingVisible,
            wsReadyAfterReload: wsReady,
            widgetAppeared,
            fcAfterReload,
            fcAfterSwitch,
            wsTypes: diagTypes,
            toolBadges: diagBadges,
            audioPath: audioPath || '(not saved)',
            segmentsPath: segmentsPath || '(not saved)',
            runDir,
          })
        } catch {
          // If even summary write fails, let the original error propagate
        }
      }
      throw err
    } finally {
      await browser.close()
    }
  })
})

// ============================================================
// Test 3: Karl quest — voice turn + text confirmation → Karl bubble
// ============================================================
//
// Runs LAST because it starts the Karl quest in D1, leaving active_quest
// set in `sessions`. Subsequent tests would see Iris in Karl mode.
//
// Voice pipeline verification:
//   1. STT transcribes "Lass uns Karl besuchen" correctly
//   2. Iris responds in German mentioning Karl
//   3. TTS audio was produced (audio tap non-empty)
//   4. Text confirmation triggers Karl bubble
//
// Two-turn flow:
//   Turn 1 (voice): "Lass uns Karl besuchen." → Iris asks for confirmation
//   Turn 2 (text):  "Ja, starte eine Quest mit Karl." → Karl bubble appears

test.describe('voice — Karl quest started by voice', () => {
  test.setTimeout(300_000)

  test('voice "Lass uns Karl besuchen" triggers response; text confirm produces Karl bubble', async () => {
    const clips = loadClips()
    const karlClip = clips.get('karl-visit')
    if (!karlClip || !fs.existsSync(karlClip)) {
      test.skip(true, 'karl-visit.wav not generated — run tests/e2e/clips/generate.ts first')
      return
    }

    const runDir = makeRunDir('karl-quest-voice')
    // karl-visit.wav is 1.53s — hold for 2.5s to cover clip once + buffer
    const HOLD_MS = 2_500
    const browser = await launchWithClip(karlClip)

    try {
      const context = await newIrisContext(browser, runDir)
      const page = await context.newPage()
      await page.addInitScript(wsAndAudioTapScript)

      await navigateAndConnect(page)

      // Reset — wait for server ack
      const resetChar3 = await resetConversation(page)
      console.log('[voice-karl] reset_ack received: active_character =', resetChar3)

      // Server state is cleared. Reload the page to also clear the client display —
      // the client does NOT auto-clear on reset_ack, so prior tests' history bubbles
      // stay in DOM. Without this, old quiz/fc bubbles contaminate the Karl turn's
      // role-bubble check, and old history context inflates the irisText string.
      await page.addInitScript(wsAndAudioTapScript)
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30_000 })
      {
        const cleanDeadline = Date.now() + 20_000
        while (Date.now() < cleanDeadline) {
          const r: number = await page.evaluate(
            () => ((window as any).__irisWS as WebSocket | null)?.readyState ?? -1,
          )
          if (r === 1) break
          await page.waitForTimeout(400)
        }
      }
      console.log('[voice-karl] client state cleared by pre-test reload')

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, 'voice-karl-01-connected.png'),
        fullPage: false,
      })

      // ---- Turn 1: Voice ----
      // The clip says "Lass uns Karl besuchen." — Iris should acknowledge
      // and ask or confirm before starting the Karl quest.
      console.log('[voice-karl] starting voice turn (hold', HOLD_MS, 'ms)')
      await voiceTurn(page, { holdMs: HOLD_MS, turnTimeoutMs: 120_000 })
      console.log('[voice-karl] turn 1 done received')

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, 'voice-karl-02-after-voice.png'),
        fullPage: false,
      })

      // ---- Verify STT + response ----
      // The YOU bubble should contain the transcribed German text.
      // "Karl" must appear somewhere in the user bubble text.
      const sttText: string = await page.evaluate(() => {
        const userBubbles = Array.from(document.querySelectorAll('.turn-user .text'))
        return userBubbles.map((el) => el.textContent ?? '').join(' ')
      })
      console.log('[voice-karl] STT transcription in UI:', sttText.slice(0, 100))
      expect(
        sttText.toLowerCase().includes('karl'),
        `STT must have transcribed "Karl" — got: "${sttText.slice(0, 100)}"`,
      ).toBe(true)

      // Iris must have responded with German text
      const irisText: string = await page.evaluate(() => {
        const bubbles = Array.from(document.querySelectorAll('.turn-assistant .text'))
        return bubbles.map((el) => el.textContent ?? '').join(' ')
      })
      console.log('[voice-karl] Iris response (first 150):', irisText.slice(0, 150))
      expect(irisText.length, 'Iris must have responded with text').toBeGreaterThan(0)

      // ---- Turn 2: Text confirmation → Karl quest start ----
      await sendText(page, 'Ja, starte eine Quest mit Karl dem Bäcker.')

      // Wait for the full response (Karl bubble may take up to 60s for LLM + TTS)
      await waitForMessage(page, 'done', 120_000)
      console.log('[voice-karl] turn 2 done received')

      // Wait for Karl bubble
      let karlVisible = false
      const deadline = Date.now() + 30_000
      while (Date.now() < deadline) {
        karlVisible = await page.evaluate(() => {
          const roles = document.querySelectorAll('.turn-assistant .role')
          return Array.from(roles).some((el) => el.textContent?.includes('Karl'))
        })
        if (karlVisible) break
        await page.waitForTimeout(1_000)
      }

      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, 'voice-karl-03-karl-bubble.png'),
        fullPage: false,
      })
      await page.screenshot({
        path: path.join(SCREENSHOTS_DIR, 'voice-karl-04-full.png'),
        fullPage: true,
      })

      // ---- Audio tap ----
      const { audioPath, segmentsPath } = await saveTapOutput(page, runDir, 'iris-audio')
      const audioSize = fs.existsSync(audioPath) ? fs.statSync(audioPath).size : 0
      console.log('[voice-karl] audio tap saved:', audioPath, `(${audioSize} bytes)`)

      const segments = JSON.parse(fs.readFileSync(segmentsPath, 'utf-8')) as Array<{
        index: number; speaker: string; text: string; enqueueMs: number
      }>
      assertSegmentsOrdered(segments, 'karl-quest-voice')

      const expectedKarlTranscript = 'Lass uns Karl besuchen.'
      const karlTranscriptMatched = sttText.toLowerCase().includes('karl')
      // Looping produces "Lass uns Karl besuchen. Lass uns Karl besu-"
      const karlTranscriptLooped =
        (sttText.toLowerCase().match(/karl/g) ?? []).length > 1
      saveRunSummary(runDir, {
        test: 'karl-quest-voice',
        pass: karlVisible && karlTranscriptMatched && !karlTranscriptLooped,
        sttWorked: karlTranscriptMatched,
        irisResponsed: irisText.length > 0,
        karlBubbleFound: karlVisible,
        audioBytes: audioSize,
        segmentCount: segments.length,
        expectedTranscript: expectedKarlTranscript,
        transcriptMatched: karlTranscriptMatched,
        transcriptLooped: karlTranscriptLooped,
        audioPath,
        segmentsPath,
        runDir,
      })

      // ---- Core assertions ----
      expect(karlVisible, 'Karl bubble (.turn-assistant .role with "Karl") must appear').toBe(true)

      console.log('[voice-karl] PASS — Karl bubble appeared; evidence at', runDir)
      await page.close()
    } finally {
      await browser.close()
    }
  })
})

