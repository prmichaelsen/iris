/**
 * Tests for worker/cron-jobs.ts
 *
 * Verifies:
 *   - The "0 2 * * *" trigger dispatches only runExpiredCreditRefunds.
 *   - The "10 2 * * *" trigger dispatches only runProviderAlerts.
 *   - The "20 2 * * *" trigger dispatches only runFeedbackDigest.
 *   - The "0 3 * * *" trigger dispatches only runValidatorSeeder.
 *   - An unknown cron string dispatches nothing.
 *   - A throwing runExpiredCreditRefunds does not prevent runProviderAlerts
 *     or runFeedbackDigest from running on their own separate triggers.
 *   - Errors are caught and logged (dispatchCronJob never throws).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock the three job modules before importing cron-jobs
vi.mock('../worker/billing', () => ({
  runExpiredCreditRefunds: vi.fn().mockResolvedValue({ processed: 0, skipped: 0, failed: 0 }),
}))
vi.mock('../worker/provider-checks', () => ({
  runProviderAlerts: vi.fn().mockResolvedValue(undefined),
  sendReactiveAlert: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../worker/feedback-digest', () => ({
  runFeedbackDigest: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../worker/content-validator', () => ({
  runValidatorSeeder: vi.fn().mockResolvedValue(undefined),
}))

import { dispatchCronJob, CRON_JOBS } from '../worker/cron-jobs'
import { runExpiredCreditRefunds } from '../worker/billing'
import { runProviderAlerts } from '../worker/provider-checks'
import { runFeedbackDigest } from '../worker/feedback-digest'
import { runValidatorSeeder } from '../worker/content-validator'

type MockFn = ReturnType<typeof vi.fn>

// Minimal Env stub — only the fields cron jobs actually use
const ENV_STUB = {
  DB: {} as D1Database,
  ADMIN_ALERT_EMAIL: 'admin@example.com',
  MANDRILL_API_KEY: 'test-key',
} as Parameters<typeof dispatchCronJob>[1]

describe('CRON_JOBS registry', () => {
  it('registers exactly four entries', () => {
    expect(Object.keys(CRON_JOBS)).toHaveLength(4)
  })

  it('covers the expected trigger strings', () => {
    expect(CRON_JOBS).toHaveProperty('0 2 * * *')
    expect(CRON_JOBS).toHaveProperty('10 2 * * *')
    expect(CRON_JOBS).toHaveProperty('20 2 * * *')
    expect(CRON_JOBS).toHaveProperty('0 3 * * *')
  })
})

describe('dispatchCronJob — routing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('"0 2 * * *" calls runExpiredCreditRefunds and nothing else', async () => {
    await dispatchCronJob('0 2 * * *', ENV_STUB)
    expect(runExpiredCreditRefunds as MockFn).toHaveBeenCalledOnce()
    expect(runProviderAlerts as MockFn).not.toHaveBeenCalled()
    expect(runFeedbackDigest as MockFn).not.toHaveBeenCalled()
  })

  it('"10 2 * * *" calls runProviderAlerts and nothing else', async () => {
    await dispatchCronJob('10 2 * * *', ENV_STUB)
    expect(runProviderAlerts as MockFn).toHaveBeenCalledOnce()
    expect(runExpiredCreditRefunds as MockFn).not.toHaveBeenCalled()
    expect(runFeedbackDigest as MockFn).not.toHaveBeenCalled()
  })

  it('"20 2 * * *" calls runFeedbackDigest and nothing else', async () => {
    await dispatchCronJob('20 2 * * *', ENV_STUB)
    expect(runFeedbackDigest as MockFn).toHaveBeenCalledOnce()
    expect(runExpiredCreditRefunds as MockFn).not.toHaveBeenCalled()
    expect(runProviderAlerts as MockFn).not.toHaveBeenCalled()
  })

  it('"0 3 * * *" calls runValidatorSeeder and nothing else', async () => {
    await dispatchCronJob('0 3 * * *', ENV_STUB)
    expect(runValidatorSeeder as MockFn).toHaveBeenCalledOnce()
    expect(runExpiredCreditRefunds as MockFn).not.toHaveBeenCalled()
    expect(runProviderAlerts as MockFn).not.toHaveBeenCalled()
    expect(runFeedbackDigest as MockFn).not.toHaveBeenCalled()
  })

  it('unknown cron string dispatches nothing', async () => {
    await dispatchCronJob('*/15 * * * *', ENV_STUB)
    expect(runExpiredCreditRefunds as MockFn).not.toHaveBeenCalled()
    expect(runProviderAlerts as MockFn).not.toHaveBeenCalled()
    expect(runFeedbackDigest as MockFn).not.toHaveBeenCalled()
  })
})

describe('dispatchCronJob — isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('a throwing refunds job does not prevent provider alerts on "10 2 * * *"', async () => {
    // runExpiredCreditRefunds throws when called on "0 2 * * *"
    ;(runExpiredCreditRefunds as MockFn).mockRejectedValueOnce(new Error('stripe down'))

    // Fire the refunds trigger — should not throw
    await expect(dispatchCronJob('0 2 * * *', ENV_STUB)).resolves.toBeUndefined()

    // The alerts trigger runs independently and succeeds
    await dispatchCronJob('10 2 * * *', ENV_STUB)
    expect(runProviderAlerts as MockFn).toHaveBeenCalledOnce()
  })

  it('a throwing refunds job does not prevent feedback digest on "20 2 * * *"', async () => {
    ;(runExpiredCreditRefunds as MockFn).mockRejectedValueOnce(new Error('stripe down'))

    await expect(dispatchCronJob('0 2 * * *', ENV_STUB)).resolves.toBeUndefined()

    await dispatchCronJob('20 2 * * *', ENV_STUB)
    expect(runFeedbackDigest as MockFn).toHaveBeenCalledOnce()
  })

  it('dispatchCronJob never throws even when job rejects', async () => {
    ;(runFeedbackDigest as MockFn).mockRejectedValueOnce(new Error('mandrill down'))
    await expect(dispatchCronJob('20 2 * * *', ENV_STUB)).resolves.toBeUndefined()
  })
})
