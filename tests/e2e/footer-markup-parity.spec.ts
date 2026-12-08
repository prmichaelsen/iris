/**
 * Footer + exercise-turn markup parity test — C (IrisAppV1) vs T1 (IrisAppV2).
 *
 * Serialises the footer element tree from both arms (tags, sorted class
 * lists, ARIA role/label, disabled) and diffs them. A failure names the
 * element path and property that differs.
 *
 * Also checks markup + box parity for in-chat exercise turns (flashcard,
 * freeform, gender-pick, fill-blank, definition) in history (after-reload
 * and completed states). Streaming state deferred — requires live trigger.
 *
 * All exercise tests run report-only until T1 exercise turns are confirmed
 * clean; then switch to blocking by removing the report-only guard.
 *
 * Runs in two states for the footer:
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

// ============================================================
// Exercise turn markup + box parity — C vs T1 (report-only).
//
// For each exercise type we:
//   1. Load both arms, wait for WS open + 2.5s to let history
//      and widget_sessions settle.
//   2. Find the first widget of that type in history.
//   3. Find its containing .turn.turn-assistant via closest().
//   4. Serialise + diff the tree.
//   5. Diff getBoundingClientRect + computed CSS for every
//      descendant of the containing turn.
//
// States covered: after-reload (history) and completed.
// Streaming state deferred — requires a live session trigger.
//
// REPORT-ONLY: always pass.  When all diffs are 0, make
// each test blocking by replacing `expect(true).toBe(true)`
// with `expect(structDiffs).toHaveLength(0)` and
// `expect(boxDiffs).toHaveLength(0)`.
// ============================================================

/** Computed CSS props checked per element. */
const BOX_CSS_PROPS = [
  'display', 'flex', 'width', 'padding',
  'color', 'background-color',
] as const

type BoxDiff = {
  selector: string
  prop: string
  c: string | number
  t1: string | number
}

/**
 * Compare getBoundingClientRect (within 2px) and computed CSS for every
 * element matching `selector` on both pages.
 */
async function compareElementBoxes(
  pageC: import('@playwright/test').Page,
  pageT1: import('@playwright/test').Page,
  selector: string,
): Promise<BoxDiff[]> {
  const extract = (page: import('@playwright/test').Page) =>
    page.evaluate((sel: string) => {
      return [...document.querySelectorAll(sel)].map((el, idx) => {
        const r = el.getBoundingClientRect()
        const cs = window.getComputedStyle(el)
        return {
          idx,
          x: Math.round(r.x),
          y: Math.round(r.y),
          w: Math.round(r.width),
          h: Math.round(r.height),
          display: cs.display,
          flex: cs.flex,
          width: cs.width,
          padding: cs.padding,
          color: cs.color,
          bg: cs.backgroundColor,
        }
      })
    }, selector)

  const [rowsC, rowsT1] = await Promise.all([extract(pageC), extract(pageT1)])
  const diffs: BoxDiff[] = []
  const len = Math.max(rowsC.length, rowsT1.length)

  for (let i = 0; i < len; i++) {
    const rc = rowsC[i]
    const rt = rowsT1[i]
    const id = `${selector}[${i}]`

    if (!rc || !rt) {
      diffs.push({
        selector: id,
        prop: 'existence',
        c: rc ? 'present' : 'absent',
        t1: rt ? 'present' : 'absent',
      })
      continue
    }

    // Rect diffs (tolerance 2px).
    for (const { prop, vc, vt } of [
      { prop: 'x', vc: rc.x, vt: rt.x },
      { prop: 'y', vc: rc.y, vt: rt.y },
      { prop: 'width', vc: rc.w, vt: rt.w },
      { prop: 'height', vc: rc.h, vt: rt.h },
    ]) {
      if (Math.abs((vc as number) - (vt as number)) > 2) {
        diffs.push({ selector: id, prop, c: vc, t1: vt })
      }
    }

    // Computed CSS diffs.
    for (const prop of BOX_CSS_PROPS) {
      const key = prop === 'background-color' ? 'bg' : prop as keyof typeof rc
      const vc = rc[key as keyof typeof rc] as string
      const vt = rt[key as keyof typeof rt] as string
      if (vc !== vt) {
        diffs.push({ selector: id, prop, c: vc, t1: vt })
      }
    }
  }

  return diffs
}

