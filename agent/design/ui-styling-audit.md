<!-- @scry.entry
id: audit.iris-t1-styling~8d93fed9
kind: audit
status: active
weight: 0.8
tags:
  - "topic:iris-styling"
  - "iris-styling"
  - "topic:design-tokens"
  - "design-tokens"
  - "scope:iris"
  - "iris"
  - "topic:buttons"
  - "buttons"
  - "topic:typography"
  - "typography"
summary: >
  T1 styling consistency audit (2026-12-10). Three main findings: (1) color
  literals scattered across CSS — 12 hard-coded #b94a3a instead of
  var(--accent-alt), 7 #d07a55 with no token; (2) primary buttons split
  into italic (hero/page-level) and upright (in-exercise) with no written
  rule; (3) --dim/--soft/--surface used in T1 CSS but never defined in
  :root (fall back only). Five proposed decisions for originator approval.
  Also: ui audit, color tokens, button variants, font-serif font-sans,
  italic buttons, destructive color, accent-alt, --dim --soft --surface,
  IrisMyMemories, BottomSheet, styles.css.
rationale: >
  Originator requested this audit after noticing orange inconsistency and
  italic/upright split in the bottom-sheet mock. No CSS changes — findings
  only. Decisions follow as separate directives.
applies: >
  fixing color inconsistencies in iris T1, adding new color tokens,
  deciding button italic rule, designing new UI components for iris
seeded_questions:
  - "What colors are hard-coded instead of using tokens in iris T1?"
  - "Which iris T1 buttons are italic and which are upright?"
  - "Is --dim defined as a CSS token?"
  - "What is the iris T1 button style inventory?"
  - "iris T1 styling audit"
  - "iris T1 color tokens"
  - "iris button variants audit"
@scry.entry.end -->

# Iris T1 Styling Audit

**Date:** 2026-12-10  
**Scope:** T1 (iris-architecture-v2) only — `IrisAppV2.tsx`, `IrisAppShell.tsx`,
`IrisMyMemories.tsx`, `BottomSheet.tsx`, `client/styles.css`,
`client/IrisMyMemories.css`, `client/theme-tokens.ts`.  
Excludes: `IrisAppV1.tsx`, flashcard/gender-pick components (C only).

---

## 1. Color Inventory

### Tokens defined in `:root`

| Token           | Value (dark)  | Value (light) | Defined role                                      |
|-----------------|---------------|---------------|---------------------------------------------------|
| `--accent`      | `#c75d3a`     | same          | Primary actions, selection, focus, progress       |
| `--accent-alt`  | `#b94a3a`     | same          | Errors, wrong answers, pressed mic, quest failed  |
| `--brand-mark`  | `#b8613f`     | same          | Logo / app icon ONLY; billing bar data color      |
| `--bg`          | `#1a1816`     | `#fafaf7`     | Page background                                   |
| `--fg`          | `#f0ebe1`     | `#1a1a1a`     | Primary foreground text                           |
| `--muted`       | `#999`        | `#666`        | Secondary / muted text                            |
| `--user-bg`     | `#2a2622`     | `#efebe3`     | User chat bubble background                       |
| `--assistant-bg`| `#221f1c`     | `#f7f3ea`     | Assistant chat bubble background                  |
| `--border`      | `#3a352f`     | `#e5e0d4`     | Borders and dividers                              |
| `--hairline`    | `rgba(240,235,225,0.14)` | `rgba(0,0,0,0.10)` | Hair-thin dividers          |
| `--col-max`     | `720px`       | same          | Content column max-width (layout)                 |
| `--header-h`    | `56px`        | same          | App header height (layout)                        |
| `--font-serif`  | Georgia stack | same          | Iris voice, German text, headings, primary btns   |
| `--font-sans`   | system-ui stack| same         | Interface chrome: labels, counts, tabs, badges    |

**T1 dark-mode components (`IrisMyMemories.css`, `BottomSheet` CSS) also
reference `--dim`, `--soft`, and `--surface` — but these are NOT defined in
`:root`.** They work only via inline fallbacks (`var(--dim, #a39b8e)`). If the
fallbacks are removed, the values disappear silently.

### Hard-coded color literals (T1 scope)

