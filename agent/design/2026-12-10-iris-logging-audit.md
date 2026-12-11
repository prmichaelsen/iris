<!-- @scry.entry
id: audit.iris-logging-gaps~60bce633
kind: audit
status: active
weight: 0.9
tags:
  - "topic:logging"
  - "logging"
  - "topic:observability"
  - "observability"
  - "topic:debugging"
  - "debugging"
  - "scope:iris"
  - "iris"
  - "topic:turn-pipeline"
  - "turn-pipeline"
summary: >
  Iris logging gaps audit, 2026-12-10. Measured against the PTT/live outage
  at 00:15–00:20 UTC 2026-12-10 where captions appeared but no user message
  was committed and Iris never spoke. Inventories all log sources (D1
  client_logs, CF Observability, provider alerts), walks the 7-step turn
  pipeline, and ranks gaps. Top 5: no turn_id, PTT binary path is silent,
  live committed transcript path is silent, client_logs only covers 2
  accounts, no alert when turns stop completing. Proposes minimal event
  schema (turn_id, phase, build_id, user_id on every server log line).
  Also: iris logging, observability audit, turn pipeline, PTT debug,
  live mode debug, client_logs, IrisConversationDO, CF observability,
  turn_id missing, control session cannot query logs, 2026-12-10 outage.
rationale: >
  Originator asked 2026-12-10 whether the same-day PTT/live outage could
  have been debugged from logs alone. Answer is no. This audit documents why
  and what it would take to change that.
applies: >
  adding turn pipeline logging, debugging iris voice outages,
  designing iris observability improvements, reviewing what D1 client_logs
  covers, understanding CF Observability setup for iris
seeded_questions:
  - "Can we debug an iris voice outage from logs alone?"
  - "What logging gaps does iris have?"
  - "Does iris log turn_id or conversation_id?"
  - "What does client_logs cover?"
  - "Is there an alert when iris turns stop completing?"
  - "iris logging audit 2026-12-10"
  - "turn pipeline logging gaps"
  - "PTT debug logging"
@scry.entry.end -->

# Iris Logging Audit — 2026-12-10

**Question:** With only the logs we keep today, could someone who had
never seen the code reconstruct the 2026-12-10 PTT/live outage
(00:15–00:20 UTC) for one user, step by step?

**Short answer: No.** Steps 2–7 of the turn pipeline produce no
evidence in the logs for any user outside the two instrumented
accounts. Even for the instrumented accounts, only steps 1 and partial
step 3 (live mode only) are observable.

---

## 1. Source Inventory

| Source                | What is kept                    | Scope / sampling                     | Retention       | Queryable from control session? |
|-----------------------|---------------------------------|--------------------------------------|-----------------|---------------------------------|
| D1 `client_logs`      | Client-side events (see §2)     | 2 user IDs only (C + T1 test)        | No TTL; comment says "drop after fix" | Yes — D1 SELECT |
| CF Observability logs | All `console.*` from Worker + DO | 100% of worker invocations           | 7 days (CF default) | No — CF dashboard / `wrangler tail` only |
| D1 `messages` table   | Turn state (streaming/complete/abandoned) | All users | Indefinite | Yes — D1 SELECT |
| D1 `provider_alert_log` | Billing alert sends (ElevenLabs, Anthropic, Mandrill) | All users (triggered by error) | Indefinite | Yes — D1 SELECT |
| Reactive email alerts | Billing errors to ADMIN_ALERT_EMAIL | 1 per provider per hour | External (email) | Yes — email inbox |

No external APM, no distributed tracing, no Cloudflare Analytics Engine
write path, no R2 log export, no structured JSON logs.

---

## 2. Client Log Event Catalog (`client_logs` D1 table)

Armed only for two user IDs: `NSS9wakHfwMvHuFb` (C arm) and
`Ke7R-xQM84171fT0` (T1 arm). All other users receive a silent 200 OK
from `/api/client-log`. Events are batched every 400 ms and capped at
100 per request.

