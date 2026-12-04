import { describe, it, expect } from 'vitest'
import { isBargeinEnabled } from '../client/barge-in'

describe('isBargeinEnabled', () => {
  it('T1 account: barge-in enabled', () => {
    expect(
      isBargeinEnabled({ 'iris-barge-in': { treatment: 'T1', enrolled: true } }),
    ).toBe(true)
  })

  it('control account (string "control" treatment): barge-in disabled', () => {
    // Server returns treatment:"control" for the control group, not null.
    expect(
      isBargeinEnabled({ 'iris-barge-in': { treatment: 'control', enrolled: false } }),
    ).toBe(false)
  })

  it('control account (null treatment): barge-in disabled', () => {
    // Guard for missing/null treatment (e.g. fetch failure or feature off).
    expect(
      isBargeinEnabled({ 'iris-barge-in': { treatment: null, enrolled: false } }),
    ).toBe(false)
  })

  it('missing bundle: barge-in disabled (control default)', () => {
    expect(isBargeinEnabled(undefined)).toBe(false)
  })

  it('missing feature key: barge-in disabled', () => {
    expect(isBargeinEnabled({})).toBe(false)
  })

  it('non-T1 treatment: barge-in disabled', () => {
    expect(
      isBargeinEnabled({ 'iris-barge-in': { treatment: 'T2', enrolled: true } }),
    ).toBe(false)
  })
})
