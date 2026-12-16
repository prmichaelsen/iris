/**
 * Guard: IrisConversationDO handles string messages only after onConnect
 * has finished.
 *
 * The client goes Idle on server_connected, the first thing onConnect
 * sends; onConnect then loads D1 state and sends character_state, chats
 * and history. A text_input typed in that window (text-only mode makes
 * this easy) ran alongside onConnect: the turn's transcript showed, then
 * the history burst replaced it and the reply never finished (live E2E,
 * 2026-12-16). onMessage now awaits connectReady first.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const src = readFileSync(join(__dirname, '..', 'worker', 'durable-objects', 'IrisConversationDO.ts'), 'utf8')

describe('IrisConversationDO connectReady', () => {
  it('onConnect records the in-flight connect as connectReady', () => {
    const m = src.match(/protected onConnect\([^)]*\)[^{]*\{([\s\S]*?)\n {2}\}/)
    expect(m).toBeTruthy()
    expect(m![1]).toMatch(/this\.connectReady\s*=/)
    expect(m![1]).toContain('onConnectInner')
  })

  it('string messages await connectReady before handling', () => {
    const body = src.slice(src.indexOf('protected async onMessage('))
    const wait = body.indexOf('await this.connectReady')
    const handle = body.indexOf('await this.handleStringMessage(')
    expect(wait).toBeGreaterThan(-1)
    expect(handle).toBeGreaterThan(wait)
  })
})
