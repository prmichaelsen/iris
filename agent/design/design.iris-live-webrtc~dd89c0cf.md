<!-- @scry.entry
id: design.iris-live-webrtc~dd89c0cf
kind: design
status: draft
weight: 0.8
tags:
  - "scope:iris"
  - "iris"
  - "topic:voice"
  - "voice"
  - "topic:webrtc"
  - "webrtc"
  - "topic:elevenlabs"
  - "elevenlabs"
  - "topic:custom-llm"
  - "custom-llm"
  - "weblab:iris-live-webrtc"
  - "topic:spike"
  - "spike"
summary: >
  Spike and design for running Iris's live voice mode on ElevenLabs
  Agents (Conversational AI) over WebRTC, with Iris's Worker as the
  agent's custom LLM. Spike is live behind weblab iris-live-webrtc
  (originator + E2E account only) since 2026-12-15, build 79c23e5. The
  originator tried it 2026-12-15 and said it "worked like a charm". Proven
  end to end in headless Chromium: WebRTC to ElevenLabs, ElevenLabs calls
  POST /api/live-webrtc/llm/chat/completions, the user's Durable Object
  runs a normal Iris turn (persona, history, tools, per-turn billing),
  text streams back as OpenAI SSE, Helen speaks it; captions render over
  the existing WebSocket. Findings for custom LLM format, German, multi-
  voice, cost, pronunciation audio, echo and the 600 s cap, plus build
  units for the full version. Also: iris live webrtc, ElevenLabs agents
  custom LLM, chat completions SSE, elevenlabs_extra_body, conversation
  token, speculative turns cancelled, barge-in, supported_voices,
  $0.08 per minute, max_duration_seconds 7200, backup_llm_config disabled,
  Q2 decided weighted call minutes, silence 5 percent after 10 seconds,
  call breakdown replies Iris speaking call time, platform_price.
rationale: >
  Records what the spike proved and what it did not, so the originator
  can decide go / change / drop and a later wake can build the full
  version without re-running the research.
applies: >
  deciding whether to ship Iris live mode on WebRTC, building the full
  iris-live-webrtc version, debugging the ElevenLabs custom-LLM endpoint,
  estimating ElevenLabs agent cost for Iris, recreating the Iris agent
seeded_questions:
  - "Can Iris's live mode run on ElevenLabs WebRTC?"
  - "How does ElevenLabs call Iris as a custom LLM?"
  - "What does ElevenLabs agent voice cost per minute for Iris?"
  - "Can Iris switch character voices in an ElevenLabs agent?"
  - "iris live webrtc spike findings"
  - "How is an Iris WebRTC call billed?"
  - "ElevenLabs silence billing 5 percent 10 seconds"
  - "ElevenLabs custom llm url appends chat/completions"
@scry.entry.end -->

# Iris live voice over ElevenLabs WebRTC (spike)

Status: spike live behind weblab `iris-live-webrtc`, 2026-12-15.
The originator tried it and it "worked like a charm" (below). The
full build has no go-ahead yet; the weblab stays limited to the
originator's account (plus the E2E account) until they say otherwise.

## Originator feedback (2026-12-15)

Relayed by the control session at 2026-12-15T23:56:23Z, after the
originator tried the spike (build 79c23e5, deploy f0057eb6). Their
words, verbatim: "worked like a charm."

What this settles: the architecture works for the one real user, and
the go-live flow, persona and voice held up in their hands. What it
does not settle: the billing basis for the full build (call minutes
plus Claude tokens, or the old per-turn estimate) and the go-ahead for
the build units below. The relay did not say whether the test was on
the iPhone loudspeaker, so echo (check 6) was left open here; Q4
below answers it.

## Q4 answered: no echo on the iPhone loudspeaker (2026-12-16)

Q4 asked whether live calls had been tried on the iPhone loudspeaker
(d: tested, no echo; k: not tested). The originator picked d. Their
answer, as relayed by a control session (not verbatim):

> They tested Iris on the iPhone loudspeaker and it worked, with no
> echo. That is option d, tested on the iPhone loudspeaker, no echo.

Echo (check 6) is verified for the originator's iPhone. The browser's
own echo cancellation is enough; no echo-handling change is planned.
Q4 is closed and is not re-posed.

## Q5 decided: where the call breakdown shows (2026-12-16)

