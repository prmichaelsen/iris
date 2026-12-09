<!-- @scry.entry
id: research.iris-pronunciation-scoring~a314c4be
kind: research
status: active
weight: 0.8
tags:
  - "topic:pronunciation-scoring"
  - "pronunciation-scoring"
  - "topic:iris"
  - "iris"
  - "topic:German"
  - "German"
  - "scope:audio"
  - "audio"
summary: >
  Pronunciation scoring API comparison for German learners in iris.
  Three services evaluated: Azure Speech Pronunciation Assessment
  (recommended), SpeechSuper, Speechace (eliminated — no German).
  ELSA has no public API. Azure is the strongest fit: German de-DE
  confirmed, phoneme + word + syllable granularity, scripted AND
  unscripted, streaming, priced as STT (~$1/audio hr). SpeechSuper
  is cheaper per-request for scripted-only use cases. Top product
  placement: read-aloud flashcards, then quiz spoken answers.
  Estimated cost for top placement: ~$0.17/active user/month.
  Also: Azure Speech SDK, pronunciation assessment, de-DE,
  SpeechSuper German, Speechace German, grading.ts false claims,
  per-phoneme score, unscripted German, real pronunciation feedback.
rationale: >
  grading.ts scores pronunciation 0-10 from transcript quality, which
  measures nothing about how the user actually sounds. This research
  replaces that inference with candidate real services. Required before
  any implementation decision.
applies: >
  adding real pronunciation feedback to iris, evaluating audio scoring
  vendors, integrating pronunciation API alongside ElevenLabs Scribe,
  wiring phoneme-level feedback to quiz or flashcard flows
seeded_questions:
  - "Which pronunciation API supports German in iris?"
  - "Does Azure Speech support German pronunciation assessment?"
  - "What does SpeechSuper cost per request for German?"
  - "Can iris send audio to pronunciation assessment in parallel with Scribe?"
  - "pronunciation scoring German API comparison"
  - "iris pronunciation grading false claims fix"
  - "phoneme level German pronunciation feedback"
  - "Azure Speech de-DE pronunciation assessment"
@scry.entry.end -->

# Pronunciation Scoring Services for Iris (German) — Research & Recommendation

**Authored:** 2026-12-09  
**Scope:** Research only. No keys provisioned, no code written.  
**Background:** Iris scores pronunciation 0–10 in `worker/grading.ts`
using the phrase "inferred from transcript quality." ElevenLabs Scribe
returns only text — it cannot assess how the user sounded. This doc
finds a service that can.

---

## Comparison Table

| Criterion                        | Azure Speech (★ recommended)         | SpeechSuper                            | Speechace              |
|----------------------------------|--------------------------------------|----------------------------------------|------------------------|
| German de-DE support             | Yes — in official 33-locale list¹    | Yes — word, sentence, paragraph tiers  | No — eliminated        |
| Scoring granularity              | Phoneme, syllable, word, text        | Phoneme, word, sentence, paragraph     | n/a                    |
| Accuracy score                   | Yes                                  | Yes                                    | n/a                    |
| Fluency score                    | Yes                                  | Yes                                    | n/a                    |
| Completeness score               | Yes (scripted)                       | Yes                                    | n/a                    |
| Prosody score                    | Add-on; en-US only (not German)      | Yes (German included)                  | n/a                    |
| Miscue detection                 | Yes (omission, insertion, substitut) | Yes (mispronounced, missing stress)    | n/a                    |
| Scripted assessment              | Yes (reference text provided)        | Yes                                    | n/a                    |
| Unscripted assessment            | Yes (Speaking mode, no ref text)     | No for German (en/zh only)             | n/a                    |
| Streaming / real-time            | Yes (unlimited via SDK)              | No (synchronous REST, batch)           | n/a                    |
| Price per unit                   | ~$1.00/audio hr (same as STT)²       | $0.004/word · $0.006/sentence ·        | n/a                    |
|                                  |                                      | $0.008/paragraph (pay-as-you-go)       |                        |
| Free tier                        | 5 hrs/month (first 12 months)        | 5,000 requests (trial)                 | n/a                    |
| REST API from CF Worker          | Yes (REST or SDK; SDK is Node/browser| Yes (REST)                             | n/a                    |
|                                  | — REST works in CF Workers)          |                                        |                        |
| Reuses existing PCM audio        | Yes — same `Uint8Array` from client  | Yes — same buffer via multipart POST   | n/a                    |
| Latency                          | Real-time streaming; word scores     | Synchronous REST; full result on       | n/a                    |
|                                  | available as speaker finishes        | completion (~1–3 s estimate)           |                        |

¹ Source: https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support?tabs=pronunciation-assessment  
² Azure STT standard pay-as-you-go. Pronunciation assessment is billed identically.

---

## Eliminated Services