| Event                       | Source file        | Phase / meaning                            |
|-----------------------------|--------------------|---------------------------------------------|
| `page_load`                 | client-log.ts      | Page loaded; records href and arm           |
| `actx_created`              | audio.ts           | AudioContext created; state logged           |
| `actx_state`                | audio.ts           | AudioContext state polled (ongoing)          |
| `gum_request`               | audio.ts           | getUserMedia called                          |
| `gum_granted`               | audio.ts           | Mic permission granted                       |
| `gum_denied`                | audio.ts           | Mic permission denied; error logged          |
| `gum_track_ended`           | audio.ts           | MediaStreamTrack ended unexpectedly          |
| `ws_open`                   | useWebSocket.ts    | WebSocket connected                          |
| `ws_close`                  | useWebSocket.ts    | WebSocket closed; code/reason/wasClean       |
| `ws_reconnect_schedule`     | useWebSocket.ts    | Reconnect timer scheduled; delay_ms          |
| `ws_error`                  | useWebSocket.ts    | WebSocket error event                        |
| `server_version`            | useWebSocket.ts    | `server_connected` message received; build ID logged |
| `live_tap`                  | IrisAppV2.tsx      | User tapped the go-live button               |
| `live_starting_set`         | IrisAppV2.tsx      | liveStarting state set                       |
| `live_recorder_started`     | IrisAppV2.tsx      | MediaRecorder started for live mode          |
| `live_send_live_start`      | IrisAppV2.tsx      | `live_start` sent over WebSocket             |
| `live_start_pending_reconnect` | IrisAppV2.tsx   | Deferred live_start until reconnect          |
| `live_recorder_error`       | IrisAppV2.tsx      | MediaRecorder error; error name logged       |
| `live_exit_tap`             | IrisAppV2.tsx      | User tapped to exit live mode                |
| `live_active_set`           | IrisAppV2.tsx      | liveActive state set (live_started received) |
| `live_closed_server`        | IrisAppV2.tsx      | Server sent live_closed; reason/detail       |
| `store_status`              | IrisAppV2.tsx      | WebSocket status changed; value logged       |
| `live_cancel_on_reconnect`  | IrisAppV2.tsx      | Live mode cancelled due to reconnect         |
| `live_defer_start_on_reconnect` | IrisAppV2.tsx  | Live start deferred to after reconnect       |
| `live_start_on_reconnect`   | IrisAppV2.tsx      | Live start sent after reconnect              |
| `visibility_change`         | IrisAppV2.tsx      | Tab visibility changed; hidden logged        |

**Notable absences**: no `blob_sent`, no `transcript_received`, no
`audio_played`, no `turn_done`. The PTT blob submission path (`rec.stop()
→ blob.arrayBuffer() → ws.send(buf)`) generates zero client log events.

---

## 3. Server Log Catalog (CF Observability)

The `IrisConversationDO` and Worker emit `console.*` output. With
`[observability] enabled = true` in wrangler.toml, CF persists these.
Accessible via CF dashboard → Workers & Pages → iris worker → Logs, or
`wrangler tail` for real-time streaming.

### IrisConversationDO (T1 path)

