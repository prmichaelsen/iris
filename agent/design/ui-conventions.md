<!-- @scry.entry
id: design.iris-ui-conventions~4ddb6224
kind: design
status: active
weight: 0.9
tags:
  - "topic:ui-conventions"
  - "ui-conventions"
  - "scope:iris"
  - "iris"
  - "topic:buttons"
  - "buttons"
  - "topic:labels"
  - "labels"
summary: >
  Iris T1 UI conventions: button capitalization rule, button language rule,
  tap-target minimum. Button labels are sentence-case (capital first letter),
  English always, 44px minimum tap target. Exceptions documented. Also:
  iris button rules, button capitalization, english labels, weiter fertig
  english, hold to talk exception, 44px tap target, no emoji icons.
rationale: >
  New buttons written without this reference defaulted to lowercase or German,
  causing inconsistency across the quiz, exercise widgets, settings, and
  billing surfaces. This doc is the single-source rule.
applies: >
  adding a button, label, or control to any T1 iris screen, reviewing button
  copy, checking label case, writing quiz or exercise UI copy
seeded_questions:
  - "Should iris button labels be uppercase or lowercase?"
  - "Should weiter and fertig be English or German?"
  - "What is the iris button capitalization rule?"
  - "iris button english capitalization rule"
  - "hold to talk exception button"
  - "44px tap target iris"
@scry.entry.end -->

# Iris T1 UI Conventions

Conventions for the T1 (iris-architecture-v2) client. C (v1) code paths are
unchanged by these rules.

---

## Button labels

### Case: sentence-case

Every button label starts with a capital letter. Use sentence case (first
word capitalized; rest lowercase unless a proper noun).

| Wrong      | Right        |
|------------|--------------|
| `check`    | `Check`      |
| `review`   | `Review`     |
| `continue` | `Continue`   |
| `retake`   | `Retake`     |
| `weiter`   | `Next`       |
| `fertig`   | `Done`       |

**Exception:** the bottom hold-to-talk / go-live control row is exempt.
Every state label inside those two buttons stays lowercase as designed:
"hold to talk", "release to send", "end call", "live", "starting…".

Do NOT use CSS `text-transform` to enforce case. Screen readers and tests
read the source text, so capitalize in the source.

### Language: English

All buttons, control labels, placeholders, tab names, and menu items in
the T1 app UI are in English.

**Exception:** what Iris says. Iris's own chat lines, spoken feedback, and
grading feedback (e.g. "Richtig!", "Fast! Alles andere stimmt.") stay in
the target language. Content the learner is studying (sentences, words,
quiz titles drawn from chapter names) also stays in the target language.

### Tap targets

Every interactive element has a minimum 44 × 44 px tap area.

---

## Icons

Icons are Lucide SVG or hand-rolled SVG. Never use emoji or Unicode symbols
as icons.

---

## Forms

Font size on form inputs is 16px minimum to prevent iOS Safari autozoom.