| Literal    | Count | Current role(s)                                          | Should be                                |
|------------|-------|----------------------------------------------------------|------------------------------------------|
| `#b94a3a`  | 12    | Error borders, mic-pressed ring, wrong-answer bar, quest notice, `--accent-alt` hardcode | `var(--accent-alt)` |
| `#d07a55`  | 7     | "Almost" / near-correct answer highlight (orange, lighter than accent) | New token `--almost` |
| `#f0ebe1`  | 8     | Foreground text (dark mode specific)                     | `var(--fg)`          |
| `#a39b8e`  | 9     | Muted / dim text (dark mode specific)                    | New token `--dim`    |
| `#d7d0c5`  | 3     | Light muted text (dark mode specific)                    | New token `--soft`   |
| `#211f1c`  | 1     | Dark surface / card background (dark mode specific)      | New token `--surface`|
| `#1b1a18`  | 1     | Memories overlay background (slightly darker than --bg)  | `var(--bg)`          |
| `#fbf6ee`  | 4     | Light button text color (light mode specific, ~var(--fg))| `var(--fg)` or new token |
| `#b8432f`  | 2     | Destructive button fill (memories delete-all, dead code) | `var(--accent-alt)` or new `--destructive` |
| `#e08a72`  | 1     | Delete-all text link color (IrisMyMemories)              | New token `--destructive-muted`          |
| `#c75d3a`  | 4     | Accent (hard-coded instead of token)                     | `var(--accent)`      |
| `#b8613f`  | 2     | Brand-mark (hard-coded instead of token)                 | `var(--brand-mark)`  |
| `#7d766b`  | 1     | Placeholder text color (memories search)                 | Needs token          |
| `#4a453e`  | 3     | Surface border color (dark mode)                         | Needs token          |
| `#3a3631`  | 3     | Deeper border / divider (dark mode)                      | `var(--border)`      |

