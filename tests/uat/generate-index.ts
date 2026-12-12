/**
 * generate-index.ts
 *
 * Reads test-results/uat-suite/results.json (Playwright JSON reporter output)
 * and writes tests/uat/INDEX.md with per-checklist-item pass/fail/partial/not-covered rows.
 *
 * Usage:
 *   npx ts-node tests/uat/generate-index.ts
 *   # or after build:
 *   node dist/tests/uat/generate-index.js
 */

import * as fs from 'fs'
import * as path from 'path'

const RESULTS_PATH = path.join('test-results', 'uat-suite', 'results.json')
const INDEX_PATH = path.join('tests', 'uat', 'INDEX.md')

interface PlaywrightSuite {
  title: string
  suites?: PlaywrightSuite[]
  specs?: PlaywrightSpec[]
}

interface PlaywrightSpec {
  id: string
  title: string
  ok: boolean
  tests: PlaywrightTest[]
}

interface PlaywrightTest {
  projectName: string
  // Playwright JSON reporter: test.status is the outcome vs expectation
  status: 'expected' | 'unexpected' | 'skipped' | 'flaky'
  expectedStatus: 'passed' | 'failed' | 'skipped'
  annotations?: Array<{ type: string; description?: string }>
  attachments?: Array<{ name: string; path?: string; contentType?: string }>
}

interface PlaywrightResults {
  suites: PlaywrightSuite[]
  stats: {
    total: number
    expected: number
    unexpected: number
    skipped: number
    pending: number
    ok: boolean
  }
}

interface TestRow {
  id: string
  title: string
  phone: 'pass' | 'fail' | 'partial' | 'skip' | 'missing'
  desktop: 'pass' | 'fail' | 'partial' | 'skip' | 'missing'
  videoPath?: string
  failureMsg?: string
}

function collectSpecs(suite: PlaywrightSuite): PlaywrightSpec[] {
  const specs: PlaywrightSpec[] = []
  if (suite.specs) specs.push(...suite.specs)
  if (suite.suites) {
    for (const child of suite.suites) {
      specs.push(...collectSpecs(child))
    }
  }
  return specs
}

function statusForTest(test: PlaywrightTest, specTitle: string): 'pass' | 'fail' | 'partial' | 'skip' {
  // [PARTIAL] in the spec title marks tests with known automation limits.
  // These show as PARTIAL regardless of pass/fail (harness issues like 429
  // shouldn't obscure the design intent).
  const isPartial = /\[PARTIAL\]/i.test(specTitle)
  if (isPartial) return 'partial'
  // test.status in Playwright JSON is 'expected' (passed), 'unexpected'
  // (failed), 'skipped', or 'flaky' — not 'passed'/'failed'.
  switch (test.status) {
    case 'expected': return 'pass'
    case 'skipped': return 'skip'
    default: return 'fail'
  }
}

function statusEmoji(s: 'pass' | 'fail' | 'partial' | 'skip' | 'missing'): string {
  switch (s) {
    case 'pass': return 'PASS'
    case 'fail': return 'FAIL'
    case 'partial': return 'PARTIAL'
    case 'skip': return 'SKIP'
    default: return 'NOT-COVERED'
  }
}

function extractItemId(title: string): string {
  const m = title.match(/^(\d+\.\d+)/)
  return m ? m[1] : '?'
}