/**
 * Open both C and T1, wait for WS + history to settle, return pages.
 * Caller must close browser when done.
 */
async function openBothForHistory(): Promise<{
  browser: import('@playwright/test').Browser
  pageC: import('@playwright/test').Page
  pageT1: import('@playwright/test').Page
  ctxC: import('@playwright/test').BrowserContext
  ctxT1: import('@playwright/test').BrowserContext
}> {
  const browser = await chromium.launch({ headless: true })
  const cookie = {
    name: 'iris_session',
    value: SESSION_COOKIE,
    domain: 'askiris.site',
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'Lax' as const,
  }

  async function arm(url: string) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await ctx.addCookies([cookie])
    const page = await ctx.newPage()
    await page.addInitScript(wsAndAudioTapScript)
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    // Wait for WS open.
    await page.waitForFunction(
      () => ((window as unknown as Record<string, unknown>)['__irisWS'] as WebSocket | null)?.readyState === 1,
      { timeout: 20_000 },
    ).catch(() => {}) // best-effort
    // Wait for history message then let widget_sessions settle.
    await page.waitForFunction(
      () => ((window as unknown as Record<string, unknown>)['__irisMessages'] as Array<{ type?: string }>)
        .some((m) => m.type === 'history'),
      { timeout: 20_000 },
    ).catch(() => {})
    // Let widget_sessions injection complete (mirrors t1-exercise-own-turn timing).
    await page.waitForTimeout(1_500)
    return { ctx, page }
  }

  const [armC, armT1] = await Promise.all([arm(C_URL), arm(T1_URL)])
  return {
    browser,
    pageC: armC.page,
    pageT1: armT1.page,
    ctxC: armC.ctx,
    ctxT1: armT1.ctx,
  }
}

/** Exercise types to check — selector is the widget root class. */
const EXERCISE_CONFIGS = [
  { name: 'flashcard',    selector: '.fc-widget' },
  { name: 'freeform',     selector: '.fcf-widget' },
  { name: 'gender-pick',  selector: '.gp-widget' },
  { name: 'fill-blank',   selector: '.fb-widget' },
  { name: 'definition',   selector: '.def-widget' },
] as const