Q5 asked where the breakdown shows: a) "Call ended" card in the chat,
s) a row in Billing > Recent activity, f) a running meter on the call
bar (mocks in `agent/design/mocks/iris-call-breakdown/`). The
originator answered in free text, taking a and s together with a's look
changed and f not wanted. Their answer, as relayed by a control
session (not verbatim):

> They want something like the quest completed badge currently looks
> like, saying call ended and showing the call time, then showing the
> speaking and listening time, which is the billed time. It should also
> show up in the credit section where credits spent are shown.

### As built (Q5)

- **Chat notice** (`client/CallEndedNotice.tsx`): after a call that
  connected ends, an inline notice with the Quest complete classes
  (`quest-notice-inline quest-notice-inline-complete`), text only:
  `Call ended · 4:51 call · 2:51 speaking and listening (billed) ·
  143 credits`. It is stored and anchored like a quest notice
  (`client/quest-notices.ts`, `noticeType: 'call-ended'`, `callId`), so
  it survives a reload. Until the call settles it reads `Call ended ·
  adding up the time` and polls `GET /api/live-webrtc/call?id=`.
- **Billing:** the call's ledger row is labelled "Live call" and,
  inside the day's expanded usage, carries `4:51 call · 2:51 speaking
  and listening (billed) · 2:00 quiet at 1/20 rate`. The activity query
  joins `live_calls` on `livecall_<conversation_id>`.
- **Terms.** "Speaking and listening" is ElevenLabs' voice (active)
  minutes: everything except pauses over 10 s. That is the time billed
  at the full rate. Quiet time is also charged, at 1/20 of the rate,
  and replies are charged separately per Claude reply. So the notice
  stays truthful, it ends with the call's total credits (call + replies).
  Billing shows quiet time on the call's row, because that row's amount
  includes it. Reply debits stay their own rows, as before.
- Both use `client/live-call-summary.ts`, so they format the same numbers.
  Tests: `tests/live-call-breakdown.test.ts`,
  `client/CallEndedNotice.test.tsx`.

## Q2 decided: billing basis (2026-12-16)

Question 2 ("Billing basis for the full build") offered f (open-call
minutes at a flat ~20 credits per minute plus Claude per turn) and j
(keep the per-turn estimate). The originator chose neither and gave a
third basis, which **replaces f and j**. Their answer, relayed by the
control session at 2026-12-16T00:12:36Z, verbatim:

> ElevenLabs charges about 5 percent of their rate for silence and their
> full rate for listening and hearing during a call. So the proposal is to
> work that in and show a separate breakdown: how many turns, how many
> Iris voice minutes, and how many live minutes.

- f) flat open-call minutes plus Claude tokens: **replaced**
- j) keep the per-turn estimate: **replaced**

### Verified ElevenLabs rates (checked 2026-12-16)

The "about 5 percent" figure is correct. Sources, read 2026-12-16:

- elevenlabs.io/docs/help-center/product/eleven-agents/how-much-does-eleven-agents-cost:
  "Voice only calls are charged based on the call duration, with a 95%
  discount for periods of silence longer than 10 seconds." and "The
  length of the call is measured based on the connection duration.
  This includes the time from when you begin the call, to when you end
  the call or the window is closed."
- elevenlabs.io/docs/eleven-agents/customization/llm/optimizing-costs:
  silent periods "are billed at 5% of the usual per minute rate."
- elevenlabs.io/pricing/agents: "$0.08 per minute" on every plan,
  burst calls $0.16 per minute, LLM billed separately (ours is a custom
  LLM, so ElevenLabs charges $0 for it).

So: **active minute $0.08, silent minute $0.004; a pause counts as
silent only past 10 s; time is measured over the whole connection.**

ElevenLabs also reports its exact charge per call, which settles the
data-source question. `GET /v1/convai/conversations/{id}` returns
`metadata.charging.platform_usage.category_usage` with a `voice` and a
`silence` bucket (minutes, credits, USD), `platform_price` (USD), and
`tts_usage.total_audio_output_seconds`. Spike call
`conv_3701m9y1d6a3fffa2b0x1ndt9ryd` (291 s, 8 replies):

| Bucket              | Minutes | USD     | Rate check              |
|---------------------|---------|---------|-------------------------|
| voice (active)      | 2.847   | 0.22778 | 2.847 x 0.08  = 0.2278  |
| silence             | 2.005   | 0.00802 | 2.005 x 0.004 = 0.0080  |
| total (connection)  | 4.852   | 0.23580 | 291 s                   |
| Iris speaking (TTS) | 1.390   | in voice | 83.4 s audio out       |

The 423 s spike call had no silence bucket (no pause over 10 s), and a
30 s call billed 0.488 voice minutes. The rule and rates hold in our own
data.

### Billing formula (unit 2)

Credits use Iris's existing constants: 1 credit = $0.01, markup 2.5x.

```
call credits = round(platform_price_usd x 2.5 x 100)
               (= active min x 20 + silent min x 1 at today's rates)
turn credits = Claude tokens only, per reply, priced as debitTurn
               does today, without the STT and TTS estimate
               (ElevenLabs' call minutes already cover listening
               and speaking)
```

- **Source for call credits:** ElevenLabs' own per-call charge
  (`charging.platform_price`, else the sum of the `category_usage`
  buckets). We pass through what ElevenLabs bills, including the burst
  rate if a call ever bursts.
- **When:** the client reports the conversation ID when the call
  connects and the Worker records it. When the call ends the client
  asks the Worker to settle it; the Worker fetches the conversation
  and, once ElevenLabs marks it `done`, writes one ledger debit for the
  call. A cron sweep settles calls whose tab closed without reporting
  the end. A call is debited at most once (unique on conversation ID).
- **During a call:** each reply's preflight also counts the call's
  unsettled time at the active rate (worst case), so a learner cannot
  run up minutes past their balance. When that would go below the
  preflight minimum, Iris gives the out-of-credits line and the client
  ends the call.
- **Normal live mode is unchanged.** Only turns and calls on the
  `iris-live-webrtc` path use this formula, with a test that proves the
  normal path's debit is identical.
- **Sequenced after unit 1** (cancel-safe turns), which changes the same
  turn-debit code.

### The learner's breakdown (three counts)

| Count              | Learner label | Meaning                            | Source                                 |
|--------------------|---------------|------------------------------------|----------------------------------------|
| turns              | Replies       | Iris's answers during the call     | Iris `turn_usage` rows for the call    |
| Iris voice minutes | Iris speaking | Time Iris spent talking            | `tts_usage.total_audio_output_seconds` |
| live minutes       | Call time     | Connected time, start to hang-up   | `call_duration_secs`                   |

Call time is split for the charge into **talking time** (everything
except pauses over 10 s: the learner speaking, Iris listening, Iris
speaking) at the full rate, and **quiet time** (pauses over 10 s) at
one twentieth of it. "Iris speaking" is shown for interest and is not
charged on its own; it is part of talking time. Where and how the
counts show waits on the originator's mock pick
(`agent/design/mocks/iris-call-breakdown/`).

### As built (unit 2)

- `worker/live-call-billing.ts` (`code.iris-live-call-billing~63687af2`),
  migration 0091 `live_calls`. The session mint writes one row per
  go-live (`id` = the session token's tail, the DO's session key) and
  returns it as `call_id`. The page passes `call_id` to ElevenLabs as
  `userId`, posts `call-start {call_id, conversation_id}` on connect and
  `call-end {call_id}` (keepalive) on hang-up or disconnect.
- Settling (`settleCall`) reads `GET /v1/convai/conversations/{id}`
  once ElevenLabs marks it `done`: USD = `charging.platform_price`, else
  the bucket prices, else bucket minutes at $0.08 / $0.004. Credits =
  round(USD x 2.5 x 100). One ledger row `livecall_<conversation_id>`,
  source `live_call` (INSERT OR IGNORE), so a call is charged at most
  once. The row keeps call seconds, voice and silence minutes, Iris
  speaking seconds, USD and credits for the breakdown.
- `call-end` settles in the background (6 tries, 5 s apart). The 15-min
  cron (`sweepLiveCalls`) settles ended calls and calls open past the
  2 h cap; a call with no reported conversation is found by its
  ElevenLabs `user_id`; none found after the end (or 3 h) closes at 0.
- Replies on this path debit Claude tokens only (`turnAudioUsage` zeroes
  STT and TTS for `elevenlabs_convai_webrtc`); each charged reply
  increments `live_calls.replies` / `reply_credits`.
- In-call guard (`liveCallPreflight`, used at session mint and on every
  live-webrtc reply): balance minus open calls' connected time at 20
  credits per minute (capped at 2 h) must stay at or above the preflight
  minimum. When it fails, Iris says "You're out of credits. Top up to
  keep talking with Iris." (CreditNotice's words), the DO sends
  `live_webrtc_end`, and the page hangs up 6 s later.
- Minutes explainer: learners in the weblab see one more sentence about
  call time (`LIVE_CALL_EXPLAINER`). Ledger rows show as "Live call"
  with the breakdown (Q5, above).
- Normal live mode: `preflightCheck` and `debitTurn` unchanged; test
  `tests/live-webrtc-unit2.test.ts` checks the normal debit equals the
  pre-unit-2 formula.
- Limits: the conversation ID and user_id come from the page; a client
  that reports neither and blocks `call-end` is only caught by the
  user_id lookup. Calls that never report a conversation hold no credits
  in the guard. Acceptable while the weblab is the originator and the
  test account.

## Architecture (as built)

```
 phone/browser                ElevenLabs Agents           askiris.site Worker
 -------------                -----------------           -------------------
 go live (T1) --GET /api/live-webrtc/session------------>  cookie auth, weblab
              <--conversation_token + session_token-----  T1, preflight
 WebRTC (LiveKit) <------> ASR, turn-taking, AEC,
                           TTS (Helen, eleven_v4_turbo)
                           POST {url}/chat/completions -->  Bearer secret +
                           (OpenAI body, extra_body:        HMAC session token
                            iris_session)                   -> user's DO:
                           <-- OpenAI SSE text deltas ---   runTurn(textSink)
 Iris WebSocket <---- transcript, response_text, widgets, billing (unchanged)
```

Code: `worker/live-webrtc.ts`, `client/live-webrtc.ts`,
`IrisConversationDO.handleLiveWebrtcTurn` + `runTurn({ textSink })`,
agent config `scripts/live-webrtc-agent.mjs` (agent
`agent_8401m9xzy9fse3g8j2yy7hckbda3`, var `IRIS_LIVE_AGENT_ID`, secret
`IRIS_LIVE_LLM_SECRET`, local copy `agent/secrets/iris-live-llm.secret`
in reflection). Today's live mode is untouched and stays the default.

## What the spike proved (evidence)

- Full loop, headless Chromium with a generated German/English clip as
  the mic (390x844): session minted, LiveKit connected, ElevenLabs POSTed
  to our endpoint, DO ran the turn (`anthropic_done`, `turn_done` in
  `wrangler tail`, build 79c23e5), reply spoken, call stayed up 30 s,
  end call returned the button to "go live".
- Captions and reply bubbles render in the normal chat over the
  WebSocket with no UI change (screenshot in the wake report).
- Mixed speech transcribed correctly: "Wie sagt man Good Morning auf
  Deutsch?" (agent language `de`).
- Billing: every turn wrote `turn_usage` (12-13 credits,
  `stt_model=elevenlabs_convai_webrtc`, treatment T1).
- Latency through the endpoint: first token 1.6-1.7 s warm, 3.9 s cold
  (DO state load); DO turn 2.0-2.4 s total.
- Auth: no Bearer 401, forged session 401, session without cookie 401.

## Findings for checks 1-6

1. **Custom LLM.** `llm: "custom-llm"`, `custom_llm: {url, model_id,
   api_key: {secret_id}}`; ElevenLabs sends OpenAI chat-completions with
   `stream: true` and `elevenlabs_extra_body` (needs
   `platform_settings.overrides.custom_llm_extra_body: true`) and expects
   `chat.completion.chunk` SSE ending `data: [DONE]`. It **appends
   `/chat/completions` to the URL** (first run hit
   `.../chat/completions/chat/completions`). Timeouts: no custom-LLM
   timeout field; `cascade_timeout_seconds` (2-15, set 15) only governs
   fallback, and `backup_llm_config: {preference: "disabled"}` stops any
   fallback to an ElevenLabs model. Sources:
   elevenlabs.io/docs/agents-platform/customization/llm/custom-llm,
   elevenlabs.io/docs/api-reference/agents/create (2026-12-15). Model:
   current `claude-opus-4-7` gives 1.6 s first token; fast enough.
2. **German.** STT handled mixed de/en in the one test clip. TTS uses
   agent language `de` (same phonology rule as today,
   `lesson.elevenlabs-language-code-mixed-text~efdbcd92`). Not measured
   against today's Scribe setup on real learner speech.
3. **Character voices.** Supported: `tts.supported_voices` with labels;
   the LLM wraps lines in `<Label>text</Label>`, untagged text uses the
   default voice (docs: .../voice/multi-voice-support). Not built: the DO
   would emit tags per character instead of switching TTS voice.
4. **Cost.** ElevenLabs Agents bill $0.08 per call minute on Creator and
   Pro (Pro includes 1,238 min/month, shared with /voice; burst
   $0.16/min); LLM billed by us (elevenlabs.io/pricing/agents). Today's
   audio per 15 s exchange is about $0.006 (Scribe $0.40/h + TTS
   $0.04/1k chars), about $0.02-0.03 per minute; Claude is about $0.05
   per turn either way. So voice goes from ~$0.025/min to $0.08/min of
   open call, total roughly $0.22/min to $0.28/min at 4 turns/min. The
   spike still debits the old per-turn TTS+STT estimate, so it
   undercharges about $0.05-0.06 per minute and charges nothing for
   silent open-call time. (Superseded by Q2 above: silent time over
   10 s bills at 5%, not the flat $0.08.)
5. **Pronunciation check.** Raw mic audio goes to ElevenLabs over
   WebRTC; the server never sees it. The widget can still record its own
   clip in the browser and send it over the WebSocket as today, but
   ElevenLabs would also hear the attempt and take a turn. Needs a mute
   or skip-turn during the check (client `setMicMuted` or a
   `skip_turn` tool call). Not built.
6. **Echo and the 600 s cap.** WebRTC uses the browser's echo
   cancellation; tested by the originator on the iPhone loudspeaker
   2026-12-16 with no echo (Q4 = d). Cap set to
   `max_duration_seconds: 7200` (verified in the agent readback); turn timeouts -1 so no "are you still there" filler.

## Problems found

- **Speculative turns are billed.** ElevenLabs started three requests
  while the clip was still playing and cancelled them; the DO ran every
  one to completion, persisted the user text and debited credits. The
  full build must abort the Claude stream when the SSE consumer goes
  away before the first token, and skip persist and debit for it.
- **Interim captions are gone** in this mode (only committed
  transcripts arrive); the live caption line stays empty.
- Prompt cache: every turn wrote ~6.1k cache-creation tokens and read 0.
  Probably the same on today's path; worth a separate check.
- The shared reflection ElevenLabs key is IP-restricted, so the Worker
  mints tokens with Iris's own `ELEVENLABS_API_KEY`; that key reached the
  agent, so Iris's key is on the same (shared) ElevenLabs account.

## Build units for the full version

1. Cancel-safe turns: abort on disconnect, no persist or debit for
   cancelled speculative turns (with tests).
2. Billing on weighted call minutes (Q2 decided above): pass through
   ElevenLabs' per-call charge (active $0.08/min, quiet $0.004/min) at
   2.5x plus Claude tokens per reply; show turns, Iris speaking and
   call time; update the minutes explainer.
3. Character voices via `supported_voices` and tags from the DO.
4. Pronunciation check under WebRTC: mute or skip turn while recording.
5. Interim captions from ElevenLabs `user_transcript` events on the
   client.
6. Phone test on iPhone speaker for echo (done 2026-12-16: no echo,
   Q4 = d), then ramp beyond the originator.
7. Move the agent to Iris's own ElevenLabs account when that key exists
   (rerun `scripts/live-webrtc-agent.mjs`).

Proposed order (iris-worker, 2026-12-15, after the originator's
feedback): unit 1 first, since it needs no decision and stops
overbilling; unit 2 once the billing basis is chosen; then 5, 4, 3.
Unit 6 ramps only after 1 and 2 land. Each unit goes out as its own
directive.

## Unit 1 decision (2026-12-16)

The originator, verbatim (directive 2026-12-16T00-09-22Z to
iris-worker):

> "yes to adding 'keep the spoken part of a cut-off reply' to the
> cancel-safe fix, as one rule in unit 1: drop speculative replies, keep
> and mark the spoken part of cut-off ones, with mocks for the marker.
> But make sure it stays behind the iris-live-webrtc weblab, limited to
> the originator's account and the test account, so normal live mode is
> unchanged."

The rule: a cancelled or cut-off reply is handled by when it was
cancelled.

| Case        | What happened                                          | Bubble                    | History                         | Charge                     |
|-------------|--------------------------------------------------------|---------------------------|---------------------------------|----------------------------|
| Speculative | ElevenLabs cancelled before Iris's first word          | none                      | not saved                       | none                       |
| Cut off     | The learner interrupted after Iris started speaking    | spoken part, cut marker   | spoken part, marked cut off     | as today (unit 2 decides)  |

Limits, as the originator set them: weblab `iris-live-webrtc` only
(originator account and E2E test account via overrides, no ramp);
normal live mode (WebSocket path, `worker/realtime-stt.ts`, the DO's
live flow) unchanged. The cut-off marker is a new visual: mocks first
(`agent/design/mocks/iris-cutoff-marker/`), no marker until the pick.

### As built (unit 1)

- `worker/live-webrtc-turn.ts` (`code.iris-live-webrtc-turn-guard`):
  `LiveTurnGuard` per custom-LLM request. The SSE sink
  (`openAiSseStream(model, onCancel)`) fires `onCancel` when ElevenLabs
  drops the stream before we close it; that aborts the guard's signal,
  which is passed to `anthropic.messages.stream`. The first non-blank
  text, or the first tool run, commits the turn.
- Speculative = cancelled before commit: the DO deletes the user row
  and the streaming reply row, removes the user entry from in-memory
  history, skips the debit, and never broadcasts the transcript (it is
  deferred to commit on live-webrtc turns). A request cancelled while
  queued behind another turn never starts.
- Live finding (2026-12-16, E2E account, deploy 77417a8): ElevenLabs
  buffers what we stream, so a speculative request is often cancelled
  after its first tokens (57 chars in one run). The first token is
  therefore not proof the reply was heard. ElevenLabs' history on its
  next request is: it held nothing for the thrown-away reply, the whole
  text for a heard reply, and the spoken part after a barge-in.
- Settling by that history (`reconcileLiveReply`, `heardVerdict`): every
  live-webrtc request carries ElevenLabs' last assistant message
  (`prev_reply`). Before the new turn runs, the DO settles its last live
  reply: heard (charge it), cut (keep the spoken part, as below), or
  unheard (delete the reply row, and the user row too when the new
  utterance continues it, `userTextContinues`; remove both from
  in-memory history; no charge; broadcast `live_turn_dropped` so the page
  removes the bubbles). A reply whose turn ran a tool is never dropped.
  Settling only uses history from the same go-live session (the signed
  session token's tail): a new session is a new ElevenLabs conversation
  with empty history, so a reply from an earlier session is settled as
  heard. (Found live 2026-12-16 when the originator restarted live and
  the first request of the new session would have dropped the last
  reply of the old one.)
  Debits for live-webrtc replies wait for this; a 120 s backstop charges
  a reply when no next request comes (call ended).
- Limit: an unheard reply's bubble shows while it streams and goes when
  the next request arrives (about 1-2 s in the live run).
- Cut off = cancelled after commit, or a barge-in after the reply
  finished: the reply is saved as today. The page relays ElevenLabs'
  `onAgentResponseCorrection` (original + corrected text) over the
  WebSocket as `live_webrtc_correction`. The DO checks the original
  lines up with its last live-webrtc reply, cuts the saved text to the
  spoken part (`shared/live-cutoff.ts`, `code.iris-live-cutoff`), sets
  `messages.cut_off = 1` (migration 0090), appends `CUT_OFF_NOTE` to the
  in-memory history entry, and broadcasts `live_reply_cut`; the page
  trims the bubble (`cutSegments`). `loadHistory` appends the same note
  for `cut_off = 1` rows. Badges and widgets in a cut-off reply stay.
- Control arm: only live-webrtc turns set the DO's last-reply slot, so
  a correction with no live-webrtc reply is ignored; `cut_off` stays 0;
  billing goes through `shouldDebitTurn`, which is unchanged without a
  guard. Tests: `tests/live-webrtc-unit1.test.ts`.
- A barge-in where nothing was spoken (empty correction) counts as
  speculative: row abandoned, no charge.
- A cut-off reply aborted mid-generation is billed for the Claude
  tokens used up to the abort (input from the stream snapshot, output
  estimated at 4 chars per token); billing changes belong to unit 2.