**Key issue:** `--accent` (#c75d3a) and `--accent-alt` (#b94a3a) differ by only
~12% lightness. In dark mode on a warm background, they look nearly identical.
The `.memories-btn-danger` / BottomSheet danger variant used `#b8432f` (also
very close). None of these read clearly as "destructive" vs "primary".

---

## 2. Button Style Inventory

### De-facto variants

**Variant A — Primary hero (italic)**  
Italic, accent fill, 2px accent border, 999px or 0.4rem radius, `font-family: inherit`.

| Class                   | Height    | Radius   | Italic | Notes                                 |
|-------------------------|-----------|----------|--------|---------------------------------------|
| `.mic`                  | ~56px     | 999px    | YES    | Hold-to-talk; 2px border; fill accent |
| `.lang-sheet-confirm`   | ~48px     | 0.4rem   | YES    | 2px border                            |
| `.auth-submit`          | ~48px     | 0.4rem   | YES    | 2px border; full-width                |
| `.quiz-action-primary`  | 46px min  | 999px    | YES    | 1px border; used in quiz card CTA     |
| `.homepage-cta`         | 58px      | 999px    | YES    |                                       |

**Variant B — Primary in-exercise (upright)**  
No italic, accent fill, no border or 1px border, 10px or 0.5rem radius, 48px.

| Class           | Height | Radius   | Italic | Notes                                     |
|-----------------|--------|----------|--------|-------------------------------------------|
| `.quiz-submit`  | 48px   | 10px     | NO     | Multi-choice submit                        |
| `.quiz-weiter`  | 48px   | 10px     | NO     | Next/Done in quiz                          |
| `.def-submit`   | ~48px  | 0.5rem   | NO     | Definition submit                          |
| `.fb-submit`    | ~48px  | 0.5rem   | NO     | Fill-blank submit                          |
| `.gq-submit`    | ~48px  | 0.5rem   | NO     | GenderPick submit (C)                      |
| `.fcf-go`       | 48px   | 0.625rem | NO     |                                            |

**Variant C — Sans-font primary (upright, sans)**  
`font-family: var(--font-sans)`, accent fill, no italic.

| Class                  | Height | Radius   | Italic | Notes                             |
|------------------------|--------|----------|--------|-----------------------------------|
| `.letters-send-btn`    | ~44px  | 0.4rem   | NO     | font-weight: 600                  |
| `.quiz-entry-start-btn`| 44px   | 8px      | NO     | font-weight: 600                  |
| `.bs-btn-primary`      | 48px   | 999px    | NO     | BottomSheet primary; var(--font-sans) |

**Variant D — Secondary / outline**  
Transparent fill, 1px border (`var(--border)` or accent), 999px radius.

| Class              | Height | Italic | Notes                              |
|--------------------|--------|--------|------------------------------------|
| `.def-retake`      | ~40px  | YES    | Italic; outline with accent hover  |
| `.fc-btn-retake`   | 44px   | YES    | Outline; no fill                   |
| `.gp-btn-retake`   | 44px   | YES    | Outline                            |
| `.bs-btn-secondary`| 48px   | NO     | BottomSheet secondary; var(--font-sans) |

**Variant E — Text link / plain**  
No fill, no border, underline. T1 only: `.memories-link` (sans, 16px, underline).

### Summary of inconsistencies

1. **Italic rule:** unwritten. Rough pattern: hero / page-level = italic; in-exercise
   = upright. Never documented. Some edge cases violate it (`.quiz-action-primary`
   is a card CTA but uses italic; `.quiz-entry-start-btn` is page-level but upright).

2. **Corner radius:** no standard. 999px (pill), 10px, 8px, 0.625rem, 0.5rem, 0.4rem,
   0.4rem — six different values, often picking whichever felt right at build time.

3. **Border width:** 2px on hero (Variant A), 1px on exercise (Variants B, C, D).
   Not the same button, but no token makes this explicit.

4. **Height:** 44px, 46px, 48px, 54px, 58px — five values across primary buttons.

5. **Font family:** Most buttons use `inherit` (which resolves to `--font-serif`
   since `:root { font-family: var(--font-serif) }`). `letters-send-btn`,
   `quiz-entry-start-btn`, `bs-btn-*` explicitly use `var(--font-sans)`. No rule
   governs which one to use.

---

## 3. Typography Token Usage

### Token usage

| Token / Stack             | Used via token          | Hard-coded             |
|---------------------------|-------------------------|------------------------|
| `--font-serif` (Georgia…) | 10+ uses via `var()`   | `bs-title` (1), `IrisMyMemories.css` (4) |
| `--font-sans` (system-ui…)| 20+ uses via `var()`   | 0 hard-coded           |
| `inherit` (resolves to serif) | ~30 `font-family: inherit` | — |

**IrisMyMemories.css violation:** `.memories-title`, `.memories-sub`,
`.memories-row-text strong`, `.memories-row-text span(?)` use
`Georgia, 'Iowan Old Style', Palatino, serif` literally instead of
`var(--font-serif)`. Should be `var(--font-serif)`.

**BottomSheet violation:** `.bs-title` uses `Georgia, 'Iowan Old Style', Palatino,
serif` literally (I authored this one this wake). Should be `var(--font-serif)`.

### Typography rule (from theme-tokens.ts)

| Token         | Use for                                                               |
|---------------|-----------------------------------------------------------------------|
| `--font-serif`| Iris voice, German words/sentences, headings, primary buttons, logo  |
| `--font-sans` | Interface chrome: labels, counts, tabs, badges, timestamps, form text |

Most buttons use `inherit` (→ serif). That aligns with the rule ("primary buttons"
= serif italic). The Variant C buttons using `var(--font-sans)` break this.
`.bs-btn-primary` and `.quiz-entry-start-btn` arguably are "primary actions" that
should be serif per the rule.

---

## 4. Token Inventory

### Defined but potentially underused

| Token         | Defined | Used via token | Hard-coded fallback |
|---------------|---------|----------------|---------------------|
| `--accent`    | YES     | Widely used    | 4× hard-coded       |
| `--accent-alt`| YES     | 3× via token   | 12× hard-coded      |
| `--brand-mark`| YES     | 1× via token   | 2× hard-coded       |
| `--muted`     | YES     | Widely used    | Rarely hard-coded   |
| `--border`    | YES     | Widely used    | Several rgba()      |
| `--hairline`  | YES     | 3× via token   | Rarely hard-coded   |

### Used but NOT defined (fall back only)

| Token     | Fallback value | Used in                                     |
|-----------|----------------|---------------------------------------------|
| `--dim`   | `#a39b8e`      | IrisMyMemories.css, BottomSheet CSS (bs-body)|
| `--soft`  | `#d7d0c5`      | IrisMyMemories.css                           |
| `--surface`| `#211f1c`     | IrisMyMemories.css                           |

These are T1 dark-mode specific values. Without a `:root` definition, they only
work because the fallback is baked in. If a component omits the fallback, the
value disappears with no warning.

### Missing tokens (no token exists, only literals)

| Role                 | Literal(s)       | Proposed name      |
|----------------------|------------------|--------------------|
| "Almost" answer      | `#d07a55` (×7)   | `--almost`         |
| Destructive fill     | `#b8432f` (×2), `--accent-alt` (overloaded) | `--destructive` |
| Destructive muted    | `#e08a72` (×1)   | `--destructive-muted` |
| Button text (light)  | `#fbf6ee` (×4)   | `var(--fg)` or `--btn-fg` |
| Placeholder          | `#7d766b` (×1)   | `--placeholder`    |
| Dark surface border  | `#4a453e` (×3)   | needs token        |

---

## 5. Proposed Decisions

**D1 — Migrate `#b94a3a` occurrences to `var(--accent-alt)`.**  
12 hard-coded occurrences. No design change — just hygiene. Low risk.

Recommendation: **Yes, do it in a separate cleanup commit.**

---

**D2 — Add `--dim`, `--soft`, `--surface` to `:root`.**  
Currently used only via inline fallbacks. If any component is written without the
fallback, the token silently fails. Defining them in `:root` (dark mode only, since
these are dark-bg values) makes them first-class.

Proposed values (already the fallbacks):
```
--dim:     #a39b8e   /* T1: secondary text on dark bg */
--soft:    #d7d0c5   /* T1: lighter secondary text */
--surface: #211f1c   /* T1: dark card/surface bg */
```

Recommendation: **Add these to `:root > @media dark` block.**

---

**D3 — One primary-action orange.**  
Two tokens exist for orange:
- `--accent` (#c75d3a) — primary actions
- `--accent-alt` (#b94a3a) — errors/wrong answers

The destructive color (`#b8432f`) is a third near-orange not on any token.
All three are within ~15% lightness of each other — on a dark warm background, 
they can read as "three slightly different oranges" rather than three semantically
distinct states.

Options:

**a)** Keep current tokens as-is. Acceptable if the semantic separation (primary /
error / destructive) is considered more important than perceptual contrast.

**b)** Add a new `--destructive` token that is clearly redder than `--accent`:
something in the red range (`#c03030`). `--accent-alt` stays for wrong-answers
(close to orange is intentional there). `--destructive` takes the fill-color role
in delete/danger buttons.

Recommendation: **b)** Add `--destructive: #c03030` (or originator's preferred
red), distinct enough from `--accent` that "this deletes data" reads differently
from "this is the main action".

