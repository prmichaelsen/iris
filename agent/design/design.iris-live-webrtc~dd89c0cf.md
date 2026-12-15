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
  $0.08 per minute, max_duration_seconds 7200, backup_llm_config disabled.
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
the iPhone loudspeaker, so echo (check 6) is not yet recorded as
verified.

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
   silent open-call time.
5. **Pronunciation check.** Raw mic audio goes to ElevenLabs over
   WebRTC; the server never sees it. The widget can still record its own
   clip in the browser and send it over the WebSocket as today, but
   ElevenLabs would also hear the attempt and take a turn. Needs a mute
   or skip-turn during the check (client `setMicMuted` or a
   `skip_turn` tool call). Not built.
6. **Echo and the 600 s cap.** WebRTC uses the browser's echo
   cancellation; not tested on a phone speaker (needs the originator's
   iPhone). Cap set to `max_duration_seconds: 7200` (verified in the
   agent readback); turn timeouts -1 so no "are you still there" filler.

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
2. Billing on call minutes: debit $0.08/min of open call (from
   ElevenLabs conversation duration) plus Claude tokens; update the
   minutes explainer.
3. Character voices via `supported_voices` and tags from the DO.
4. Pronunciation check under WebRTC: mute or skip turn while recording.
5. Interim captions from ElevenLabs `user_transcript` events on the
   client.
6. Phone test on iPhone speaker for echo, then ramp beyond the
   originator.
7. Move the agent to Iris's own ElevenLabs account when that key exists
   (rerun `scripts/live-webrtc-agent.mjs`).

Proposed order (iris-worker, 2026-12-15, after the originator's
feedback): unit 1 first, since it needs no decision and stops
overbilling; unit 2 once the billing basis is chosen; then 5, 4, 3.
Unit 6 ramps only after 1 and 2 land. Each unit goes out as its own
directive.
