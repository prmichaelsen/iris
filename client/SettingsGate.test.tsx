// @vitest-environment jsdom
/**
 * Settings weblab gating: the Play sample voice preview sits behind the
 * iris-voice-preview weblab; the page and speed control do not. A section
 * gated off hides only itself.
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

const on: FeatureBundle = { 'iris-voice-preview': { treatment: 'T1', enrolled: true } }
const off: FeatureBundle = { 'iris-voice-preview': { treatment: 'control', enrolled: true } }

describe('SettingsPage voice preview weblab', () => {
  it('hides Play sample and keeps the speed control when iris-voice-preview is off', () => {
    render(<SettingsPage onClose={() => {}} features={off} />)
    expect(screen.queryByRole('button', { name: 'Play sample' })).toBeNull()
    expect(screen.getByText('SPEAKING SPEED')).toBeTruthy()
    expect(screen.getByRole('button', { name: '0.7× speed' })).toBeTruthy()
  })

  it('hides Play sample when the feature is absent from the bundle', () => {
    render(<SettingsPage onClose={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Play sample' })).toBeNull()
    expect(screen.getByText('SPEAKING SPEED')).toBeTruthy()
  })

  it('shows Play sample when iris-voice-preview is T1', () => {
    render(<SettingsPage onClose={() => {}} features={on} />)
    expect(screen.getByRole('button', { name: 'Play sample' })).toBeTruthy()
    expect(screen.getByText('SPEAKING SPEED')).toBeTruthy()
  })
})

describe('SettingsGate', () => {
  it('a section gated off does not hide its siblings', () => {
    render(
      <div>
        <SettingsGate feature="iris-future-section" features={off}><p>gated section</p></SettingsGate>
        <SettingsGate><p>ungated section</p></SettingsGate>
        <SettingsGate feature="iris-voice-preview" features={on}><p>open section</p></SettingsGate>
      </div>,
    )
    expect(screen.queryByText('gated section')).toBeNull()
    expect(screen.getByText('ungated section')).toBeTruthy()
    expect(screen.getByText('open section')).toBeTruthy()
  })
})

describe('IrisAppShell Settings entry', () => {
  it('shows Settings with the speed control for a user with no weblab features and no text-only handler', async () => {
    const { default: IrisAppShell } = await import('./IrisAppShell')
    const { fireEvent } = await import('@testing-library/react')
    const user = { email: 'a@b.c', features: {} } as unknown as React.ComponentProps<typeof IrisAppShell>['user']
    render(
      <IrisAppShell user={user} signOut={async () => {}} footer={null}>
        <div />
      </IrisAppShell>,
    )
    fireEvent.click(screen.getByTestId('more-btn'))
    fireEvent.click(screen.getByTestId('settings-btn'))
    expect(screen.getByText('SPEAKING SPEED')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Play sample' })).toBeNull()
  })
})