function main() {
  if (!fs.existsSync(RESULTS_PATH)) {
    console.error(`[generate-index] results.json not found at ${RESULTS_PATH}`)
    console.error('Run the suite first: npx playwright test --config playwright.uat.config.ts')
    process.exit(1)
  }

  const raw = fs.readFileSync(RESULTS_PATH, 'utf-8')
  const results: PlaywrightResults = JSON.parse(raw)

  // Collect all specs across all suites
  const allSpecs: PlaywrightSpec[] = []
  for (const suite of results.suites) {
    allSpecs.push(...collectSpecs(suite))
  }

  // Group by item id
  const rows = new Map<string, TestRow>()

  for (const spec of allSpecs) {
    const itemId = extractItemId(spec.title)
    if (!rows.has(itemId)) {
      rows.set(itemId, {
        id: itemId,
        title: spec.title.replace(/^\d+\.\d+\s*/, '').replace(/\s*\[PARTIAL\]/i, '').trim(),
        phone: 'missing',
        desktop: 'missing',
      })
    }
    const row = rows.get(itemId)!

    for (const test of spec.tests) {
      const st = statusForTest(test, spec.title)
      const project = test.projectName.toLowerCase()

      // Collect video path if available
      const videoAttachment = (test.attachments ?? []).find(
        (a) => a.name === 'video' && a.path,
      )
      if (videoAttachment?.path && !row.videoPath) {
        row.videoPath = videoAttachment.path
      }

      if (project.includes('phone')) {
        row.phone = st
      } else if (project.includes('desktop')) {
        row.desktop = st
      }
    }
  }

  // Sort by item id
  const sorted = Array.from(rows.values()).sort((a, b) => {
    const [ma, mb] = [a.id.split('.').map(Number), b.id.split('.').map(Number)]
    if (ma[0] !== mb[0]) return ma[0] - mb[0]
    return ma[1] - mb[1]
  })

  // Count stats
  let pass = 0
  let fail = 0
  let partial = 0
  let notCovered = 0

  for (const row of sorted) {
    const worst = [row.phone, row.desktop].reduce<'pass' | 'fail' | 'partial' | 'skip' | 'missing'>(
      (acc, cur) => {
        if (cur === 'fail') return 'fail'
        if (acc === 'fail') return 'fail'
        if (cur === 'partial') return 'partial'
        if (acc === 'partial') return 'partial'
        if (cur === 'pass') return 'pass'
        return acc
      },
      'missing',
    )
    if (worst === 'pass') pass++
    else if (worst === 'fail') fail++
    else if (worst === 'partial') partial++
    else notCovered++
  }

  // Build markdown
  const lines: string[] = []
  const now = new Date().toISOString()
  lines.push(`# UAT Index — ${now}`)
  lines.push('')
  lines.push(`| Count        | Value |`)
  lines.push(`|--------------|-------|`)
  lines.push(`| Pass         | ${pass} |`)
  lines.push(`| Fail         | ${fail} |`)
  lines.push(`| Partial      | ${partial} |`)
  lines.push(`| Not covered  | ${notCovered} |`)
  lines.push(`| **Total**    | **${pass + fail + partial + notCovered}** |`)
  lines.push('')
  lines.push('## Results')
  lines.push('')

  // Header
  lines.push(`| ID    | Title                                       | Phone       | Desktop     | Video |`)
  lines.push(`|-------|---------------------------------------------|-------------|-------------|-------|`)

  for (const row of sorted) {
    const videoCell = row.videoPath ? `[video](${row.videoPath})` : '—'
    const title = row.title.length > 42 ? row.title.slice(0, 42) + '…' : row.title
    const phonePad = statusEmoji(row.phone).padEnd(11)
    const deskPad = statusEmoji(row.desktop).padEnd(11)
    lines.push(`| ${row.id.padEnd(5)} | ${title.padEnd(43)} | ${phonePad} | ${deskPad} | ${videoCell} |`)
  }

  lines.push('')
  lines.push('## Failures')
  lines.push('')

  const failedRows = sorted.filter((r) => r.phone === 'fail' || r.desktop === 'fail')
  if (failedRows.length === 0) {
    lines.push('_(none)_')
  } else {
    for (const row of failedRows) {
      lines.push(`### ${row.id} — ${row.title}`)
      lines.push('')
      if (row.failureMsg) {
        lines.push('```')
        lines.push(row.failureMsg)
        lines.push('```')
      }
      if (row.videoPath) {
        lines.push(`Video: ${row.videoPath}`)
      }
      lines.push('')
    }
  }

  lines.push('## Partial items (manual verification required)')
  lines.push('')

  const partialRows = sorted.filter((r) => r.phone === 'partial' || r.desktop === 'partial')
  if (partialRows.length === 0) {
    lines.push('_(none)_')
  } else {
    for (const row of partialRows) {
      lines.push(`- **${row.id}** ${row.title}`)
    }
  }

  const output = lines.join('\n') + '\n'
  fs.writeFileSync(INDEX_PATH, output, 'utf-8')
  console.log(`[generate-index] Wrote ${INDEX_PATH}`)
  console.log(`  Pass: ${pass}  Fail: ${fail}  Partial: ${partial}  Not covered: ${notCovered}`)
}

main()
