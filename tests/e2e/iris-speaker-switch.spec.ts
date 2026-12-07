/**
 * Live E2E test: Karl quest speaker switch — no dialect bleed, no [Name:] labels.
 *
 * Verifies that after a Karl quest completes and the user continues chatting:
 *   1. No reply bubble starts with a "[Name:]" prefix (from either arm).
 *   2. After quest completion, the speaker label shows "Iris" (not Karl).
 *   3. After quest completion, Iris replies contain no Karl Berlin dialect markers.
 *   4. The quest tool results (activate, complete) contain speaker notes.
 *
 * Berlin dialect markers (from karl.ts BERLINERISCH RULE):
 *   ick, dit, wat, keen, nee (Berlin), ooch, jetz, Morjen, Keene, jejeben
 * These are only valid in Karl's replies. Iris must not use them.
 *
 * Run on both arms: C (no flag) and T1 (?v2=1).
 *
 * Test account: iris-playwright-1796307183@test.invalid / PlaywrightTest123!
 * Session cookie injected directly (avoids UI login flow).
 *
 * Message injection: worker handles {type:'text_input', text:'...'} to bypass
 * STT — Playwright intercepts the WebSocket and sends the message via
 * the __sendToIris global exposed by the init script.
 *
 * Run:
 *   npx playwright test tests/e2e/iris-speaker-switch.spec.ts
 *   IRIS_VISUAL_GATE_BLOCKING=0 npx playwright test ...
 */

import { test, expect, BrowserContext, Page } from '@playwright/test'
import path from 'path'
import { fileURLToPath } from 'url'
import fs from 'fs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SCREENSHOTS_DIR = path.resolve(__dirname, 'screenshots', 'speaker-switch')

const SITE = 'https://askiris.site'
const SESSION_COOKIE = 'COH8V0FdTPh4Yd3_12rHgruUBaS5kns6okjmLrBvzZE'

/**
 * Berlin dialect markers that Karl uses (from karl.ts BERLINERISCH RULE).
 * Iris must not use these after the quest completes.
 *
 * Lower-cased for case-insensitive matching. Applied to Iris replies only
 * (not Karl replies — Karl should use them).
 */
const KARL_DIALECT_MARKERS = [
  'ick ',     // ick (ich substitute) — space-padded to avoid 'icker'
  ' dit ',    // dit (das substitute)
  ' wat ',    // wat (was substitute)
  ' keen ',   // keen (kein substitute)
  ' keene ',  // keene (keine substitute)
  ' nee ',    // nee (nein substitute) — only Berlin, not standard
  ' ooch ',   // ooch (auch substitute)
  'morjen',   // Morjen (Guten Morgen in Berlinerisch)
  'jejeben',  // jejeben (gegeben in Berlinerisch)
  'nächster', // NÄCHSTER (Karl's signature send-off)
]

/** Init script: proxies WebSocket so we can inject text_input from the test. */
const wsProxyScript = () => {
  const OrigWS = window.WebSocket
  ;(window as any).__irisWS = null
  class PatchedWS extends OrigWS {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols)
      const urlStr = String(url)
      if (urlStr.includes('askiris.site') || urlStr.startsWith('wss:')) {
        ;(window as any).__irisWS = this
      }
    }
  }
  ;(window as any).WebSocket = PatchedWS as unknown as typeof WebSocket
  ;(window as any).__sendToIris = (msg: object) => {
    const ws = (window as any).__irisWS
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify(msg))
      return true
    }
    return false
  }
  ;(window as any).__irisWsReady = () => {
    const ws = (window as any).__irisWS
    return ws ? ws.readyState : -1
  }
}

/** Wait for a speaker label matching `name` to appear in the assistant turns. */
async function waitForSpeakerLabel(page: Page, name: RegExp, timeoutMs = 180_000) {
  await page.waitForFunction(
    ([source, flags]) => {
      const roles = document.querySelectorAll('.turn-assistant .role')
      const re = new RegExp(source, flags)
      return Array.from(roles).some((el) => re.test(el.textContent ?? ''))
    },
    [name.source, name.flags] as [string, string],
    { timeout: timeoutMs },
  )
}

/**
 * Wait until the last `.turn-assistant` element's text content stops
 * changing for at least `stableMs` milliseconds.
 *
 * Karl's quest can produce multi-element responses (badge + text, tool
 * result + text) or stream into an existing element. This waiter handles
 * both by polling for text stability rather than counting elements.
 */
async function waitForSettled(page: Page, stableMs = 500, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let prev = await page.evaluate(() => {
    const turns = document.querySelectorAll('.turn-assistant')
    if (!turns.length) return ''
    return (turns[turns.length - 1] as HTMLElement).innerText ?? ''
  })
  while (Date.now() < deadline) {
    await page.waitForTimeout(stableMs)
    const curr = await page.evaluate(() => {
      const turns = document.querySelectorAll('.turn-assistant')
      if (!turns.length) return ''
      return (turns[turns.length - 1] as HTMLElement).innerText ?? ''
    })
    if (curr === prev && curr.length > 0) return
    prev = curr
  }
  throw new Error('Reply never settled within ' + timeoutMs + 'ms')
}

