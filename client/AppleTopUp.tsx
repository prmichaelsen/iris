/**
 * Top-up inside the iPhone app: credit packs bought through Apple
 * (design.iris-apple-iap~480d5261). Prices are the ones StoreKit returns.
 */
import { useCallback, useEffect, useState } from 'react'
import { APPLE_PRODUCTS, type AppleBillingInfo, type AppleProductId } from '../shared/apple-products'
import { purchasesPlugin, redeemPurchase, redeemUnfinished, withTimeout } from './apple-iap'
import { BuyButton, PackPicker, type PackTile } from './PackPicker'

const CREDITS: Record<string, string> = { pack_1000: '1,000', pack_2500: '2,500', pack_5000: '5,000' }
const PRODUCTS_TIMEOUT_MS = 15_000

const noteStyle = { fontSize: 13, color: '#a39b8e', textAlign: 'center' } as const

interface AppleTopUpProps {
  apple: AppleBillingInfo
  /** What each pack buys, keyed by pack id. */
  packLabels: Record<string, string>
  /** Credits were added: show it and fetch the balance again. */
  onCredited(): void
}

export default function AppleTopUp({ apple, packLabels, onCredited }: AppleTopUpProps) {
  const plugin = purchasesPlugin()
  const [prices, setPrices] = useState<Record<string, string> | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [selected, setSelected] = useState<string>('pack_2500')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)

  const load = useCallback(() => {
    if (!plugin) return
    setLoadFailed(false)
    withTimeout(plugin.products({ ids: apple.product_ids }), 'timeout', PRODUCTS_TIMEOUT_MS)
      .then(({ products }) => {
        if (products.length === 0) throw new Error('no products')
        setPrices(Object.fromEntries(products.map((p) => [APPLE_PRODUCTS[p.id as AppleProductId], p.displayPrice])))
      })
      .catch(() => setLoadFailed(true))
  }, [plugin, apple.product_ids])

  useEffect(() => { load() }, [load])

  // Anything bought earlier and not yet credited is redeemed on opening.
  useEffect(() => { void redeemUnfinished() }, [])

  if (!plugin) {
    return <p style={{ ...noteStyle, fontSize: 15 }}>Update the app to buy credits.</p>
  }
  if (!prices) {
    return loadFailed ? (
      <>
        <p role="alert" style={{ ...noteStyle, fontSize: 15, margin: 0 }}>Could not load prices from the App Store.</p>
        <BuyButton label="Retry" busy={false} onClick={load} error={null} />
      </>
    ) : (
      <p style={{ ...noteStyle, fontSize: 15 }}>Loading…</p>
    )
  }

  const packs: PackTile[] = apple.product_ids
    .map((productId) => APPLE_PRODUCTS[productId])
    .filter((pack) => prices[pack])
    .map((pack) => ({ id: pack, credits: CREDITS[pack], price: prices[pack], note: packLabels[pack] ?? '' }))
  const current = packs.find((p) => p.id === selected) ?? packs[0]

  const buy = async () => {
    const productId = apple.product_ids.find((id) => APPLE_PRODUCTS[id] === current.id)!
    setMessage(null)
    setWaiting(false)
    setBusy(true)
    try {
      // No timeout: Apple's payment sheet is up and has its own Cancel.
      const bought = await plugin.purchase({ productId, appAccountToken: apple.account_token })
      if (bought.status === 'pending') {
        setWaiting(true)
      } else if (bought.status === 'purchased' && bought.transactionId) {
        const result = await redeemPurchase(plugin, bought.transactionId)
        if (result.status === 'credited') onCredited()
        else if (result.status === 'refunded') setMessage('Apple refunded this purchase.')
        else if (result.status === 'other_account') setMessage('This purchase belongs to another Iris account.')
        else setMessage('This purchase could not be added. Email support@askiris.chat.')
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'The purchase did not go through.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PackPicker packs={packs} selected={current.id} onSelect={setSelected} />
      <BuyButton
        label={busy ? 'Buying…' : `Buy ${current.credits} credits · ${current.price}`}
        busy={busy}
        onClick={() => void buy()}
        error={message}
      />
      {waiting && (
        <p role="status" style={{ ...noteStyle, margin: 0 }}>
          Waiting for approval. Your credits are added once the purchase is approved.
        </p>
      )}
      <span style={noteStyle}>
        Paid with your Apple Account. Credits never expire. Refunds for app purchases are handled by Apple.
      </span>
    </>
  )
}