---

**D4 — Formalize the italic rule.**  
Current de-facto pattern:  
- **Italic:** hero CTAs, page-level sign-in, talk button, language change confirm.
- **Upright:** in-exercise submit buttons (quiz, fill-blank, definition).

Proposed rule:
> Primary buttons in conversational or hero contexts (talk, sign-in, language,
> quiz card entry CTA) = `font-style: italic`. Primary buttons inside an active
> exercise session (submitting answers, next/done) = `font-style: normal`.

This formalizes what already exists, except `.quiz-action-primary` (quiz card CTA
in the history list) which should be italic by this rule and already is.

Edge cases to decide:
- `.bs-btn-primary` (BottomSheet confirm) = currently upright, `var(--font-sans)`.
  Is it hero or in-exercise? "Close quiz?" and "Delete memories?" are meta-actions,
  not in-exercise.

**e)** BottomSheet primary = italic + serif  
**f)** BottomSheet primary = upright + sans (current, matches most confirm dialogs on mobile)

Recommendation: **f)** Keep BottomSheet as upright sans. It reads as a system
dialog action, not a voice/character action.

---

**D5 — Corner radius standard for primary buttons.**  
Current state: 999px (pill) for hero, 10px/8px/0.5rem for in-exercise. No token.

Options:  
**g)** Document the two-tier standard: hero buttons = `999px` pill; in-exercise
  submit = `10px`. No CSS token needed — just document the rule.  
**h)** Add `--radius-btn-pill: 999px` and `--radius-btn-action: 10px` tokens.

Recommendation: **g)** Document the rule first; tokenize if a design system
emerges later.

---

## Summary of open originator decisions

| ID | Question                                                       | Recommendation |
|----|----------------------------------------------------------------|----------------|
| D3 | Add `--destructive` token vs keep overloaded `--accent-alt`?  | b) add `--destructive: #c03030` |
| D4a| Confirm italic = hero / upright = in-exercise rule?            | Confirm          |
| D4b| BottomSheet primary: italic serif (e) or upright sans (f)?     | f) upright sans  |
| D5 | Corner radius: document rule (g) or add tokens (h)?            | g) document      |

D1, D2, and fixing Georgia hard-codes → `var(--font-serif)` are non-controversial
and can ship as cleanup without originator input.