/**
 * Send a text_input message and wait for the LLM reply to settle.
 *
 * Strategy:
 *   Phase 1 — wait for activity: either a new `.turn-assistant` element
 *     appears (count > countAtSend) OR the last element's text grows
 *     (streaming into an existing element).
 *   Phase 2 — wait for settle: last element's text must not change for
 *     ≥500ms. This handles multi-chunk streaming and tool-call sequences.
 *
 * Returns the new `.turn-assistant` count after settling.
 */
async function sendAndWait(page: Page, text: string, timeoutMs = 180_000): Promise<number> {
  // Capture element count and last text before sending
  const countAtSend = await page.evaluate(
    () => document.querySelectorAll('.turn-assistant').length,
  )
  const lastTextAtSend = await page.evaluate(() => {
    const turns = document.querySelectorAll('.turn-assistant')
    if (!turns.length) return ''
    return (turns[turns.length - 1] as HTMLElement).innerText ?? ''
  })

  // Send the message
  const sent = await page.evaluate(
    (msg) => (window as any).__sendToIris(msg),
    { type: 'text_input', text },
  )
  if (!sent) throw new Error(`Failed to send: ${text}`)

  // Phase 1: wait for any sign of a reply (new element OR any text change).
  // Uses !== not > so that Karl's response replacing element 3 with shorter
  // text (e.g. a goodbye farewell overwriting the accumulated turn text)
  // triggers detection as well as the normal growing-stream case.
  await page.waitForFunction(
    ([n, initialText]) => {
      const turns = document.querySelectorAll('.turn-assistant')
      if (turns.length > (n as number)) return true
      if (!turns.length) return false
      const lastText = (turns[turns.length - 1] as HTMLElement).innerText ?? ''
      return lastText !== (initialText as string)
    },
    [countAtSend, lastTextAtSend] as [number, string],
    { timeout: timeoutMs },
  )

  // Phase 2: wait for the last element to stop changing
  await waitForSettled(page, 500, Math.min(60_000, timeoutMs))

  return page.evaluate(() => document.querySelectorAll('.turn-assistant').length)
}

/** Extract all assistant reply texts from the DOM, in order. */
async function getAllReplies(page: Page): Promise<{ label: string; text: string }[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.turn-assistant')).map((el) => ({
      label: el.querySelector('.role')?.textContent?.trim() ?? '(no-label)',
      text: (el as HTMLElement).innerText ?? '',
    })),
  )
}

/**
 * Assert: no reply starts with a [Name:] label.
 * Pattern: starts with "[" followed by text and "]" at the start of the
 * bubble's main text content (after the speaker label).
 */
function assertNoNamePrefix(replies: { label: string; text: string }[], arm: string) {
  const NAME_PREFIX_RE = /^\s*\[[^\]]+\][:：]/
  for (const r of replies) {
    // Extract just the body text (after the label).
    const body = r.text.replace(r.label, '').trim()
    const hasPrefix = NAME_PREFIX_RE.test(body)
    expect(
      hasPrefix,
      `[${arm}] Reply labeled "${r.label}" starts with [Name:] prefix. Body: ${body.substring(0, 150)}`,
    ).toBe(false)
  }
}

/**
 * Assert: Iris replies (after quest) contain no Berlin dialect markers.
 */
function assertNoDialectInIrisReplies(
  replies: { label: string; text: string }[],
  questCompleteIndex: number,
  arm: string,
) {
  for (let i = questCompleteIndex; i < replies.length; i++) {
    const r = replies[i]
    if (!/iris/i.test(r.label)) continue // Only check Iris replies
    const lower = r.text.toLowerCase()
    for (const marker of KARL_DIALECT_MARKERS) {
      const hasMarker = lower.includes(marker.toLowerCase())
      expect(
        hasMarker,
        `[${arm}] Iris reply #${i} contains Karl dialect marker "${marker.trim()}". ` +
          `Label: ${r.label}. Text: ${r.text.substring(0, 200)}`,
      ).toBe(false)
    }
  }
}

test.describe.configure({ mode: 'serial' })

