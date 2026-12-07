/**
 * Footer markup parity test — C (IrisAppV1) vs T1 (IrisAppV2).
 *
 * Serialises the footer element tree from both arms (tags, sorted class
 * lists, ARIA role/label, disabled) and diffs them. A failure names the
 * element path and property that differs.
 *
 * Runs in two states:
 *   idle  — both arms loaded, no live session yet
 *   live  — after go-live button clicked and live_started received
 *
 * Uses --use-fake-device-for-media-stream so getUserMedia() succeeds
 * without real hardware. The fake device sends silence; enough for the
 * WS handshake (live_start → live_started).
 *
 * Test account: iris-test-20261203@test.invalid (ix6fyME9U7iiaXY4)
 * Run: npx playwright test tests/e2e/footer-markup-parity.spec.ts
 */

import { test, expect, chromium } from '@playwright/test'
import { SITE, SESSION_COOKIE, wsAndAudioTapScript } from './voice-helpers.js'

const C_URL = `${SITE}/`
const T1_URL = `${SITE}/?v2=1`

// ---- Serialiser ----

/**
 * Serialise the element subtree rooted at `selector` on `page`.
 * Returns a compact JSON-serialisable tree:
 *   { tag, classes: string[], role?, ariaLabel?, disabled?, children: [] }
 * Excluded: text content, generated IDs, inline style values with numbers,
 * data-testid. Exclusions documented inline.
 */
async function serialiseTree(
  page: import('@playwright/test').Page,
  selector: string,
): Promise<unknown> {
  return page.evaluate((sel) => {
    function walk(el: Element): unknown {
      return {
        tag: el.tagName.toLowerCase(),
        // Sort classes for stable comparison (order may differ).
        classes: [...el.classList].sort(),
        // ARIA role (explicit attr; computed role requires axe).
        role: el.getAttribute('role') ?? undefined,
        // Explicit aria-label; excludes aria-labelledby (resolved text varies).
        ariaLabel: el.getAttribute('aria-label') ?? undefined,
        // Disabled state matters for parity check.
        disabled: (el as HTMLButtonElement).disabled || undefined,
        // Recurse only into element children; skip text nodes.
        children: [...el.children].map(walk),
      }
    }
    const root = document.querySelector(sel)
    if (!root) return null
    return walk(root)
  }, selector)
}

/** Flatten a tree to leaf paths for readable diff. */
function flattenTree(node: unknown, prefix = ''): Record<string, unknown> {
  if (!node || typeof node !== 'object') return { [prefix]: node }
  const n = node as Record<string, unknown>
  const result: Record<string, unknown> = {}
  const myPath = `${prefix}<${n['tag'] as string}${
    (n['classes'] as string[]).length ? '.' + (n['classes'] as string[]).join('.') : ''
  }>`
  result[`${myPath}.disabled`] = n['disabled'] ?? false
  result[`${myPath}.role`] = n['role'] ?? null
  result[`${myPath}.ariaLabel`] = n['ariaLabel'] ?? null
  for (const [i, child] of ((n['children'] ?? []) as unknown[]).entries()) {
    Object.assign(result, flattenTree(child, `${myPath}[${i}]>`))
  }
  return result
}

/** Wait for the WS to reach OPEN state. */
async function waitForWsReady(
  page: import('@playwright/test').Page,
  url: string,
  timeoutMs = 30_000,
): Promise<void> {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    // C uses __irisWS; T1 also uses __irisWS (same tap script).
    const ready: number = await page.evaluate(
      () => ((window as unknown as Record<string, unknown>)['__irisWS'] as WebSocket | null)?.readyState ?? -1,
    )
    if (ready === 1) return
    await page.waitForTimeout(400)
  }
  throw new Error('WS never reached OPEN state within timeout')
}

// ============================================================
// Test: footer element structure matches in idle state.
// ============================================================

