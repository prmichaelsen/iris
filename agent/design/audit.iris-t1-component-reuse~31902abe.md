<!-- @scry.entry
id: audit.iris-t1-component-reuse~31902abe
kind: audit
status: active
weight: 0.9
tags:
  - "topic:iris-components"
  - "iris-components"
  - "topic:refactor"
  - "refactor"
  - "scope:iris"
  - "iris"
  - "topic:design-system"
  - "design-system"
summary: >
  T1 reusable-component audit (2026-12-10). Inventories repeated UI patterns
  across IrisAppV2.tsx, IrisAppShell.tsx, widgets/, and page files. Top
  findings: (1) 12 primary-button implementations with 5 different
  border-radii and inconsistent italic/font rules — single IrisButton
  component covers all; (2) 5 text-input implementations with 4 different
  border-radii — single IrisInput covers widget cases; (3) 5 secondary/ghost
  retake buttons copy-pasted across widgets with identical CSS; (4) 6 pill
  and chip systems serving overlapping functions; (5) text-based loading
  states duplicated alongside the shared InlineSpinner. No code changes —
  findings and proposals only. Also: iris component audit, design-system,
  shared components, IrisButton, IrisInput, retake button, pill chip,
  loading state, one-offs, extract, button variants, border-radius drift.
rationale: >
  Originator directed an audit before any refactor: "we have a lot of
  one-offs." This doc enumerates every repeated pattern, its current
  implementations, how copies diverge, and a proposed shared component with
  props. Originator picks which extractions to build; nothing ships from
  this doc alone.
applies: >
  extracting shared iris components, adding a new UI pattern to iris,
  writing a new widget, reviewing iris button or input styling,
  starting the component gallery
seeded_questions:
  - "How many primary button implementations does iris T1 have?"
  - "What iris T1 components are candidates for extraction?"
  - "iris T1 component audit one-offs"
  - "iris shared components reusable"
  - "IrisButton IrisInput extraction candidates"
  - "iris T1 retake button copies"
  - "iris pill chip audit"
@scry.entry.end -->

# Iris T1 Reusable-Component Audit

**Date:** 2026-12-10
**Scope:** T1 only — `client/IrisAppV2.tsx`, `client/IrisAppShell.tsx`,
`client/BottomSheet.tsx`, `client/widgets/*.tsx`, and all page files
(`AuthGate.tsx`, `SignInPage.tsx`, `SignUpPage.tsx`, `HomePage.tsx`,
`BillingPage.tsx`, `ProgressPage.tsx`, `LettersPage.tsx`, `WordStudyView.tsx`,
`XpBlock.tsx`, `TranslateSwap.tsx`, `WordHoverText.tsx`, `FlashcardWidget.tsx`).
Excludes: `IrisAppV1.tsx` (being removed), `PlayButton` (already shared),
`BottomSheet` (already shared), `InlineSpinner` (already shared).

Styling audit `audit.iris-t1-styling~8d93fed9` covers color tokens and the
italic/upright button rule. This doc cross-references it rather than
repeating those findings.

---

## Shared components already in place

| Component       | File                     | Used by                                               |
|-----------------|--------------------------|-------------------------------------------------------|
| `BottomSheet`   | `client/BottomSheet.tsx` | IrisAppV2, IrisMyMemories (delete / close confirms)   |
| `PlayButton`    | `client/PlayButton.tsx`  | IrisAppV2, HomePage, WordHoverText, WordStudyView     |
| `InlineSpinner` | `client/InlineSpinner.tsx` | TranslateSwap, WordHoverText, GeneratedQuiz (3×)    |

---

## Pattern 1 — Primary buttons (filled, accent background)

**12 separate CSS classes, all rendering a filled orange/accent button.**

### Inventory

