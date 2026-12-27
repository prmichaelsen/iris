// @vitest-environment jsdom
/**
 * Settings weblab gating: the speaking-speed section (with its Play sample
 * voice preview) sits behind the iris-speaking-speed weblab; the page and
 * the Text-only switch do not. A section gated off hides only itself.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import SettingsPage from './SettingsPage'
import { SettingsGate } from './SettingsGate'
import type { FeatureBundle } from './barge-in'
import type React from 'react'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ tts_speed: 1 }), { status: 200 })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const on: FeatureBundle = { 'iris-speaking-speed': { treatment: 'T1', enrolled: true } }
const off: FeatureBundle = { 'iris-speaking-speed': { treatment: 'control', enrolled: true } }

function expectNoSpeedSection() {
  expect(screen.queryByText('SPEAKING SPEED')).toBeNull()
  expect(screen.queryByText('slower')).toBeNull()
  expect(screen.queryByRole('button', { name: '0.7× speed' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Play sample' })).toBeNull()
}

describe('SettingsPage speaking-speed weblab', () => {
  it('shows the Text-only switch and no speed section when iris-speaking-speed is off', () => {
    render(<SettingsPage onClose={() => {}} features={off} textOnlyMode={false} onTextOnlyChange={() => {}} />)
    expect(screen.getByRole('switch', { name: 'Text-only mode' })).toBeTruthy()
    expectNoSpeedSection()
  })

  it('shows no speed section when the feature is absent from the bundle', () => {
    render(<SettingsPage onClose={() => {}} textOnlyMode={false} onTextOnlyChange={() => {}} />)
    expect(screen.getByRole('switch', { name: 'Text-only mode' })).toBeTruthy()
    expectNoSpeedSection()
  })

  it('shows the speed control and Play sample when iris-speaking-speed is T1, with no other weblab', () => {
    render(<SettingsPage onClose={() => {}} features={on} textOnlyMode={false} onTextOnlyChange={() => {}} />)
    expect(screen.getByRole('switch', { name: 'Text-only mode' })).toBeTruthy()
    expect(screen.getByText('SPEAKING SPEED')).toBeTruthy()
    expect(screen.getByRole('button', { name: '0.7× speed' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Play sample' })).toBeTruthy()
  })
})

describe('SettingsGate', () => {
  it('a section gated off does not hide its siblings', () => {
    render(
      <div>
        <SettingsGate feature="iris-future-section" features={off}><p>gated section</p></SettingsGate>
        <SettingsGate><p>ungated section</p></SettingsGate>
        <SettingsGate feature="iris-speaking-speed" features={on}><p>open section</p></SettingsGate>
      </div>,
    )
    expect(screen.queryByText('gated section')).toBeNull()
    expect(screen.getByText('ungated section')).toBeTruthy()
    expect(screen.getByText('open section')).toBeTruthy()
  })
})

describe('IrisAppShell Settings entry', () => {
  it('shows Settings with the Text-only switch and no speed control for a user with no weblab features', async () => {
    const { default: IrisAppShell } = await import('./IrisAppShell')
    const { fireEvent } = await import('@testing-library/react')
    const user = { email: 'a@b.c', features: {} } as unknown as React.ComponentProps<typeof IrisAppShell>['user']
    render(
      <IrisAppShell user={user} signOut={async () => {}} footer={null} textOnlyMode={false} onTextOnlyChange={() => {}}>
        <div />
      </IrisAppShell>,
    )
    fireEvent.click(screen.getByTestId('more-btn'))
    fireEvent.click(screen.getByTestId('settings-btn'))
    expect(screen.getByRole('switch', { name: 'Text-only mode' })).toBeTruthy()
    expectNoSpeedSection()
  })
})
