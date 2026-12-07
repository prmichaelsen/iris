<!-- @scry.entry
id: lesson.cloudflare-worker-async-after-catch-block~a63573ef
kind: pattern
status: active
weight: 0.9
tags:
  - "topic:cloudflare-workers"
  - "cloudflare-workers"
  - "topic:d1"
  - "d1"
  - "topic:async"
  - "async"
  - "catch-block"
  - "silent-error"
  - "reset-ack"
summary: >
  In a Cloudflare Worker message handler, an empty catch block (`catch {}`)
  silently swallows ALL errors from the entire try body, including async D1
  operations. If a D1 `await` throws and the response-send call comes after
  it, the ack is never sent. The pattern to fix this: perform in-memory
  state changes first (they cannot throw), then fire-and-forget async I/O
  with `.catch(err => console.error(...))`, then send the ack. The ack
  becomes unconditional once it no longer depends on the I/O succeeding.
  Also: reset_ack not received, D1 DELETE blocking ack, Worker catch {}
  swallows error, fire-and-forget D1, in-memory reset before ack,
  WebSocket reset handler silent failure, send reset_ack never arrives,
  async op blocks acknowledgement.
rationale: >
  Prevents re-introducing the reset handler deadlock: D1 DELETE silently
  throws inside catch {}, the code after it (including send reset_ack)
  never runs, and the client waits forever. The fix is structural:
  decouple DB cleanup from the ack so the ack is unconditional.
applies: >
  writing Cloudflare Worker WebSocket message handlers,
  handling reset or ack messages where DB cleanup is involved,
  debugging messages that clients send but never receive an ack for,
  auditing catch blocks in Worker message handlers
seeded_questions:
  - "Why is reset_ack never sent from the Cloudflare Worker?"
  - "D1 await throws inside catch block Worker"
  - "Cloudflare Worker message handler silent failure"
  - "how to make Worker ack unconditional despite D1 cleanup"
  - "fire and forget D1 cleanup pattern Worker"
  - "empty catch swallows Worker errors"
  - "WebSocket reset message no ack received"
@scry.entry.end -->

# Lesson: Cloudflare Worker empty catch swallows D1 errors, blocks acks

## Problem

A WebSocket message handler in a Cloudflare Worker had this structure:

```ts
try {
  const msg = JSON.parse(data)
  if (msg.type === 'reset') {
    history.length = 0
    await env.DB.prepare('DELETE FROM messages WHERE conversation_id = ?')
      .bind(conversationId)
      .run()   // ← This can throw
    send({ type: 'reset_ack' })   // ← Never reached if above throws
  }
} catch {}   // ← Silently swallows everything
```

The D1 DELETE occasionally threw (e.g., transient D1 error, constraint
failure). The `catch {}` swallowed it. `send({type:'reset_ack'})` was
never called. The client waited up to 10s for `reset_ack`, timed out,
and fell back to a blind 2s delay — causing tests (and real usage) to
run on stale conversation state.

The outer `catch {}` was the compounding factor: without error logging,
this failure was invisible in production logs.

## Fix: in-memory first, fire-and-forget I/O, unconditional ack

```ts
if (msg.type === 'reset') {
  // 1. Reset in-memory state — this never throws.
  history.length = 0
  activeCharacterId = 'iris'
  activeCharacter = getCharacter('iris')!
  activeQuest = null
  activeVoiceId = DEFAULT_VOICE_ID
  clearConversationState(conversationId)

  // 2. Fire-and-forget DB cleanup — log errors, never throw.
  env.DB
    .prepare('DELETE FROM messages WHERE conversation_id = ?')
    .bind(conversationId)
    .run()
    .catch((err: unknown) =>
      console.error('[iris] reset: DB delete failed:', err)
    )

  // 3. Send ack unconditionally — does not depend on DB success.
  send({ type: 'reset_ack', active_character: activeCharacterId })
}
```

## Also: add error logging to outer catch

Change `catch {}` to `catch (err) { console.error('[handler]', err) }`.
An empty catch that swallows all errors is a production diagnostic black
hole. At minimum, log the error. This is how the D1 failure would have
been caught on the first occurrence.
