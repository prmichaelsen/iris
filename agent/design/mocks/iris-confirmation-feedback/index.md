<!-- @scry.entry
id: design.iris-confirmation-feedback-mocks~c0d4d9d3
kind: design
status: draft
weight: 0.7
tags:
  - "scope:iris"
  - "iris"
  - "topic:ux"
  - "ux"
  - "topic:confirmation"
  - "confirmation"
  - "topic:toast"
  - "toast"
  - "topic:feedback"
  - "feedback"
summary: >
  Three mock options for iris confirmation feedback UI: (A) slide-in
  toast at viewport top, (B) inline notice below the app header, (C)
  success banner inside the billing overlay. Covers two pending fixes:
  §A (email confirmation redirect not shown) and §B (Stripe checkout
  success not confirmed). §D (billing auto-open after Stripe) already
  shipped 2026-12-12 (commit 70995c2). Also: toast notification, iris
  success banner, email confirmed toast, stripe success toast, purchase
  confirmation, confirmation feedback, billing confirmed.
rationale: >
  §A and §B require new visible UI (iris has no toast system). This
  mock pass lets the originator pick the pattern before code is built,
  per the iris-worker charter rule (new UX through mocks first).
applies: >
  building confirmation feedback for iris, adding a toast system to
  iris, showing post-action feedback, email confirmation UX,
  Stripe checkout success UX
seeded_questions:
  - "how should iris show email confirmed"
  - "how should iris confirm a Stripe purchase"
  - "iris toast notification design"
  - "iris confirmation feedback mock"
@scry.entry.end -->

# Iris confirmation feedback — mock options

**Context:** Two open fixes need new UI before they can ship.

- **§A — email confirmation:** worker redirects to `/?confirmed=1`
  or `/?confirm_error=1` after the user clicks their confirmation
  link. The client currently ignores both params. Users see no
  feedback.
- **§B — Stripe success:** `BillingPage` already detects `?success=1`
  and strips it, but shows nothing. Users don't know the purchase
  worked. (§D — auto-opening the billing overlay — shipped
  2026-12-12 at commit 70995c2.)

Both need a brief "it worked" (or "it didn't") message. Iris has no
existing toast or notification system.

Three options below. **Recommendation: Option A.**

---

## Option A — Slide-in toast (recommended)

A thin banner slides down from the top of the viewport, stays 3
seconds, then slides back up. A close button lets the user dismiss
early. Reusable for both §A and §B.

```
┌─────────────────────────────────────────┐  ← viewport top
│  ✓  Email confirmed. You're signed in.  │  ← success (green)
└─────────────────────────────────────────┘
│                                         │
│            app content                  │
│                                         │
└─────────────────────────────────────────┘
```

```
┌─────────────────────────────────────────┐
│  ✓  Purchase confirmed — credits added. │  ← §B (inside billing
└─────────────────────────────────────────┘     overlay, same style)
│  Balance: 240 credits                   │
│  Activity ───────────────────────────── │
│  ...                                    │
└─────────────────────────────────────────┘
```

Error state:
```
┌─────────────────────────────────────────┐
│  ✕  Confirmation link expired — try     │  ← error (red-tinted)
│     signing up again.                   │
└─────────────────────────────────────────┘
```

**Properties:**
- Floats above content; no layout shift
- 3s auto-dismiss, close X always available
- Accessible: role="status" for success, role="alert" for error
- Mobile-safe: full-width on small screens, max-width ~400px on
  desktop
- One component, two severities (success / error)
- Stacks if two fire within the same session (unlikely; just in case)

**Where it lives in code:** a `<ToastStack>` component mounted once
in `IrisAppShell` (above the existing overlays), driven by a small
React context. `showToast(message, severity)` called from:
- the §A URL-param handler in `IrisAppShell.useEffect`
- the §B success handler in `BillingPage.useEffect`

---

## Option B — Inline header notice

A one-line notice row appears just below the app header, pushing
content down. It persists until the user dismisses it. No auto-
dismiss.

```
┌─────────────────────────────────────────┐
│  Iris                              ···  │  ← header
├─────────────────────────────────────────┤
│  ✓  Email confirmed. You can now        │
│     start talking.               ✕ close│  ← notice row
├─────────────────────────────────────────┤
│                                         │
│            app content                  │
│                                         │
└─────────────────────────────────────────┘
```

**Properties:**
- Layout shift (content moves down); jarring on the voice screen
- More accessible for users who miss fast auto-dismiss toasts
- Harder to position correctly when billing overlay is also open
- No auto-dismiss means users might ignore it forever

**Tradeoff vs Option A:** better for users who need time to read it;
worse for the voice conversation screen where any layout shift is
disruptive.

---

## Option C — Inline success state inside BillingPage

For §B only: a "Purchase confirmed" banner appears at the top of the
`BillingPage` overlay when `?success=1` is detected. For §A a
separate simple banner appears above the sign-in form.

```
┌─────────────────────────────────────────┐
│  Billing                           ✕    │  ← overlay header
│─────────────────────────────────────────│
│  ┌─────────────────────────────────┐    │
│  │  ✓  Purchase confirmed!         │    │  ← inline success banner
│  │     Credits added to balance.   │    │
│  └─────────────────────────────────┘    │
│  Balance: 240 credits                   │
│  ...                                    │
└─────────────────────────────────────────┘
```

For §A (email confirm, different context):
```
┌─────────────────────────────────────────┐
│  Sign in                                │
│─────────────────────────────────────────│
│  ┌─────────────────────────────────┐    │
│  │  ✓  Email confirmed!            │    │
│  └─────────────────────────────────┘    │
│  [email ___________________]            │
│  [password _________________]           │
│  [sign in]                              │
└─────────────────────────────────────────┘
```

**Properties:**
- Context-appropriate for §B (the billing overlay is already open)
- Awkward for §A: the user arrives at `/` already signed in, not
  at sign-in. Showing it on the main chat screen requires either
  Option A's floating approach or Option B's header approach anyway
- Needs two separate implementations (billing overlay + main app)
  vs Option A's single reusable component

**Recommendation against:** Option C doesn't generalize cleanly to
§A and would require two implementations instead of one. Option A
achieves the same billing visual with less code.

---

## Summary

| Option | Auto-dismiss | Layout shift | Reusable | Code scope      |
|--------|-------------|--------------|----------|-----------------|
| A      | 3s + close  | None         | Yes      | 1 component     |
| B      | Manual only | Yes          | Yes      | 1 component     |
| C      | 3s or none  | None         | No       | 2 components    |

**Recommendation: A.** Floats above content (no layout shift), works
for both §A and §B with one component, standard pattern users expect.

Pick:
- `1` Option A — slide-in toast (recommended)
- `2` Option B — inline header notice
- `3` Option C — inline BillingPage + sign-in banners
