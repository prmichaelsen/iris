// @vitest-environment jsdom
/* @scry.entry
id: code.iris-settings-font-test~f9ef37ec
kind: code
status: active
weight: 0.6
tags: ["topic:iris", "iris", "topic:typography", "typography", "topic:testing", "testing"]
summary: >
  Test of the iris font rule in Settings: voice sample and description lines are serif, labels and speed buttons sans, read from styles.css. Also: serif, sans, Georgia, settings fonts.
rationale: >
  New Settings text has drifted to sans before.
applies: >
  changing Settings CSS, testing computed fonts in iris
seeded_questions:
  - "Which Settings text is serif?"
  - "jsdom computed font-family styles.css test"
@scry.entry.end */
/**
 * iris font rule in Settings: explanatory text and German are serif; labels
 * and speed buttons are sans. Reads the cascade from the real styles.css.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import SettingsPage from './SettingsPage'

beforeAll(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = readFileSync(resolve(__dirname, 'styles.css'), 'utf-8')
  render(
    <SettingsPage
      onClose={() => {}}
      textOnlyMode={false}
      onTextOnlyChange={() => {}}
      features={{ 'iris-speaking-speed': { treatment: 'T1', enrolled: true } }}
    />,
  )
})
afterAll(() => { cleanup(); vi.unstubAllGlobals() })

const font = (el: Element) => getComputedStyle(el).fontFamily

describe('Settings fonts', () => {
  it('draws the voice sample and the toggle description in serif', () => {
    expect(font(screen.getByText('Hallo! Wie war dein Tag?'))).toMatch(/^Georgia/)
    expect(font(screen.getByText('Type messages instead of speaking'))).toMatch(/^Georgia/)
  })

  it('keeps section labels, scale words and speed buttons in sans', () => {
    for (const label of ['INPUT', 'SPEAKING SPEED', 'slower', 'faster']) {
      expect(font(screen.getByText(label))).toMatch(/^system-ui/)
    }
    const speed = screen.getByRole('button', { name: '1× speed' })
    expect(font(speed)).toMatch(/^system-ui/)
  })
})
