<!-- @scry.entry
id: design.iris-apple-iap~480d5261
kind: design
status: active
weight: 0.85
tags: ["topic:iris", "iris", "topic:billing", "billing", "topic:apple", "apple",
       "topic:iap", "iap", "topic:ios", "ios"]
summary: >
  How Iris sells credit packs through Apple in-app purchase in the iPhone
  app (originator answer to question 941): a small StoreKit 2 Capacitor
  plugin, server-side redemption checked against Apple's App Store Server
  API, the originator's App Store Connect steps, and the refund and terms
  changes. Units 1-3 are built and off until the key is set; the plugin is
  on iris-mobile branch iris-worker/apple-iap. Also: IRIS_APPLE_IAP,
  IRIS_APPLE_SANDBOX_USER_IDS, APPLE_IAP_KEY, in-app purchase, StoreKit, IrisPurchases, appAccountToken,
  sandbox, App Store Server Notifications, Paid Apps agreement, Small
  Business Program, credit_lots apple, 12-month refund job, in-app credit
  amounts, fewer credits per dollar, question 1230, question 1256, pack850, pack2100, pack4250, apple_850.
rationale: >
  The pieces are spread over three systems, and two of them (the 12-month
  refund job and the sandbox used by App Review) lose money or fail review
  if missed.
applies: >
  building Iris in-app purchase, changing Iris billing or refunds, preparing
  the App Store submission, setting up App Store Connect for Iris
extras:
  lifecycle: decided
seeded_questions:
  - "How does Iris sell credits in the iPhone app?"
  - "What must the originator do in App Store Connect for Iris purchases?"
  - "iris apple in-app purchase design receipt validation"
  - "How many credits does an Iris in-app pack give?"
  - "What are the Iris Apple product ids?"
  - "Are Apple purchases refunded by the 12-month job?"
@scry.entry.end -->

# Iris credit packs through Apple in-app purchase

The originator chose Apple in-app purchase for credit packs in the iPhone
app (question 941, 2026-12-28). The web keeps Stripe. Credits are one
balance per account, whichever shop sold them.

## Shape

```
 iPhone app (WebView of askiris.chat)
   Billing page --> IrisPurchases plugin --> Apple payment sheet
        |                                        |
        |  transaction id <----------------------+
        v
 POST /api/billing/apple/redeem --> App Store Server API (Apple)
        |                           "what is transaction X?"
        v
   credit_lots + credit_ledger (once per transaction)
        |
        v
   plugin.finish(transaction)

 Apple --> POST /api/billing/apple/notifications (refunds)
```

## Decisions

- **Own plugin, no RevenueCat.** About 100 lines of Swift on StoreKit 2:
  `products`, `purchase(productId, appAccountToken)`, `unfinished`,
  `finish`. No third party sees purchases and nothing takes a share on top
  of Apple's. It is registered in the app's bridge view controller and is
  reachable from the live site as `Capacitor.Plugins.IrisPurchases`.
- **The server asks Apple.** The client sends only a transaction id. The
  Worker reads that transaction from the App Store Server API with a JWT
  signed by an In-App Purchase key, and grants from what Apple returns.
  The app cannot forge credits, and no certificate-chain code is needed.
- **The buyer is bound to the account.** Each user gets a random UUID
  (`users.apple_account_token`), passed to Apple as `appAccountToken`. A
  transaction is credited only to the account whose token it carries.
- **One grant per transaction.** The lot's payment id is
  `apple:<transactionId>`, which is unique. A repeat redeem returns
  success without granting.
- **Finish after the grant.** The app finishes the transaction only after
  the server says it is credited. Unfinished ones come back at the next
  start and are redeemed then.
- **Sandbox purchases grant only to listed accounts.** TestFlight and App
  Review pay with Apple's sandbox, which costs nothing. The Worker accepts
  a sandbox transaction only for the reviewer account and the test ids in
  an allowlist, so free sandbox purchases cannot mint real credits.
- **Refunds are Apple's.** On a `REFUND` notification the Worker re-reads
  the transaction from Apple and takes back the lot's unspent credits, as
  the Stripe webhook does.

## Changes that are easy to miss

- **The 12-month refund job must skip `apple:` lots.** Iris cannot refund
  an Apple payment, and the job would call Stripe with an id Stripe does
  not know.
- **Terms of service** must say that purchases made in the app are
  refunded through Apple, and that the 12-month refund applies to web
  purchases. The delete-account sheet says bought credits are refunded to
  your card; it needs the same distinction.