| Log line pattern                                       | Trigger                               | Fields present                       |
|-------------------------------------------------------|---------------------------------------|--------------------------------------|
| `[iris DO] stale instance detected: stored=... incoming=...` | Build ID mismatch on connect  | Both build IDs                       |
| `[iris DO] loadHistoryForClient failed: ...`          | D1 error loading history              | Error message                        |
| `[iris DO] onConnect: widget resume check failed: ...` | D1 error on widget resume            | Error message                        |
| `[iris DO] reset complete: userId=...`                | Reset successful                      | userId                               |
| `[iris DO] reset: DB delete failed: ...`              | D1 error on reset                     | Error message                        |
| `[iris DO] realtime STT session ... started`          | ElevenLabs session_started event      | session_id                           |
| `[iris DO] realtime STT ...: ...`                     | ElevenLabs error event                | message_type, error                  |
| `[iris DO] realtime STT upstream closed: code=... reason=... lastError=...` | WS close | code, reason, lastError |
| `[iris DO] realtime STT socket error: ...`            | WS error event                        | event type                           |
| `[iris DO] openRealtimeSTT failed: ...`               | ElevenLabs WS failed to open         | Error message                        |
| `[iris DO] binary handler error: ...`                 | Uncaught error in PTT path            | Error message (no userId, no context)|
| `[iris DO] stream error: ...`                         | Anthropic stream error event          | Error message                        |
| `[iris DO] live onCommitted runTurn error: ...`       | Error in turn triggered by live mode  | Error message                        |
| `[iris DO] turn complete: text=...chars ttsStarted=...ms` | Turn completed normally          | Text length, TTS latency             |
| `[iris DO] streaming TTS unavailable: ...`            | Streaming TTS open failed; fell back  | Error message                        |
| `[iris DO] flushSTTS: ...`                            | Streaming TTS flush timeout/error     | Error message                        |
| `[iris DO] streaming TTS flush failed: ...`           | Post-turn TTS flush error             | Error message                        |
| `[iris DO] billing debit failed: ...`                 | Post-turn billing write failed        | Error message                        |
| `[iris DO] markVocabSeen failed: ...`                 | Post-turn vocab write failed          | Error message                        |
| `[iris DO] romanization sidecar failed: ...`          | Romanization Haiku call failed        | Error message                        |
| `[iris DO] work_on generation failed: ...`            | Quiz work-on Haiku call failed        | Error message                        |
| `[iris DO] widget_finish: XP award failed: ...`       | XP write failed                       | Error message                        |
| `[iris DO] widget_finish: storeQuizAttempt failed: ...` | Quiz persistence failed             | Error message                        |
| `[iris DO] widget_finish: failed to update message content_blocks: ...` | D1 error | Error message               |
| `[iris DO] welcome-credits retry failed: ...`         | Welcome credits grant failed          | Error message                        |

### Worker (index.ts, primarily C path)

The C-arm Worker path (not T1) has richer timing logs:
`[iris-timing] preflight`, `asst-insert`, `vocab`, `sysprompt`,
`first-token`. These run in the stateless Worker, not the DO.
The T1 path routes entirely through IrisConversationDO and does **not**
have these timing logs.

---

## 4. Dry-run Reconstruction: 2026-12-10 00:15–00:20 UTC

Attempting to walk one affected turn through the 7 steps:

| Step | Description                      | Evidence available                  | Status    |
|------|----------------------------------|-------------------------------------|-----------|
| 1    | Mic opens                        | `gum_granted` in D1 client_logs — T1 account only | **Proven (T1 only)** |
| 2    | Audio sent (PTT blob / live PCM) | No log event at DO binary frame receipt; no client logEvent for blob | **Unknown** |
| 3    | Transcript committed             | C arm: no log. T1/live: `live_closed_server` or `realtime STT upstream closed` logged if session ends, but committed transcript arrival is silent. `transcript` WS message sent to client but not logged. | **Unknown** |
| 4    | Turn started (runTurn called)    | No log at runTurn() entry. Only logged on completion or error. | **Unknown** |
| 5    | Anthropic call                   | Error only: `[iris DO] stream error`. Success: inferred from "turn complete" log if it fires. No intermediate log. | **Unknown (error only)** |
| 6    | TTS call                         | Error only: `streaming TTS unavailable` or `flush failed`. No log on TTS open success (C arm only logs "streaming TTS opened"). | **Unknown (error only)** |
| 7    | Audio played                     | No client logEvent for audio playback. `done` broadcast to client, not logged. | **Unknown** |

**Conclusion:** For the outage window, the only logs that would
survive are error logs — if a specific exception fired. If the pipeline
silently dropped (e.g. the DO received audio, transcription returned
empty, the "No speech detected" check fired, or a premature WS close
swallowed the events), there is no log trail. The D1 `messages` table
would show `streaming` rows that became `abandoned`, but that requires
querying D1 directly, which the control session cannot do without a
dedicated read endpoint.

For the specific outage (captions appeared but no commit, Iris silent):
this implies `live_caption` was broadcasting (ElevenLabs connection
was alive), but either the utterance was never committed (ElevenLabs
kept extending the speech window) or the committed transcript triggered
`runTurn` which then silently failed. Neither path produces a log line
in the outage scenario described.

---

## 5. Gap Register

Ranked by debuggability impact (high = would have resolved the
2026-12-10 outage immediately).

### Gap 1 — No turn_id; no correlation across pipeline phases (HIGH)

**What:** No identifier ties a user action to the downstream Anthropic
call, TTS call, and D1 write. All DO log lines lack userId, turnId,
and conversationId. With multiple users concurrently active on the same
DO instance, log lines interleave with no way to separate them.