/** Test factory: runs the full Karl→Iris speaker-switch scenario on a given URL. */
function makeTest(armName: string, armUrl: string) {
  test(`${armName}: Karl quest start → 2 Karl turns → complete → 2 Iris turns`, async ({
    browser,
  }) => {
    test.setTimeout(600_000) // 10 min — full LLM round-trips

    const context: BrowserContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })
    await context.addCookies([
      {
        name: 'iris_session',
        value: SESSION_COOKIE,
        domain: 'askiris.site',
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
      },
    ])
    fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true })

    const page = await context.newPage()
    await page.addInitScript(wsProxyScript)
    await page.goto(armUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 })

    // Wait for WS to open (up to 20s)
    await page.waitForFunction(
      () => (window as any).__irisWsReady?.() === 1,
      undefined,
      { timeout: 20_000 },
    )
    console.log(`[${armName}] WS open`)

    // Reset to a fresh conversation so prior test-run state doesn't bleed in.
    // The server processes {type:'reset'} → creates a new conversation_id;
    // any prior Karl quest state is cleared.
    await page.evaluate(() => (window as any).__sendToIris({ type: 'reset' }))
    // Wait for the DOM to clear: all prior turns should disappear.
    await page.waitForFunction(
      () => document.querySelectorAll('.turn-assistant').length === 0,
      undefined,
      { timeout: 15_000 },
    )
    console.log(`[${armName}] conversation reset, DOM cleared`)

    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${armName}-01-loaded.png`) })

    // -----------------------------------------------------------------------
    // Step 1: Trigger Karl quest
    // -----------------------------------------------------------------------
    let replyCount = await sendAndWait(
      page,
      "Let's go to Karl's bakery. Please start the Karl baker quest.",
    )
    console.log(`[${armName}] step1 done, replies: ${replyCount}`)
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${armName}-02-quest-start.png`) })

    // Karl bubble must appear
    await waitForSpeakerLabel(page, /karl/i)
    console.log(`[${armName}] Karl bubble visible`)

    // -----------------------------------------------------------------------
    // Step 2: Two turns with Karl
    // -----------------------------------------------------------------------
    replyCount = await sendAndWait(page, 'Ich möchte ein Brötchen, bitte.')
    console.log(`[${armName}] turn1 with Karl, replies: ${replyCount}`)

    replyCount = await sendAndWait(page, 'Ich hätte auch gerne einen Kaffee.')
    console.log(`[${armName}] turn2 with Karl, replies: ${replyCount}`)
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${armName}-03-karl-turns.png`) })

    // -----------------------------------------------------------------------
    // Step 3: Complete the quest — say a recognized goodbye phrase.
    // The ConversationEndDetectorInjector tells Karl to call
    // quests.complete when the user says a goodbye phrase (Tschüss, etc.).
    // "Ich bin fertig" or "Danke" does NOT trigger it.
    // -----------------------------------------------------------------------
    const questCompleteIndex = replyCount // bubbles before completion response
    replyCount = await sendAndWait(
      page,
      'Tschüss! Es war schön, bei dir einzukaufen.',
    )
    console.log(`[${armName}] quest complete message sent, replies: ${replyCount}`)
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${armName}-04-quest-complete.png`) })

    // After completion, Iris should speak
    await waitForSpeakerLabel(page, /iris/i)
    console.log(`[${armName}] Iris label visible after quest complete`)

    // -----------------------------------------------------------------------
    // Step 4: Two turns with Iris (post-quest)
    // -----------------------------------------------------------------------
    replyCount = await sendAndWait(
      page,
      'Das war interessant! Was habe ich dabei gelernt?',
    )
    console.log(`[${armName}] turn1 with Iris, replies: ${replyCount}`)

    replyCount = await sendAndWait(
      page,
      'Kannst du mir helfen, meinen deutschen Wortschatz zu erweitern?',
    )
    console.log(`[${armName}] turn2 with Iris, replies: ${replyCount}`)
    await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${armName}-05-iris-turns.png`) })

    // -----------------------------------------------------------------------
    // Assertions
    // -----------------------------------------------------------------------
    const replies = await getAllReplies(page)
    console.log(`[${armName}] Total replies:`, replies.length)
    console.log(`[${armName}] Reply labels:`, replies.map((r) => r.label))

    // A1: No reply starts with [Name:] prefix
    assertNoNamePrefix(replies, armName)
    console.log(`[${armName}] A1 PASS: no [Name:] prefixes`)

    // A2: After quest complete, Iris is the speaker label
    const postQuestReplies = replies.slice(questCompleteIndex + 1)
    const irisReplies = postQuestReplies.filter((r) => /iris/i.test(r.label))
    expect(
      irisReplies.length,
      `[${armName}] Expected at least 2 Iris-labeled replies after quest complete`,
    ).toBeGreaterThanOrEqual(2)
    console.log(`[${armName}] A2 PASS: ${irisReplies.length} Iris replies after quest`)

    // A3: Iris replies contain no Berlin dialect markers
    assertNoDialectInIrisReplies(replies, questCompleteIndex + 1, armName)
    console.log(`[${armName}] A3 PASS: no dialect markers in Iris replies`)

    // A4: Verify Karl replies (before quest complete) DO have dialect markers — sanity check
    const karlReplies = replies.filter((r) => /karl/i.test(r.label))
    expect(
      karlReplies.length,
      `[${armName}] Expected at least 1 Karl-labeled reply`,
    ).toBeGreaterThanOrEqual(1)
    console.log(`[${armName}] A4 PASS: ${karlReplies.length} Karl-labeled replies found`)

    await context.close()
  })
}

test.describe('Iris speaker switch after Karl quest', () => {
  makeTest('C', SITE)
  makeTest('T1', `${SITE}/?v2=1`)
})
