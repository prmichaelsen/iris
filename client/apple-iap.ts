/**
 * The iPhone app's Apple in-app purchases (design.iris-apple-iap~480d5261).
 *
 * The app is this web page inside a Capacitor shell; the shell's native
 * IrisPurchases plugin wraps StoreKit 2. The server grants the credits, and
 * a transaction is finished only after the server says so, so a purchase
 * that could not be redeemed comes back at the next start.
 */
import type { AppleRedeemResult } from '../shared/apple-products'

export interface PurchasesPlugin {
  products(options: { ids: string[] }): Promise<{ products: Array<{ id: string; displayPrice: string }> }>
  purchase(options: { productId: string; appAccountToken: string }): Promise<{
    status: 'purchased' | 'pending' | 'cancelled'
    transactionId?: string
  }>
  unfinished(): Promise<{ transactionIds: string[] }>
  finish(options: { transactionId: string }): Promise<void>
}

interface CapacitorGlobal {
  getPlatform?(): string
  Plugins?: { IrisPurchases?: PurchasesPlugin }
}

const capacitor = (): CapacitorGlobal | undefined =>
  (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor

export const isIosApp = (): boolean => capacitor()?.getPlatform?.() === 'ios'

/** Null in a browser, and in app builds from before Apple purchases. */
export const purchasesPlugin = (): PurchasesPlugin | null =>
  capacitor()?.Plugins?.IrisPurchases ?? null

export const REDEEM_LATER = 'Your purchase is safe. Iris will add the credits shortly.'
const TIMEOUT_MS = 30_000

/** Rejects when the native side or the network does not answer. */
export function withTimeout<T>(promise: Promise<T>, message: string, ms = TIMEOUT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms)
    promise.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (error) => { clearTimeout(timer); reject(error) },
    )
  })
}

/** Ask the server to credit one transaction, then finish it if it says so. */
export async function redeemPurchase(plugin: PurchasesPlugin, transactionId: string): Promise<AppleRedeemResult> {
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS)
  let result: AppleRedeemResult
  try {
    const res = await fetch('/api/billing/apple/redeem', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transaction_id: transactionId }),
      signal: abort.signal,
    })
    if (!res.ok) throw new Error(REDEEM_LATER)
    result = await res.json() as AppleRedeemResult
  } catch {
    throw new Error(REDEEM_LATER)
  } finally {
    clearTimeout(timer)
  }
  if (result.finish) await plugin.finish({ transactionId })
  return result
}

let redeeming: Promise<void> | null = null

/**
 * Redeem whatever StoreKit still holds: purchases approved later ("Ask to
 * Buy") and ones the server could not be reached for. Never throws.
 */
export function redeemUnfinished(): Promise<void> {
  const plugin = purchasesPlugin()
  if (!plugin) return Promise.resolve()
  redeeming ??= (async () => {
    try {
      const { transactionIds } = await plugin.unfinished()
      for (const id of transactionIds) await redeemPurchase(plugin, id).catch(() => {})
    } catch (err) {
      console.warn('[iris apple] unfinished purchases:', err)
    } finally {
      redeeming = null
    }
  })()
  return redeeming
}
