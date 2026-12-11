<!-- @scry.entry
id: lesson.iris-deploy-unquoted-define~dd4fde0b
kind: pattern
status: active
weight: 0.95
tags:
  - "topic:deploy"
  - "deploy"
  - "topic:iris"
  - "iris"
  - "scope:ops"
  - "ops"
summary: >
  Wrangler --define requires the value to be a quoted JSON string literal.
  Running `wrangler deploy --define "IRIS_BUILD_ID:${BUILD_ID}"` (without
  inner quotes) leaves the bare hash as a JS identifier in the bundle,
  causing ReferenceError on every request to that Worker. The outage
  happened 2026-12-11T21:29Z (commit be27b54, version dcf47550): every
  GET /api/voice-v2 failed with "be27b54 is not defined"; production was
  stuck on "Connecting..." until control rolled back manually to a04dbcc8.
  The correct form is `--define "IRIS_BUILD_ID:\"${BUILD_ID}\""`.
  scripts/deploy.sh has always used the correct form; the outage happened
  because someone ran wrangler by hand, bypassing the script.
  Guard added 2026-12-11 (commit d5152bb): deploy.sh now runs a dry-run
  bundle check and fails before deploy if IRIS_BUILD_ID is still present
  as an identifier in the bundle JS. Auto-rollback also added for failed
  smoke checks. Also: wrangler define unquoted, bare identifier
  ReferenceError, IRIS_BUILD_ID not defined, deploy.sh guard, bundle guard,
  --dry-run outdir, unquoted --define, manual wrangler deploy risk,
  deploy outage, iris prod outage 2026-12-11.
rationale: >
  Prevents re-introduction of the unquoted-define deploy pattern that
  caused the 2026-12-11T21:29Z prod outage. Any future deploy that
  accidentally runs wrangler manually without the string-literal quoting
  will produce the same ReferenceError. The bundle guard in deploy.sh
  catches this before it hits production.
applies: >
  deploying iris Worker, adding new wrangler --define values, debugging
  ReferenceError in Cloudflare Worker, investigating iris prod outages,
  reviewing scripts/deploy.sh, running wrangler manually
seeded_questions:
  - "Why does iris fail with 'is not defined' on every request?"
  - "IRIS_BUILD_ID is not defined error Cloudflare Worker"
  - "wrangler define value must be quoted string literal"
  - "unquoted --define wrangler identifier ReferenceError"
  - "how to guard against bad wrangler --define in deploy script"
  - "iris deploy outage 2026-12-11"
  - "deploy.sh bundle guard IRIS_BUILD_ID"
@scry.entry.end -->

# Lesson: wrangler `--define` requires a quoted string literal

## What happened

**2026-12-11T21:29Z** — iris prod outage, ~4 minutes (21:29–21:33Z).

Deploy of commit `be27b54` (version `dcf47550`, "past-quiz spacing") was
run with `IRIS_BUILD_ID` defined without inner quotes:

```sh
# WRONG — produces bare identifier in bundle
wrangler deploy --define "IRIS_BUILD_ID:${BUILD_ID}"
```

Wrangler's `--define` replaces the identifier textually in the bundle.
Without a string literal on the right-hand side, `be27b54` appears as a
bare JS identifier (not a string). Every code path that reads
`IRIS_BUILD_ID` triggers `ReferenceError: be27b54 is not defined`.
Every GET `/api/voice-v2` failed. All users were stuck on "Connecting…".

Control rolled back manually to version `a04dbcc8` (the 21:27 deploy).
`be27b54`'s spacing change is not live as a result.

## The correct form

```sh
# CORRECT — produces the string literal "be27b54" in the bundle
wrangler deploy --define "IRIS_BUILD_ID:\"${BUILD_ID}\""
```

`scripts/deploy.sh` has used this form since it was written. The outage
happened because someone ran `wrangler deploy` manually, bypassing the
script entirely.

## Guard added (commit d5152bb, 2026-12-11)

`scripts/deploy.sh` now has two additional safeguards:

1. **Bundle guard (step 2.5):** runs `wrangler deploy --dry-run --outdir`
   to produce the Worker bundle, then greps `*.js` files (excluding
   `*.map` — source maps always contain raw sourcesContent) for the word
   `IRIS_BUILD_ID`. If present, it means the define did not substitute,
   and the deploy aborts before anything touches production.

2. **Auto-rollback (step 4):** if `check-deploy.mjs` smoke check fails
   after a deploy, `wrangler rollback` is called automatically to restore
   the previous version.

Note on the `*.map` false positive: source maps embed
`sourcesContent` with the original TypeScript, which naturally contains
`declare const IRIS_BUILD_ID: string`. The grep must exclude `.map` files
or it fires every time. The `index.js` bundle itself has zero matches
when `--define` works correctly.

## Rule

**Never run `wrangler deploy` by hand on the iris Worker.** Use
`bash scripts/deploy.sh` only. The script enforces correct quoting,
runs the bundle guard, and auto-rolls back on smoke failure.
