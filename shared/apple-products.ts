/**
 * Apple in-app purchase products (design.iris-apple-iap~480d5261). The prices
 * match the web packs and each buys fewer credits, to cover Apple's share
 * (questions 1230 and 1256). Prices live in App Store Connect; the app shows
 * the price StoreKit returns. A product id carries its credit amount and
 * cannot be reused once created.
 */
export const APPLE_BUNDLE_ID = 'chat.askiris.app'

export const APPLE_PRODUCTS = {
  'chat.askiris.app.pack850': { pack: 'apple_850', credits: 850, usd_cents: 999 },
  'chat.askiris.app.pack2100': { pack: 'apple_2100', credits: 2_100, usd_cents: 2_499 },
  'chat.askiris.app.pack4250': { pack: 'apple_4250', credits: 4_250, usd_cents: 4_999 },
} as const

export type AppleProductId = keyof typeof APPLE_PRODUCTS

export const APPLE_PRODUCT_IDS = Object.keys(APPLE_PRODUCTS) as AppleProductId[]

/** Sent with GET /api/billing when this account may buy through Apple. */
export interface AppleBillingInfo {
  account_token: string
  product_ids: AppleProductId[]
}

export interface AppleRedeemResult {
  status: 'credited' | 'refunded' | 'other_account' | 'rejected'
  /** True when the app may finish the transaction with StoreKit. */
  finish: boolean
  credits?: number
}