**Proposed fix:** Mint a `turn_id = newId()` at the start of
`runTurn()`. Include `turn_id`, `user_id`, and `build_id` on every
subsequent log line in that call frame. Example:

    console.log(`[iris DO] turn_start: turn_id=${turnId} user_id=${userId} build_id=${buildId} source=${sttModel}`)
    // at each phase:
    console.log(`[iris DO] anthropic_start: turn_id=${turnId}`)
    console.log(`[iris DO] tts_start: turn_id=${turnId}`)
    console.log(`[iris DO] turn_done: turn_id=${turnId} text_len=${len} elapsed_ms=${elapsed}`)

**Effort:** 1–2 hours. **Cost:** Near zero (string concatenation on
existing log calls). **Privacy:** No transcript text; IDs only.

---

### Gap 2 — PTT binary path is completely silent (HIGH)

**What:** When a binary WebSocket frame arrives at the DO
(`onMessage → binary branch`), nothing is logged until an error fires
or the turn completes. Specifically: audio receipt, `transcribe()`
call, transcript value (length only), and `runTurn()` entry are all
invisible.

**Proposed fix:**

    console.log(`[iris DO] ptt_audio_recv: user_id=${userId} bytes=${buf.byteLength}`)
    // after transcribe():
    console.log(`[iris DO] ptt_transcript: turn_id=${turnId} len=${transcript.length} empty=${!transcript.trim()}`)

No transcript text — length and emptiness only.

**Effort:** 30 minutes. **Privacy:** Logs byte count and transcript
length, not content.

---

### Gap 3 — Live committed transcript path is silent (HIGH)

**What:** When ElevenLabs sends a `committed_transcript`, the
`onCommitted` callback fires `runTurn(text, 'scribe_v2_realtime')`.
This call is wrapped in a `.catch()` that logs on error, but the
commit event itself — including when it fires and what text length was
committed — is not logged.

**Proposed fix:**

    onCommitted: (text) => {
      console.log(`[iris DO] live_committed: len=${text.length}`)
      this.runTurn(text, 'scribe_v2_realtime').catch(...)
    }

**Effort:** 15 minutes. **Privacy:** Length only, not text.

---

### Gap 4 — client_logs is temporary, 2-account-only, and misses PTT (MEDIUM)

**What:** The `client_logs` table was explicitly scoped to two test
accounts for go-live debugging and is flagged to be dropped. It has no
PTT coverage (no `blob_sent`, no `transcript_received`). Even if kept,
it cannot help debug production user failures.

**Proposed fix:** Either retire the table as intended (once the
go-live bug is confirmed fixed), or promote it to a durable per-user
event log sampled at ≤1% of users (or opt-in via a weblab flag), with
at minimum these PTT/live events added:

    logEvent('ptt_blob_sent', { bytes: buf.byteLength })
    logEvent('transcript_received', { len: transcript.length })
    logEvent('turn_done')

**Effort:** 2–3 hours to design and roll out. **Privacy impact:**
No audio, no transcript text. Requires a retention policy (recommend
30 days, then auto-DELETE by a cron).

---

### Gap 5 — No alert when turns stop completing (MEDIUM)

**What:** The 2026-12-10 outage became visible through user reporting,
not through any automated signal. No monitor checks whether turns
complete (Anthropic responds + TTS fires + `done` sent) within some
window. A silent failure — transcripts being dropped before `runTurn`
fires, or Anthropic returning empty — produces no alert.

**Proposed fix (minimal):** A D1-based "stalled turn" detector. After
N turns in a row have `status = 'streaming'` for >60 s without
transitioning to `complete` or `abandoned`, send a reactive email to
`ADMIN_ALERT_EMAIL`. Could be added to the existing 15-min cron.
Roughly:

    SELECT COUNT(*) FROM messages
    WHERE status = 'streaming'
      AND updated_at < unixepoch() - 60
      AND created_at > unixepoch() - 3600

If count > threshold, fire `sendReactiveAlert(...)` with provider key
`'turn_pipeline'`.

**Effort:** 2–3 hours. **Cost:** One cheap D1 query per 15-min cron
tick. **Privacy:** Count only.

---

