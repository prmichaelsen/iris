/** A word listed in vocab_items at several levels appears once in the study list. */
import { describe, it, expect } from 'vitest'
import Database from 'better-sqlite3'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import worker from '../worker/index'
import type { Env } from '../worker/tools'

describe('GET /api/progress/words study list', () => {
  it('lists each study-list word once', async () => {
    const raw = new Database(':memory:')
    raw.pragma('foreign_keys = OFF')
    const dir = join(process.cwd(), 'migrations')
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) raw.exec(readFileSync(join(dir, f), 'utf-8'))
    const now = Math.floor(Date.now() / 1000)
    raw.prepare("INSERT INTO users (id, email, password_hash, created_at) VALUES ('u','u@test.invalid','h',1)").run()
    raw.prepare("INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES ('t','u',?,?)").run(now, now + 3600)
    raw.prepare("INSERT INTO user_study_list (user_id, lemma, gloss, added_at, last_touched_at) VALUES ('u','zzzwort','mine',1,1)").run()
    const item = raw.prepare(`INSERT INTO vocab_items (language, lemma, display, cefr_level, gloss_en, source, created_at)
      VALUES ('deu','zzzwort','zzzwort',?,?,'goethe',1)`)
    item.run('A1', 'first')
    item.run('A2', 'second')
    const DB = {
      prepare(sql: string) {
        let params: unknown[] = []
        const s = {
          bind(...p: unknown[]) { params = p; return s },
          async first() { return raw.prepare(sql).get(...params) ?? null },
          async all() { return { results: raw.prepare(sql).all(...params) } },
          async run() { return { meta: { changes: raw.prepare(sql).run(...params).changes } } },
        }
        return s
      },
    }
    const res = await worker.fetch(
      new Request('https://askiris.chat/api/progress/words', { headers: { Cookie: 'iris_session=t' } }),
      { DB } as unknown as Env,
      { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext,
    )
    const data = await res.json() as { studyList?: unknown; study_list?: unknown }
    const list = (data.studyList ?? data.study_list) as Array<{ lemma: string; gloss: string }>
    expect(list.map((w) => [w.lemma, w.gloss])).toEqual([['zzzwort', 'first']])
  })
})