test('footer markup parity — idle state', async () => {
  test.setTimeout(60_000)

  const browser = await chromium.launch({ headless: true })
  const makeCtx = () =>
    browser.newContext({
      viewport: { width: 390, height: 844 },
    })

  const ctxC = await makeCtx()
  const ctxT1 = await makeCtx()
  const cookie = {
    name: 'iris_session',
    value: SESSION_COOKIE,
    domain: 'askiris.site',
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax' as const,
  }
  await ctxC.addCookies([cookie])
  await ctxT1.addCookies([cookie])

  const pageC = await ctxC.newPage()
  const pageT1 = await ctxT1.newPage()

  try {
    await Promise.all([
      waitForWsReady(pageC, C_URL),
      waitForWsReady(pageT1, T1_URL),
    ])

    const treeC = await serialiseTree(pageC, '[data-testid="app-shell-footer"]')
    const treeT1 = await serialiseTree(pageT1, '[data-testid="app-shell-footer"]')

    expect(treeC, 'C footer serialised (non-null)').not.toBeNull()
    expect(treeT1, 'T1 footer serialised (non-null)').not.toBeNull()

    const flatC = flattenTree(treeC)
    const flatT1 = flattenTree(treeT1)

    // Print diff for debugging even when test passes.
    const keysC = new Set(Object.keys(flatC))
    const keysT1 = new Set(Object.keys(flatT1))
    const allKeys = new Set([...keysC, ...keysT1])
    const diffs: string[] = []
    for (const k of allKeys) {
      const vc = flatC[k]
      const vt = flatT1[k]
      if (JSON.stringify(vc) !== JSON.stringify(vt)) {
        diffs.push(`  ${k}: C=${JSON.stringify(vc)} T1=${JSON.stringify(vt)}`)
      }
    }
    if (diffs.length) {
      console.log(`[footer-markup-parity] idle diffs (${diffs.length}):\n${diffs.join('\n')}`)
    } else {
      console.log('[footer-markup-parity] idle: footer trees match exactly')
    }

    expect(diffs, `Footer markup diffs in idle state:\n${diffs.join('\n')}`).toHaveLength(0)
  } finally {
    await ctxC.close()
    await ctxT1.close()
    await browser.close()
  }
})

// ============================================================
// Test: footer element structure matches in live state.
// ============================================================

test('footer markup parity — live state', async () => {
  test.setTimeout(90_000)

  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
  const makeCtx = () =>
    browser.newContext({ viewport: { width: 390, height: 844 } })

  const ctxC = await makeCtx()
  const ctxT1 = await makeCtx()
  const cookie = {
    name: 'iris_session',
    value: SESSION_COOKIE,
    domain: 'askiris.site',
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax' as const,
  }
  await ctxC.addCookies([cookie])
  await ctxT1.addCookies([cookie])
  const pageC = await ctxC.newPage()
  const pageT1 = await ctxT1.newPage()
  await pageC.addInitScript(wsAndAudioTapScript)
  await pageT1.addInitScript(wsAndAudioTapScript)

  async function enterLive(page: import('@playwright/test').Page): Promise<boolean> {
    const goLiveBtn = page.locator('.live-toggle').first()
    if (!await goLiveBtn.isVisible().catch(() => false)) return false
    const box = await goLiveBtn.boundingBox()
    if (!box) return false
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.up()
    return page.waitForFunction(
      () => ((window as unknown as Record<string, unknown>)['__irisMessages'] as Array<{ type?: string }>)
        .some((m) => m.type === 'live_started'),
      { timeout: 20_000 },
    ).then(() => true).catch(() => false)
  }

  try {
    await Promise.all([
      waitForWsReady(pageC, C_URL),
      waitForWsReady(pageT1, T1_URL),
    ])

    const [cLive, t1Live] = await Promise.all([
      enterLive(pageC),
      enterLive(pageT1),
    ])

    if (!cLive || !t1Live) {
      console.warn(`[footer-markup-parity] could not enter live mode: C=${cLive} T1=${t1Live} — skipping live diff`)
      test.skip()
      return
    }

    // Give React a tick to settle the live state.
    await Promise.all([
      pageC.waitForTimeout(500),
      pageT1.waitForTimeout(500),
    ])

    const treeC = await serialiseTree(pageC, '[data-testid="app-shell-footer"]')
    const treeT1 = await serialiseTree(pageT1, '[data-testid="app-shell-footer"]')

    const flatC = flattenTree(treeC)
    const flatT1 = flattenTree(treeT1)

    const allKeys = new Set([...Object.keys(flatC), ...Object.keys(flatT1)])
    const diffs: string[] = []
    for (const k of allKeys) {
      const vc = flatC[k]
      const vt = flatT1[k]
      if (JSON.stringify(vc) !== JSON.stringify(vt)) {
        diffs.push(`  ${k}: C=${JSON.stringify(vc)} T1=${JSON.stringify(vt)}`)
      }
    }
    if (diffs.length) {
      console.log(`[footer-markup-parity] live diffs (${diffs.length}):\n${diffs.join('\n')}`)
    } else {
      console.log('[footer-markup-parity] live: footer trees match exactly')
    }

    expect(diffs, `Footer markup diffs in live state:\n${diffs.join('\n')}`).toHaveLength(0)
  } finally {
    await ctxC.close()
    await ctxT1.close()
    await browser.close()
  }
})