### Additional gaps (lower priority)

**Gap 6 — build_id absent from log lines.** The DO stores
`this.buildId` and the Worker has `IRIS_BUILD_ID` at build time, but
neither appears in any `console.log` call. A regression introduced by
deploy X cannot be tied to X from logs alone. Fix: inject `build_id`
into the DO at start and include it in every structured log line.

**Gap 7 — No shared join key between client_logs and server logs.**
Client events have `page_load_id`, server logs have no such field.
Can't reconstruct "this client's ws_open → server's binary handler →
Anthropic call" as a single trace. Fix: client sends `page_load_id`
in a WebSocket message on connect; DO stores it in-memory and includes
it on log lines for that session.

**Gap 8 — Control session cannot query CF Observability.** The only
way to read Worker/DO logs is via the CF dashboard or `wrangler tail`
in a terminal session with CF credentials. The control session has no
path to read recent events for a specific user. Fix (minimal): an
admin-only endpoint (requires ADMIN_SECRET header) that queries recent
D1 `messages` for a given user and returns structured events. No raw
log text; no secrets to client. This avoids exposing CF credentials
while giving the control session a narrow read path.

---

## 6. Privacy Checklist

| Source         | Contains transcript text? | Contains audio? | Contains email? | Recommendation |
|----------------|--------------------------|-----------------|-----------------|----------------|
| `client_logs`  | No                        | No              | No              | Add 30-day auto-DELETE |
| CF Observ.     | Potentially (if logged)   | No              | Potentially (email in some log lines, e.g. "confirmation email sent to {email}") | Redact emails from log lines |
| `messages`     | Yes (content column)      | No              | No              | Existing retention: indefinite. Consider per-user 90-day TTL |
| Provider alerts | No                       | No              | No (admin email only) | OK as-is |

The Worker does log email addresses on two paths: "confirmation email
sent to {email}" (line ~502) and "password reset email queued for
{email}" (line ~629). These appear in CF Observability logs. If log
export is ever configured (Logpush), those lines should be redacted
or replaced with user IDs.

---

## 7. Proposed Minimal Event Schema

A minimal schema that would let a cold reader reconstruct a failed
turn from CF Observability logs, without storing transcript text or
audio:

```
turn_start      turn_id user_id build_id source(ptt|live|text) conversation_id
ptt_recv        turn_id bytes
ptt_transcript  turn_id len empty(bool)
live_commit     turn_id len
preflight_check turn_id ok(bool) balance
anthropic_start turn_id model iter
anthropic_done  turn_id input_tokens output_tokens stop_reason
tts_start       turn_id voice_id streaming(bool)
tts_done        turn_id streaming(bool) elapsed_ms
turn_done       turn_id text_len tts_started_ms elapsed_ms
turn_error      turn_id phase error_kind message(no pii)
```

Required fields on every line: `turn_id`, `user_id`, `build_id`.
No transcript text. No audio bytes. No email addresses.

This schema makes the 7-step reconstruction exact: each step maps to
one event name, with enough fields to answer "did it fire?" and "how
long did it take?" for any user, any turn.

---

## 8. Summary Table

| Gap  | Impact | Proposed fix                                      | Effort    | Privacy impact |
|------|--------|---------------------------------------------------|-----------|----------------|
| G1   | HIGH   | Add turn_id + user_id + build_id to all DO logs   | 1–2 h     | None           |
| G2   | HIGH   | Log PTT binary receipt + transcript length        | 30 min    | None           |
| G3   | HIGH   | Log live committed transcript event               | 15 min    | None           |
| G4   | MEDIUM | Retire or promote client_logs; add PTT events     | 2–3 h     | Minimal        |
| G5   | MEDIUM | Stalled-turn D1 monitor in 15-min cron            | 2–3 h     | None           |
| G6   | LOW    | Inject build_id into DO log lines                 | 30 min    | None           |
| G7   | LOW    | Pass page_load_id from client to DO on connect    | 1 h       | None           |
| G8   | LOW    | Admin endpoint for recent structured events       | 2–3 h     | Minimal        |

G1–G3 together (< 3 hours total) would have made the 2026-12-10
outage immediately reconstructable: we would see `turn_start` and then
either an error or silence, both tied to a specific user and build ID.
