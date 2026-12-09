/**
 * PlayButton regression guard.
 *
 * Verifies that no ad-hoc play/pause button code remains in iris T1
 * outside of PlayButton.tsx itself.  IrisAppV1.tsx is the Control arm
 * and is intentionally exempt.
 *
 * Run as part of `npm test` via vitest.
 */

import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'

const CLIENT_DIR = path.resolve(__dirname, '.')

/** Collect all .tsx/.ts files in a directory, recursively. */
function collectTs(dir: string): string[] {
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...collectTs(full))
    } else if (entry.isFile() && /\.(tsx|ts)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

/** Files that are explicitly exempt from the check. */
const EXEMPT = new Set([
  path.resolve(CLIENT_DIR, 'IrisAppV1.tsx'),
  path.resolve(CLIENT_DIR, 'PlayButton.tsx'),
  path.resolve(CLIENT_DIR, 'PlayButton.test.tsx'),
])

describe('PlayButton regression guard', () => {
  const files = collectTs(CLIENT_DIR).filter((f) => !EXEMPT.has(f))

  it('no .replay class outside PlayButton / IrisAppV1', () => {
    const violations: string[] = []
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8')
      if (/className=["'][^"']*\breplay\b/.test(src)) {
        violations.push(path.relative(CLIENT_DIR, file))
      }
    }
    expect(violations).toEqual([])
  })

  it('no .word-play class outside PlayButton / IrisAppV1', () => {
    const violations: string[] = []
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8')
      if (/className=["'][^"']*\bword-play\b/.test(src)) {
        violations.push(path.relative(CLIENT_DIR, file))
      }
    }
    expect(violations).toEqual([])
  })

  it('no inline play triangle SVG (polygon points="5,3 19,12 5,21") outside PlayButton / IrisAppV1', () => {
    // Match the specific play-button triangle that PlayButton now owns.
    // Pause rects (two vertical bars) also appear as decorative icons elsewhere
    // and are not tested here — only the canonical play triangle is unique to
    // play buttons.
    const violations: string[] = []
    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8')
      if (/polygon\s+points=["']5,3\s+19,12\s+5,21["']/.test(src)) {
        violations.push(path.relative(CLIENT_DIR, file))
      }
    }
    expect(violations).toEqual([])
  })
})