for (const { name, selector } of EXERCISE_CONFIGS) {
  test(
    `exercise markup parity — ${name} turn (from history, report-only)`,
    async () => {
      test.setTimeout(90_000)

      const { browser, pageC, pageT1, ctxC, ctxT1 } = await openBothForHistory()

      try {
        // ── Find containing turn on each arm ─────────────────────────────
        // Find the widget then walk up to .turn.turn-assistant.
        // Returns a CSS selector for the nth .turn.turn-assistant that
        // contains this widget type, or null if none found.
        const findTurnSelector = async (
          page: import('@playwright/test').Page,
          arm: 'C' | 'T1',
        ): Promise<string | null> => {
          return page.evaluate((widgetSel) => {
            const widget = document.querySelector(widgetSel)
            if (!widget) return null
            const turn = widget.closest('.turn.turn-assistant')
            if (!turn) return null
            // Build a 1-based nth-of-turn selector.
            const turns = [...document.querySelectorAll('.turn.turn-assistant')]
            const idx = turns.indexOf(turn as HTMLElement)
            if (idx < 0) return null
            return `.turn.turn-assistant:nth-of-type(${idx + 1})`
          }, selector).then((result) => {
            if (!result) {
              console.log(
                `[exercise-parity:${name}] no ${widgetSel} found in ${arm} history — skipping`,
              )
            }
            return result
          })
        }

        // We use a serialiser that targets the specific turn element via
        // evaluate + closest(), since nth-of-type is unreliable across
        // different DOM contexts.  Instead we walk all turns to find index.
        const serialiseTurnForWidget = async (
          page: import('@playwright/test').Page,
        ): Promise<unknown> => {
          return page.evaluate((widgetSel) => {
            function walk(el: Element): unknown {
              return {
                tag: el.tagName.toLowerCase(),
                classes: [...el.classList].sort(),
                role: el.getAttribute('role') ?? undefined,
                ariaLabel: el.getAttribute('aria-label') ?? undefined,
                disabled: (el as HTMLButtonElement).disabled || undefined,
                children: [...el.children].map(walk),
              }
            }
            const widget = document.querySelector(widgetSel)
            if (!widget) return null
            const turn = widget.closest('.turn.turn-assistant')
            if (!turn) return null
            return walk(turn)
          }, selector)
        }

        const [treeC, treeT1] = await Promise.all([
          serialiseTurnForWidget(pageC),
          serialiseTurnForWidget(pageT1),
        ])

        const foundC = treeC !== null
        const foundT1 = treeT1 !== null

        if (!foundC && !foundT1) {
          console.log(
            `[exercise-parity:${name}] widget not in history on either arm — no diff possible`,
          )
          expect(true).toBe(true) // REPORT-ONLY skip
          return
        }

        if (!foundC || !foundT1) {
          const missing = !foundC ? 'C' : 'T1'
          console.log(
            `[exercise-parity:${name}] widget only in one arm (missing: ${missing})` +
            ` — structural diff skipped; existence diff logged`,
          )
          console.log(
            `  C has widget: ${foundC}  T1 has widget: ${foundT1}`,
          )
          expect(true).toBe(true) // REPORT-ONLY skip
          return
        }

        // ── Tree diff ────────────────────────────────────────────────────
        const flatC = flattenTree(treeC as Parameters<typeof flattenTree>[0])
        const flatT1 = flattenTree(treeT1 as Parameters<typeof flattenTree>[0])
        const keysAll = new Set([...Object.keys(flatC), ...Object.keys(flatT1)])
        const structDiffs: string[] = []
        for (const k of keysAll) {
          const vc = flatC[k]
          const vt = flatT1[k]
          if (JSON.stringify(vc) !== JSON.stringify(vt)) {
            structDiffs.push(
              `  ${k}:\n    C  = ${JSON.stringify(vc)}\n    T1 = ${JSON.stringify(vt)}`,
            )
          }
        }

        // ── Box diff — widget element itself + all descendants ───────────
        // Scroll the widget into view on both arms first.
        await Promise.all([
          pageC.evaluate((sel) => document.querySelector(sel)?.scrollIntoView(), selector),
          pageT1.evaluate((sel) => document.querySelector(sel)?.scrollIntoView(), selector),
        ])
        await Promise.all([pageC.waitForTimeout(300), pageT1.waitForTimeout(300)])

        // Compare every element inside the containing turn.
        // We use * selector under the widget root to avoid cross-arm index
        // mismatches from differing turn counts.
        const boxDiffs = await compareElementBoxes(pageC, pageT1, `${selector} *`)
        // Also compare the widget root itself.
        const rootBoxDiffs = await compareElementBoxes(pageC, pageT1, selector)

        // ── Report ───────────────────────────────────────────────────────
        const totalStructDiffs = structDiffs.length
        const totalBoxDiffs = boxDiffs.length + rootBoxDiffs.length

        if (totalStructDiffs > 0) {
          console.log(
            `\n[exercise-parity:${name}] structure diffs (${totalStructDiffs}):`,
          )
          structDiffs.forEach((d) => console.log(d))
        } else {
          console.log(`[exercise-parity:${name}] structure: MATCH`)
        }

        if (totalBoxDiffs > 0) {
          console.log(
            `\n[exercise-parity:${name}] box diffs (${totalBoxDiffs}):`,
          )
          ;[...rootBoxDiffs, ...boxDiffs].forEach(({ selector: s, prop, c, t1 }) =>
            console.log(`  ${s} ${prop}: C=${c} T1=${t1}`),
          )
        } else {
          console.log(`[exercise-parity:${name}] boxes: MATCH`)
        }

        console.log(
          `[exercise-parity:${name}] summary —` +
          ` struct: ${totalStructDiffs}  box: ${totalBoxDiffs}` +
          `  status: REPORT-ONLY`,
        )

        // REPORT-ONLY: always pass.
        // When both struct and box diffs reach 0, switch to blocking:
        //   expect(structDiffs, `${name} structure diffs`).toHaveLength(0)
        //   expect([...rootBoxDiffs, ...boxDiffs], `${name} box diffs`).toHaveLength(0)
        expect(true).toBe(true)
      } finally {
        await ctxC.close()
        await ctxT1.close()
        await browser.close()
      }
    },
  )
}
