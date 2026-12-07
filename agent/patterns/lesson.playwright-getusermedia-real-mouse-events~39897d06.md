<!-- @scry.entry
id: lesson.playwright-getusermedia-real-mouse-events~39897d06
kind: pattern
status: active
weight: 0.9
tags:
  - "topic:playwright"
  - "playwright"
  - "topic:testing"
  - "testing"
  - "topic:voice"
  - "voice"
  - "topic:getUserMedia"
  - "getUserMedia"
  - "user-activation"
  - "isTrusted"
summary: >
  In Playwright, calling dispatchEvent('mousedown') or
  locator.dispatchEvent('mousedown') on a button creates a synthetic event
  with isTrusted=false. Chrome's user activation model requires real user
  gestures (isTrusted=true) for getUserMedia, even when
  --use-fake-ui-for-media-stream is set. The flag suppresses the permission
  DIALOG but does NOT bypass the user activation requirement. Fix: use
  page.mouse.move(cx, cy) + page.mouse.down() + page.mouse.up() to inject
  real input events that satisfy user activation. Also: getUserMedia user
  activation, isTrusted false getUserMedia fails, dispatchEvent mousedown
  mic not working, Playwright fake mic, page.mouse.down user gesture,
  startTalk fails silently, Recorder.start getUserMedia denied,
  use-fake-ui-for-media-stream user activation still required.
rationale: >
  Prevents re-discovering why voice turns produce empty audio blobs in
  E2E tests despite correct fake-mic Chromium flags. The real failure is
  silent: getUserMedia throws, startTalk catches and calls setError, status
  stays idle, stopTalk returns early, no blob is sent, Worker never sends
  done. The only symptom is a timeout waiting for done.
applies: >
  writing Playwright voice tests that press a PTT mic button,
  calling getUserMedia in E2E tests, using --use-fake-ui-for-media-stream,
  debugging empty audio blobs in voice harness, debugging PTT button that
  seems to press but no audio is captured
seeded_questions:
  - "Why does getUserMedia fail in Playwright even with fake mic flags?"
  - "dispatchEvent mousedown getUserMedia not working"
  - "how to trigger getUserMedia in Playwright without user gesture error"
  - "page.mouse.down vs dispatchEvent for user activation"
  - "use-fake-ui-for-media-stream still requires user gesture"
  - "isTrusted false getUserMedia denied Playwright"
  - "voice turn produces empty blob Playwright"
@scry.entry.end -->

# Lesson: Playwright getUserMedia requires real mouse events, not dispatchEvent

## Problem

Calling `locator.dispatchEvent('mousedown')` in a Playwright test creates
a synthetic event with `isTrusted = false`. Chrome requires real user
activation (a real input event with `isTrusted = true`) to allow
`getUserMedia` calls — including when `--use-fake-ui-for-media-stream`
is set. That flag suppresses the browser's permission prompt dialog, but
it does **not** bypass the user activation requirement.

The failure is silent:

1. `startTalk()` calls `getUserMedia({audio: true})`.
2. Chrome rejects it (no user activation).
3. `startTalk` catches the error and calls `setError('Mic access denied')`.
4. Status stays `'idle'`.
5. `stopTalk()` checks `if (status !== 'listening') return` — returns early.
6. No audio blob is sent to the Worker.
7. Worker never sends `done`.
8. Test times out waiting for `done`.

## Fix

Use `page.mouse.move(cx, cy)` + `page.mouse.down()` + `page.mouse.up()`
instead of `locator.dispatchEvent('mousedown')`. These go through the
browser's real input pipeline and produce events with `isTrusted = true`.

```ts
// Get the button's center coordinates
const box = await micBtn.boundingBox()
if (!box) throw new Error('mic button has no bounding box')
const cx = box.x + box.width / 2
const cy = box.y + box.height / 2

// Real user activation — isTrusted=true, satisfies getUserMedia
await page.mouse.move(cx, cy)
await page.mouse.down()
await page.waitForTimeout(holdMs)  // hold for the recording duration
await page.mouse.up()
```

## Diagnostic check after fix

After `mouseup`, the status in the React app should be `'thinking'` (not
`'idle'`), confirming that `startTalk` succeeded and the PTT flow ran:

```ts
const diagInfo = await page.evaluate(() => {
  const btn = document.querySelector('button.mic')
  const cls = btn?.className ?? ''
  const statusMatch = cls.match(/mic-(\w+)/)
  return { status: statusMatch?.[1] ?? 'unknown' }
})
// expect status === 'thinking' (or 'preparing' / 'speaking')
// 'idle' after mouseup means getUserMedia failed
```