- **The app must not show Stripe.** When the platform is iOS and Apple
  purchases are switched on, the Billing page shows only the Apple packs.
  An older build without the plugin shows "Update the app to buy credits".

## Products

Consumable in-app purchases, created through the App Store Connect API
once the agreements are signed. Prices match the web. Each pack buys
fewer credits than on the web, to cover Apple's share (question 1230);
the originator picked the amounts (question 1256, 2026-12-29):

| price  | product id                   | app credits | web credits |
|--------|------------------------------|-------------|-------------|
| $9.99  | `chat.askiris.app.pack850`   | 850         | 1,000       |
| $24.99 | `chat.askiris.app.pack2100`  | 2,100       | 2,500       |
| $49.99 | `chat.askiris.app.pack4250`  | 4,250       | 5,000       |

The amounts give at least a web credit's earnings per credit when Apple
keeps 15% (the Small Business Program). Apple pays out $8.49, $21.24 and
$42.49 at 15%, and $6.99, $17.49 and $34.99 at 30%, before tax. At the
billing design's 2.5x markup, 1,000 credits cost about $4 upstream, so the
packs stay above cost at either rate.

Product ids carry the credit amount and cannot be reused. The code sells
these amounts (`shared/apple-products.ts`). In the database an Apple
purchase has ledger source `apple_850`, `apple_2100` or `apple_4250`; its
lot has source `custom`, because `credit_lots.source` has a CHECK for the
web pack ids, and its payment id `apple:<transactionId>` marks it as Apple.

## Build units

Nothing here reaches TestFlight users until the agreements are signed and
the products exist. A push to iris-mobile `main` builds to TestFlight, so
the plugin is built on a branch.

1. Worker: redeem and notification routes, `apple_account_token` migration,
   sandbox allowlist, refund-job exclusion, tests. Off until the key is set.
2. Web: the iOS Billing page and unfinished-transaction handling, plus the
   terms and delete-sheet wording.
3. iris-mobile (branch): the plugin and its registration.
4. Switch on: create products, set the key, set the notification URL, run
   the pre-launch checks, merge the branch, test a sandbox purchase.

Failure handling: a cancelled sheet changes nothing; a failed or
unreachable redeem shows a message and retries at the next start; a
pending "Ask to Buy" purchase is redeemed when it arrives. Web users see no
change.

## Switches (built 2026-12-28)

| name                          | kind   | meaning                                  |
|-------------------------------|--------|------------------------------------------|
| `APPLE_IAP_KEY`               | secret | contents of the In-App Purchase `.p8`    |
| `APPLE_IAP_KEY_ID`            | secret | its Key ID                               |
| `APPLE_IAP_ISSUER_ID`         | secret | the Issuer ID                            |
| `IRIS_APPLE_SANDBOX_USER_IDS` | var    | accounts that may redeem free purchases  |
| `IRIS_APPLE_IAP`              | var    | `on` shows the Apple packs to everyone   |

Without the three secrets nothing changes anywhere. With them and without
`IRIS_APPLE_IAP=on`, only the reviewer account and the sandbox ids see the
Apple packs in the app, so the purchase can be tested on TestFlight first.
Turn it `on` only after the plugin build is what users run: an older build
then shows "Update the app to buy credits".

The reviewer account needs no id in the list: it is matched by its address.

iris-mobile branch `iris-worker/apple-iap` holds the plugin. It compiled on
Codemagic (workflow `ios-compile`, build 6b3268ca, 2026-12-28). It has not
run on a phone.

The notification URL for App Store Connect (version 2, both production and
sandbox) is `https://askiris.chat/api/billing/apple/notifications`.

## What only the originator can do

1. **Sign the Paid Apps agreement:** App Store Connect, Business,
   Agreements. Account Holder only.
2. **Add the bank account and tax forms** on the same page. Nothing can be
   sold, even in testing, until these are active (unverified today).
3. **Enroll in the Small Business Program** for 15% instead of the standard
   rate: https://developer.apple.com/app-store/small-business-program/
   (read 2026-12-28: under 1 million USD of proceeds; takes effect after
   the end of the Apple fiscal month in which it is approved).
4. **Create an In-App Purchase key:** Users and Access, Integrations,
   In-App Purchase. Download the `.p8` once and drop it as a secret, with
   the Key ID and Issuer ID.

The products and the notification URL are agent work: the existing App
Store Connect API key can reach the app record (checked 2026-12-28; it has
no in-app purchases yet).