**Speechace** — does not support German (English, French, Spanish only).
Pricing listed for reference: $40–$125/month subscription; 15-sec
request units.

**ELSA API** — ELSA Speak is a consumer app. As of 2026-12-09, no
public API or developer portal was reachable at the domains checked
(elsa-speak.com, elsaspeak.com). Not a viable candidate.

**Google Cloud Speech pronunciation assessment** — Google's docs page
for pronunciation assessment returned 404 at time of research. Google
Cloud STT v2 has limited pronunciation evaluation, primarily for English.
Not confirmed available for German; not pursued further.

---

## Integration Notes (Both Services)

Iris already captures audio on the client, forwards it to the
Cloudflare Worker as a `Uint8Array`, and sends it to ElevenLabs Scribe
for transcription (`worker/transcribe.ts:transcribe()`). The same
`Uint8Array` could be sent in parallel to either service:

- **Azure Speech (REST path from Worker):** POST to
  `https://{region}.stt.speech.microsoft.com/speech/recognition/...`
  with the audio blob and an `Ocp-Apim-Subscription-Key` header. The
  REST API returns JSON with phoneme/word/syllable scores. The
  Azure JavaScript Speech SDK is designed for browser/Node and uses
  WebSockets internally, which makes it less suitable for CF Workers;
  the REST path is cleaner from Worker context.
- **SpeechSuper:** POST to their evaluation endpoint with the audio
  file and reference text. Standard multipart form. Fully compatible
  with CF Workers.

Neither service replaces Scribe. Both run in parallel as a second
network call per scored utterance.

---

## Where It Fits in Iris — Ranked by Value

| Rank | Placement                            | Mode       | Reference text | Fit notes                                    |
|------|--------------------------------------|------------|----------------|----------------------------------------------|
| 1    | Read-aloud flashcards                | Scripted   | The word/phrase | Highest value: short audio, known target.   |
|      |                                      |            |                | Per-phoneme feedback directly actionable.    |
| 2    | Quiz answers spoken aloud            | Scripted   | Expected answer| Quiz already scores written; spoken extends  |
|      |                                      |            | from quiz data | it naturally. Azure and SpeechSuper both fit.|
| 3    | Quest lines (say this phrase)        | Scripted   | Quest prompt   | Good fit when quest gives a target sentence. |
| 4    | "Say this sentence" drill            | Scripted   | Drill sentence | Explicit reference; straightforward.         |
| 5    | Free conversation (live mode)        | Unscripted | None           | Azure only. Scores fluency and accuracy      |
|      |                                      |            |                | broadly; no phoneme feedback without ref.    |
|      |                                      |            |                | Lower per-interaction value given cost.      |

Placements 1–4 require scripted mode, so both Azure and SpeechSuper
apply. Placement 5 (unscripted, free conversation) requires Azure.

---

## Cost Estimate — Top Placement (Read-aloud Flashcards)

**Assumptions:** Active user does 10 flashcard readings/session, 3
sessions/week, 4 weeks/month = 120 scored readings/month. Each
reading: ~5 seconds of audio.

**Azure:** 120 × 5s = 600 s = 0.167 audio hours × $1.00/hr
= **~$0.17/active user/month.**

**SpeechSuper:** 120 requests (sentence tier) × $0.006
= **~$0.72/active user/month.**

Azure is cheaper at scale because it bills by duration, not by
request count. SpeechSuper becomes cheaper only for very short,
infrequent interactions (< ~6 seconds of audio per request).

At iris's current production scale (~90 turns/day across all users),
the cost of running pronunciation assessment on every turn would be
roughly $11/month for Azure even if all turns were scored — but
scoring only flashcard reads and quiz answers will be a fraction of
that.

---

## Recommendation

**Azure Speech Pronunciation Assessment** is the right choice.

It is the only service that covers all five placement tiers listed
above, including unscripted conversation scoring if that becomes
valuable. The phoneme-level output for German is confirmed from the
official language-support table. The REST API integrates cleanly
from a Cloudflare Worker alongside the existing Scribe call. Pricing
is proportional to usage duration and predictable.

Trade-offs to acknowledge: Azure requires a separate API key (an
Azure Cognitive Services subscription, not the same as ElevenLabs).
Prosody scoring is not available for German — only for en-US. The
SDK-first developer experience assumes Node.js/browser; the REST path
is less documented but functional for Worker integration.

SpeechSuper is a credible fallback if Azure's billing model proves
inconvenient (e.g., a commitment tier doesn't apply). Its per-request
pricing is simpler but more expensive at scale.

**Next steps (not in scope of this doc):**

1. Remove the false `pronunciation_score` from `grading.ts` — the
   existing 0–10 score from transcript quality is not pronunciation
   assessment. That removal is a separate decision.
2. Provision an Azure Cognitive Services key (originator action).
3. Wire pronunciation assessment to read-aloud flashcards as the
   first integration point (iris-worker implementation).