| Class                 | File : line              | Border-radius     | font-style | Min/explicit height | Border                   |
|-----------------------|--------------------------|-------------------|------------|---------------------|--------------------------|
| `.lang-sheet-confirm` | IrisAppShell.tsx:268     | 0.4rem            | italic     | none                | 2px solid var(--accent)  |
| `.auth-submit`        | AuthGate.tsx             | 0.4rem            | italic     | none                | 2px solid var(--accent)  |
| `.def-submit`         | widgets/Definition.tsx:79 | 0.5rem           | normal     | none                | 1px solid var(--border)  |
| `.fb-submit`          | widgets/FillBlank.tsx:157 | 0.5rem           | normal     | none                | 1px solid var(--border)  |
| `.fcf-go`             | widgets/FlashcardFreeform.tsx:122 | 0.625rem | normal   | 48px                | none                     |
| `.gq-submit`          | widgets/GenderPick.tsx (gq-submit area) | 0.5rem | normal | none            | 1px solid var(--border)  |
| `.letters-send-btn`   | LettersPage.tsx:198      | 0.4rem            | normal     | none; font-weight:600 | none                  |
| `.homepage-cta`       | HomePage.tsx:303 (`<a>`) | 999px (pill)      | italic     | 58px                | none                     |
| `.authpage-submit`    | SignInPage.tsx:120, SignUpPage.tsx:181 | 999px (pill) | italic | 44px; height 56px | none           |
| `.quiz-submit`        | GeneratedQuiz.tsx:910, 987 | 10px             | normal     | 48px                | none                     |
| `.quiz-weiter`        | GeneratedQuiz.tsx:527    | 10px              | normal     | 48px                | none                     |
| `.quiz-action-primary`| GeneratedQuiz.tsx:816    | 999px (pill)      | italic     | 46px; inline-flex   | 1px solid var(--accent)  |
| `.bs-btn-primary`     | BottomSheet.tsx (shared) | 999px (pill)      | normal     | 48px; full-width    | 1px solid var(--accent)  |
| `.mic-gate-btn`       | IrisAppV2.tsx (inherits `.mic`) | n/a      | —          | —                   | —                        |

### How copies differ

**Border-radius spectrum:** 0.4rem (6px) · 0.5rem (8px) · 0.625rem (10px) ·
10px · 999px (pill). Five values, no written rule for when each applies.

**Font-style split:** italic on page-level CTAs (homepage, auth, lang-sheet,
quiz results) and upright on in-exercise submits. This split is intentional
per the styling audit (`audit.iris-t1-styling~8d93fed9`) but no component
enforces it.

**Minimum touch target:** 48px on some exercise buttons; none set on others;
44px on authpage. `letters-send-btn` has no min-height at all.

**Border:** `.def-submit`, `.fb-submit`, `.gq-submit` use `1px solid
var(--border)` — a gray border around an orange button. `.auth-submit` uses
`2px solid var(--accent)` — an orange border. The rest have no border or
`1px solid var(--accent)`. Not obviously intentional.

### Proposed component

```tsx
<IrisButton
  variant="primary"           // "primary" | "secondary" | "ghost"
  shape="rect" | "pill"       // rect = 10px radius; pill = 999px
  italic?                     // true = Iris voice; false (default) = chrome
  size="md" | "lg"            // md = 48px height; lg = 56px
  fullWidth?                  // BottomSheet-style full-width
  disabled?
  loading?
  onClick | href | type="submit"
>
```

**Decision needed:** Which existing copy should be canonical for each
shape+italic combo? The `bs-btn-primary` / `quiz-action-primary` / `.authpage-submit`
all use the pill shape but differ in font-size (16px vs 1rem vs 20px), border
presence, and min-height (48 vs 46 vs 44/56). Pick one.

**Effort:** Medium. 12 CSS classes to remove, 12 call sites to update.
Pure mechanical swap; no logic change. Regression risk: low, but every
exercise widget and page-level form is touched — visual gate required.

---

## Pattern 2 — Secondary / ghost buttons (outline, no fill)

**6+ separate retake-button classes with nearly identical CSS.**

### Inventory

