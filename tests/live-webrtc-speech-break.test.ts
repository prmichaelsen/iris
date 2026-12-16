/* @scry.entry
id: code.iris-live-webrtc-speech-break-test~672d045c
kind: code
status: active
weight: 0.5
tags: ["scope:iris", "iris", "topic:webrtc", "webrtc", "topic:tts", "tts", "karl", "regression-test", "weblab:iris-live-webrtc"]
summary: >
  Regression test for Karl's final quest line playing late on iris live
  calls (ElevenLabs WebRTC). Checks speechBreak ends the text streamed to
  ElevenLabs with a space, and that runTurn calls textPause after a
  tool_use stop and before tools run. Also: ElevenLabs buffer words,
  trailing space flush, character last line late, quest end audio delay,
  custom LLM SSE.
rationale: >
  ElevenLabs held a short line with no trailing space until more text
  came; Karl's last line waited through the quest-end tool run and played
  only when Iris's wrap-up arrived (2026-12-15).
applies: >
  changing live-webrtc text streaming, editing the runTurn tool loop,
  debugging late or missing audio on live calls
seeded_questions:
  - "Why did Karl's last line play only after Iris's message?"
  - "ElevenLabs custom LLM text held until next message"
  - "live webrtc speechBreak textPause test"
@scry.entry.end */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { speechBreak } from '../worker/live-webrtc-turn'

const KARL_LAST = "Jaja, hab ick schon. Mach's jut — tschüss!"

describe('speechBreak (text streamed to ElevenLabs before a tool run)', () => {
  it("ends Karl's last quest line with a space so ElevenLabs speaks it before the quest-end tool", () => {
    expect(speechBreak(KARL_LAST)).toBe(' ')
  })

  it('adds nothing when the sent text already ends in a space or newline', () => {
    expect(speechBreak(KARL_LAST + ' ')).toBe('')
    expect(speechBreak(KARL_LAST + '\n')).toBe('')
  })

  it('adds nothing when nothing speakable was sent (tool call with no text first)', () => {
    expect(speechBreak('')).toBe('')
    expect(speechBreak('   ')).toBe('')
  })

  it('ends text without final punctuation too', () => {
    expect(speechBreak('Moment, ich schaue nach')).toBe(' ')
  })
})

describe('IrisConversationDO wiring', () => {
  const src = readFileSync(join(__dirname, '../worker/durable-objects/IrisConversationDO.ts'), 'utf8')

  it('the live-webrtc request passes a textPause that writes speechBreak to the SSE stream', () => {
    expect(src).toMatch(/textPause: \(\) => \{\s*const b = speechBreak\(guard\.sent\)\s*if \(b\) \{ guard\.sent \+= b; sse\.write\(b\) \}/)
  })

  it('runTurn calls textPause after a tool_use stop and before any tool runs', () => {
    const stop = src.indexOf("if (finalMsg.stop_reason !== 'tool_use' || toolUseBlocks.length === 0) break")
    const pause = src.indexOf('opts.textPause?.()', stop)
    const toolRun = src.indexOf('for (const block of toolUseBlocks)', stop)
    expect(stop).toBeGreaterThan(0)
    expect(pause).toBeGreaterThan(stop)
    expect(toolRun).toBeGreaterThan(pause)
  })

  it('the paragraph separator after tools no longer writes a second space', () => {
    expect(src).not.toContain("opts.textSink?.(' ')")
  })
})
