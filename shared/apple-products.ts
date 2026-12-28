/**
 * Apple in-app purchase products (design.iris-apple-iap~480d5261). Each one
 * sells the same credits as the web pack of the same name. Prices live in
 * App Store Connect; the app shows the price StoreKit returns.
 */
export const APPLE_BUNDLE_ID = 'chat.askiris.app'

export const APPLE_PRODUCTS = {
  'chat.askiris.app.pack1000': 'pack_1000',
  'chat.askiris.app.pack2500': 'pack_2500',
  'chat.askiris.app.pack5000': 'pack_5000',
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