| Class             | File : line                       | Border-radius | font-style | Height |
|-------------------|-----------------------------------|---------------|------------|--------|
| `.fc-btn-retake`  | FlashcardWidget.tsx:242           | 999px         | italic     | 44px   |
| `.gp-btn-retake`  | GenderPick.tsx:222                | 999px         | italic     | 44px   |
| `.fb-btn-retake`  | FillBlank.tsx:216                 | 999px         | italic     | 44px   |
| `.fcf-btn-retake` | FlashcardFreeform.tsx:191         | 999px         | italic     | 44px   |
| `.def-retake`     | Definition.tsx:129                | 999px         | italic     | padding-only (smaller) |
| `.quiz-action-ghost` | GeneratedQuiz.tsx:813          | 999px         | italic     | 46px; inline-flex      |
| `.lang-sheet-cancel` | IrisAppShell.tsx               | 0.4rem        | normal     | padding-only           |
| `.bs-btn-secondary`  | BottomSheet.tsx (shared)       | 999px         | normal     | 48px; full-width       |

### How copies differ

`.fc-btn-retake`, `.gp-btn-retake`, `.fb-btn-retake`, `.fcf-btn-retake` are
**byte-for-byte identical** (height 44px, padding 0 1.125rem, border-radius
999px, border 1px solid var(--border), italic, hover: accent border +
user-bg fill). They exist only because each widget lives in its own CSS
block. This is the clearest extraction candidate.

`.def-retake` is the same look but uses padding-based sizing with no explicit
height, so it renders slightly smaller. Visual inconsistency.

`.quiz-action-ghost` is functionally the same ghost pill but adds
`display:inline-flex`, `gap:0.5rem`, and `min-height:46px` (vs 44px).

`.lang-sheet-cancel` is shaped differently (0.4rem radius, border-only, no
fill on hover) — it functions as a cancel button, not a retake. Its
candidacy for the shared component is a **decision needed**.

### Proposed component

Merge the four identical retake variants into `IrisButton variant="ghost"`.
`.quiz-action-ghost` and `.def-retake` follow in the same pass.

**Decision needed:** Should `.lang-sheet-cancel` become the same component
or stay custom? Currently it uses a different shape (rect vs pill) and no
hover fill. Flagging, not deciding.

**Effort:** Low. The four identical classes are a pure copy-paste cleanup;
no visual change to users. The Definition variant needs a 1-pixel height
adjustment. Regression risk: minimal — these are only "Retake" buttons.

---

## Pattern 3 — Text inputs

**5 separate input classes; 4 different border-radii.**

### Inventory

| Class                 | File : line                 | Border-radius | font-size | Height    | Background          |
|-----------------------|-----------------------------|---------------|-----------|-----------|---------------------|
| `.def-input`          | widgets/Definition.tsx:63   | 0.5rem (8px)  | 16px      | flex      | var(--bg)           |
| `.fb-input`           | widgets/FillBlank.tsx:147   | 0.5rem (8px)  | 16px      | flex      | var(--bg)           |
| `.fcf-input`          | widgets/FlashcardFreeform.tsx:108 | 0.625rem (10px) | 1.0625rem | 48px explicit | var(--bg)  |
| `.quiz-input`         | widgets/GeneratedQuiz.tsx:894, 971 | 10px   | 16px      | min-height 48px | var(--assistant-bg) |
| `.authpage-input`     | SignInPage.tsx, SignUpPage.tsx | 10px        | 17px      | 50px explicit | var(--assistant-bg) |
| `.tr-area` (textarea) | GeneratedQuiz.tsx (translate) | (inherits) | 16px      | max-height 40vh | var(--quiz-input) |
| `.letters-reply-textarea` | LettersPage.tsx:189    | 0.5rem        | 17px      | min-height 100px | var(--user-bg)    |

### How copies differ

`.def-input` and `.fb-input` are identical (border-radius 0.5rem, 16px,
var(--bg), border var(--border), flex 1). Two files, same CSS.

