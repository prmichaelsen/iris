/**
 * Shared billing thresholds — imported by both worker and client.
 * Keeping the numbers here prevents silent divergence between the
 * preflight guard and the UI warning.
 */

/** Minimum balance (credits) required to start a turn. */
export const PREFLIGHT_MIN_CREDITS = 20

/** Balance (credits) below which the low-balance notice appears. */
export const LOW_BALANCE_THRESHOLD = 100
