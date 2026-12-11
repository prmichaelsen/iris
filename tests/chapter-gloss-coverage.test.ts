/**
 * Chapter gloss coverage lint
 *
 * Every published Goethe v3 chapter must have an English gloss in
 * CHAPTER_GLOSS (worker/index.ts).  Without a gloss the By-level tab
 * shows a blank subtitle for that chapter.
 *
 * The test reads:
 *   - worker/index.ts to extract the CHAPTER_GLOSS map
 *   - pipeline-data/migration_goethe_v3_deu.sql to find all chapter names
 *     (all goethe-v3 chapters are set to is_published=1 by the migration)
 *
 * Failure means a published chapter has no English name and needs to be
 * added to CHAPTER_GLOSS.
 */
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, it, expect } from 'vitest'

const ROOT = resolve(__dirname, '..')

function extractChapterGloss(): Record<string, string> {
  const src = readFileSync(resolve(ROOT, 'worker/index.ts'), 'utf-8')
  // Find the CHAPTER_GLOSS block
  const startIdx = src.indexOf('const CHAPTER_GLOSS: Record<string, string> = {')
  if (startIdx === -1) throw new Error('CHAPTER_GLOSS not found in worker/index.ts')
  const endIdx = src.indexOf('\n}', startIdx)
  if (endIdx === -1) throw new Error('CHAPTER_GLOSS closing brace not found')
  const block = src.slice(startIdx, endIdx + 2)

  const result: Record<string, string> = {}
  // Match lines like: 'Key': 'Value',
  const lineRe = /^\s+'([^']+)':\s+'([^']+)',?\s*$/gm
  let m: RegExpExecArray | null
  while ((m = lineRe.exec(block)) !== null) {
    result[m[1]] = m[2]
  }
  return result
}

function extractPublishedThemes(): string[] {
  const sql = readFileSync(
    resolve(ROOT, 'pipeline-data/migration_goethe_v3_deu.sql'),
    'utf-8',
  )
  // All INSERT INTO lessons rows — all chapters are published (see UPDATE SET is_published=1)
  const themes: string[] = []
  const re =
    /INSERT INTO lessons \([^)]+\) VALUES \('deu', '[^']*', \d+, '([^']+)', 'goethe-v3', 0\);/g
  let m: RegExpExecArray | null
  while ((m = re.exec(sql)) !== null) {
    if (!themes.includes(m[1])) themes.push(m[1])
  }
  return themes
}

describe('Chapter gloss coverage', () => {
  it('every published A1/A2/B1 chapter has an English name in CHAPTER_GLOSS', () => {
    const gloss = extractChapterGloss()
    const themes = extractPublishedThemes()

    expect(themes.length).toBeGreaterThan(0)

    const missing = themes.filter((t) => !(t in gloss) || gloss[t].trim() === '')
    if (missing.length > 0) {
      throw new Error(
        `${missing.length} published chapter(s) missing from CHAPTER_GLOSS:\n` +
          missing.map((t) => `  '${t}'`).join('\n') +
          '\n\nAdd entries to the CHAPTER_GLOSS map in worker/index.ts.',
      )
    }
  })
})