`.quiz-input` uses `var(--assistant-bg)` (the dark surface) instead of
`var(--bg)` — intentional because quiz inputs sit inside an exercise bubble
with assistant-bg background. The others use `var(--bg)`.

`.authpage-input` uses a different bg (`var(--assistant-bg)`), fixed height
(50px vs flex), and slightly larger font (17px vs 16px). Auth pages may
intentionally be styled differently from in-chat widgets.

`.fcf-input` has a slightly different border-radius (0.625rem vs 0.5rem) and
explicit height with `padding: 0 0.75rem` instead of `0.75rem 1rem`.

**Decision needed:** Should widget inputs share one component, or should
in-exercise inputs (`.def-input`, `.fb-input`, `.quiz-input`) unify while
`.authpage-input` and textarea variants stay separate?

### Proposed component

```tsx
<IrisInput
  size="md"           // md = 48px height, lg = 50px
  context="chat"      // "chat" (var(--bg)) | "exercise" (var(--assistant-bg))
  ...nativeInputProps
/>
```

**Effort:** Medium. 5 classes, 7+ call sites. Each widget must be tested
for height regression; iOS 16px requirement verified per input. Regression
risk: moderate — exercises are interactive and visually sensitive.

---

## Pattern 4 — Pills and chips (small label elements)

**6 separate systems; at least 2 serve overlapping purposes.**

### Inventory

| System                 | Classes                    | File                | Function                                     |
|------------------------|----------------------------|---------------------|----------------------------------------------|
| Navigation pill        | `.lang-pill`               | IrisAppShell.tsx    | Shows current language in header             |
| Progress pill          | `.progress-lang-pill`      | ProgressPage.tsx    | Shows language in progress header            |
| Skill badge            | `.progress-badge`          | ProgressPage.tsx    | Grammar skill badges (Adjectives, etc.)      |
| XP badge               | `.quiz-xp-badge`           | XpBlock.tsx         | "+3 XP" labels after quiz                    |
| Auth lang chip         | `.authpage-lang-chip`      | SignUpPage.tsx       | Language-selector radio button chips         |
| Feature badge          | `.homepage-feature-badge`  | HomePage.tsx        | "German only" notice badge                   |
| Quest chips (decorative) | `.homepage-quest-chip`  | HomePage.tsx        | Region chips in hero section (aria-hidden)   |
| Billing filter chip    | `.billing-filter-chip`     | BillingPage.tsx     | Activity filter tabs (interactive)           |
| Billing tag            | `.billing-topup-tag`       | BillingPage.tsx     | "Top-up" label on billing rows               |
| Notification badge     | `.more-menu-badge`         | IrisAppShell.tsx    | Unread count badge on Letters menu item      |
| Grammar tag            | `.word-study-tag`          | WordStudyView.tsx   | Grammar category tags on word detail         |

### How copies differ

`.lang-pill` and `.progress-lang-pill` both display the current language
name as a small rounded label. They render in different contexts but are
functionally the same component.

`.authpage-lang-chip` acts as a styled radio — interactive with
active/inactive states. It is not a display badge.

`.billing-filter-chip` is also an interactive tab chip (on/off state). The
`-active` variant changes the fill. Same interactive pattern as
`.authpage-lang-chip` but styled differently.

The notification badge (`.more-menu-badge`), XP badge, and billing tag are
numeric/text count labels — different from the language and filter chips.

**Decision needed:** Merge `.lang-pill` and `.progress-lang-pill`? Unify the
interactive chip (`.authpage-lang-chip` and `.billing-filter-chip`)? These
are low-risk extractions but require a visual decision on canonical style.

**Effort:** Low-medium per merge. The two-pill merge is a pure cleanup.
Interactive chip unification is medium because it touches auth and billing.

---

## Pattern 5 — Section headers and count labels

**`.progress-section-label` repeated across 6+ ProgressPage sections.
Billing uses a parallel pattern separately.**

### Inventory

| Class                     | File               | Usage                                      |
|---------------------------|--------------------|--------------------------------------------|
| `.progress-section-label` | ProgressPage.tsx × 6 | BADGES / QUIZZES / COLLECTION headers    |
| `.progress-stat-label`    | ProgressPage.tsx × 3 | WORDS DUE / CURRENT LESSON stat labels   |
| `.progress-title`         | ProgressPage.tsx   | "Progress" page title                      |
| `.billing-day-title`      | BillingPage.tsx    | Date group headers in billing list         |
| `.billing-sub-label`      | BillingPage.tsx    | Sub-entry label                            |

`.progress-section-label` is already reused six times within one file —
but it is a local class rather than a component. Billing's `.billing-day-title`
renders a similar uppercase small-caps section heading independently.

**Effort:** Low. These are style-only; extracting a `<SectionLabel>` or
CSS-class alias would be one-line changes at each call site.

---

## Pattern 6 — Loading states

**InlineSpinner is shared and correct. Text-fallback loading states
are inconsistent.**

### Inventory

| Pattern                | File                                   | Usage                                |
|------------------------|----------------------------------------|--------------------------------------|
| `<InlineSpinner size=…>` | TranslateSwap, WordHoverText, GeneratedQuiz (×3) | Inline loading indicator |
| `.progress-loading` div | ProgressPage.tsx, LettersPage.tsx     | Full-section "Loading…" text div     |
| `.word-study-forms-loading` | WordStudyView.tsx                 | Inflection table loading state       |
| `.auth-loading`        | AuthGate.tsx                           | Full-page centered spinner/loading   |

`.progress-loading` is used identically in ProgressPage (line 177) and
LettersPage (line 155, 231) — same text "Loading…" in a styled div. These
could share a `<LoadingRow>` component.

`.word-study-forms-loading` is similar but in a different visual context.
`.auth-loading` is a full-page centered state; not the same pattern.

**Effort:** Low. Text-loading rows are trivial; no visual decision needed.

---

## Ranked candidates

Ranking: `(copies × drift) × user-facing visibility`.

| Rank | Pattern                      | Copies | Key drift                             | Effort | Risk   |
|------|------------------------------|--------|---------------------------------------|--------|--------|
| 1    | Primary buttons              | 12     | 5 border-radii, italic rule unwritten | Medium | Low    |
| 2    | Secondary/ghost retake btns  | 6+     | 4 are byte-identical                  | Low    | Low    |
| 3    | Text inputs (widget subset)  | 5      | 4 border-radii, 2 background tokens   | Medium | Medium |
| 4    | Pills / chips                | 11     | 2 nav-pill duplicates; 2 interactive chips | Low-Med | Low |
| 5    | Text-loading rows            | 3      | "Loading…" text repeated              | Low    | Low    |

---

## Visual decisions needed before extracting

Before the primary-button component is built, the originator should pick:

**D1 — Canonical pill-button style.** `bs-btn-primary` (height 48px, font
16px, no border-width/color explicit beyond 1px accent, sans font),
`quiz-action-primary` (min-height 46px, inline-flex, font 1rem, border
1px accent), and `authpage-submit` (height 56px, font 20px, italic, no
border) are three different pill buttons. Which is canonical?

**D2 — Canonical rect-button style.** `.def-submit`/`.fb-submit`/`.gq-submit`
(border-radius 0.5rem, border 1px var(--border)) vs `.quiz-submit`/`.quiz-weiter`
(border-radius 10px, no border) vs `.fcf-go` (border-radius 0.625rem). One
canonical set of values needed.

**D3 — `.lang-sheet-cancel` / `.bs-btn-secondary` unification.** Both are
ghost buttons. `lang-sheet-cancel` uses rect (0.4rem) with no hover fill.
`bs-btn-secondary` uses pill (999px) with a hairline-bg hover fill. Same
component or not?

**D4 — `.def-retake` height alignment.** It renders slightly smaller than
the other retake buttons (no explicit height). OK to match the 44px height
of the other four?
