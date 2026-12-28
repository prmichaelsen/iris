<!-- @scry.entry
id: design.iris-references~1bc1bff5
kind: design
status: active
weight: 0.8
tags:
  - "topic:references"
  - "references"
  - "topic:attribution"
  - "attribution"
  - "scope:iris"
  - "iris"
  - "topic:licensing"
  - "licensing"
summary: >
  Registry of every external data source, word corpus, service, and
  package that iris uses, with license, purpose, code location, and
  attribution status. Add an entry here whenever a new external source
  is introduced. Also: iris references, iris credits, external sources,
  CC BY-SA, Tatoeba, kaikki, Wiktionary, Goethe wordlist, ElevenLabs,
  Anthropic, Stripe, Cloudflare, Mandrill, source tracking.
rationale: >
  Provides one place to look up any source iris uses, its license
  obligations, where in the codebase it lives, and whether attribution
  is shown to users. Required to know what credits are legally
  required and where.
applies: >
  adding a new external dataset or service to iris, reviewing license
  obligations, crediting data sources on Terms or Privacy pages,
  auditing what third-party data is in production
seeded_questions:
  - "What external data sources does iris use?"
  - "Does iris need to attribute Tatoeba?"
  - "What license is the kaikki Wiktionary data under?"
  - "Where is the Goethe word list credited?"
  - "iris references registry"
  - "iris data attribution"
@scry.entry.end -->

# iris — References & External Sources

One entry per external data source, word corpus, service dependency,
or licensed library. Update this file in the same commit that
introduces the source.

---

## Data Sources

### Wiktionary (via kaikki.org)

| Field       | Value |
|-------------|-------|
| URL         | https://kaikki.org/dewiktionary/rawdata.html |
| Raw data    | https://kaikki.org/dewiktionary/raw-wiktextract-data.jsonl.gz |
| License     | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Attribution required | Yes — ShareAlike |
| Shown in app | Yes — Terms page §15 and `client/WordStudyView.tsx` header |
| Used for    | German word inflection data (noun/verb/adjective forms) |
| Code        | `scripts/kaikki-import.ts`, `worker/word-forms.ts` |
| Migration   | `migrations/0042_word_forms_wikt.sql` (table: `word_forms_wikt`) |
| Seeded      | `migrations/0045_kaikki_seed.sql` (135K noun/verb rows, 2026-11) |
| Refreshed   | `migrations/0056_kaikki_refresh.sql` (INSERT OR REPLACE; adds adjective comparative/superlative, 2026-12-11) |
| Date first used  | 2026-11 |
| Date last checked | 2026-12-11 |

**Notes:** Data is Wiktionary contributor content, extracted and
reformatted by kaikki.org. The CC BY-SA ShareAlike requirement means
any derivative work must carry the same license. Our use (storing
inflection data in D1 and displaying it in the app) is covered by the
attribution already on the Terms page. Migration 0056 uses INSERT OR
REPLACE to ensure kaikki data wins over any claude_generated fallback
rows, and adds adjective comparative/superlative forms not present in
migration 0045.

---

### Tatoeba

| Field       | Value |
|-------------|-------|
| URL         | https://tatoeba.org |
| Data files  | https://downloads.tatoeba.org/exports/sentences.tar.bz2 and links.tar.bz2 |
| License     | [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/) (most sentences; some contributors license CC0 — stored in `attribution` column) |
| Attribution required | Yes — BY requires credit |
| Shown in app | Yes — Terms page §15 (added 2026-12-11) |
| Used for    | German–English sentence pairs for example sentences and exercises |
| Code        | `scripts/seed/tatoeba.ts` |
| Migration   | `migrations/0005_seed_tatoeba_*.sql` (tables: `sentences`, `sentence_pairs`) |
| Date first used  | 2026-11 |
| Date last checked | 2026-12-11 |

**Notes:** The `attribution` column in the `sentences` table stores the
per-row credit string written by the seed script (`CC-BY 2.0 FR
tatoeba.org`). The seed script outputs only DE–EN pairs; CC0 sentences
would still receive the tatoeba.org credit in that field (conservative).
No individual sentence authors are displayed in the UI; a site-level
credit on the Terms page satisfies the BY requirement.

---

### Goethe-Institut Wortlisten (A1, A2, B1)

| Field       | Value |
|-------------|-------|
| Original source | https://www.goethe.de/de/spr/prf/prf.html (Prüfungen) |
| Mirror used | https://github.com/ilkermeliksitki/goethe-institute-wordlist |
| License     | Word lists are factual vocabulary compilations; example sentences are quoted from official Goethe-Institut materials. No explicit open-source license on the mirror. Terms: educational/non-commercial reuse consistent with Goethe-Institut's public dissemination intent. |
| Attribution required | Informal — word list factual data has thin copyright; named on homepage as a signal of quality |
| Shown in app | Yes — homepage (`client/HomePage.tsx`) mentions "Goethe A1/A2/B1 word lists" |
| Used for    | Core vocabulary lists by CEFR level; example sentences per word |
| Code        | `scripts/seed/goethe.ts` |
| Migration   | `migrations/0004_seed_goethe.sql` (tables: `vocab_items`, `vocab_examples`) |
| Also seeded | Chapter assignments: `migrations/0051_*.sql` (table: `lessons`, `lesson_words`) |
| Date first used  | 2026-11 |
| Date last checked | 2026-12-11 |

**Notes:** Factual vocabulary lists (word + grammatical info) have thin
or no copyright protection in most jurisdictions. The example sentences
are quoted short phrases from official Goethe publications — their use
for language-learning purposes mirrors the original educational intent.
If Goethe-Institut ever requests removal, the vocabulary words alone
could be retained while the example sentences are replaced. License
status: **unknown, needs checking** — confirm with a legal review before
any commercial scale-up.

---

### Wikipedia — "V2 word order"

| Field       | Value |
|-------------|-------|
| URL         | https://en.wikipedia.org/wiki/V2_word_order |
| License     | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Attribution required | No — no text copied; used as a reference only |
| Shown in app | No |
| Used for    | Checking the statement of the verb-second rule (verb second in main clauses, inversion after a fronted element, verb-first yes/no questions, verb-final subordinate clauses) in the A1 grammar lesson for topic 4. Lesson text and examples are original. |
| Code        | `worker/tools/grammar-lesson.ts` (drill hint for `v2-word-order`) |
| Migration   | `migrations/0089_v2_lesson_content.sql` (table: `grammar_lessons`, row `gl_v2_word_order`) |
| Date first used  | 2026-12-16 |
| Date last checked | 2026-12-16 |

---

## Service Dependencies

These services are covered in the Terms of Service (§8). They are listed
here for completeness and so the specific usage context is recorded.

### ElevenLabs

| Field       | Value |
|-------------|-------|
| URL         | https://elevenlabs.io |
| Terms       | https://elevenlabs.io/terms |
| Used for    | Text-to-speech (Iris speaks) and speech-to-text (user mic input); character-scene cast voices; Agents Platform (Conversational AI over WebRTC, custom LLM) for the `iris-live-webrtc` weblab, docs https://elevenlabs.io/docs/agents-platform/customization/llm/custom-llm (accessed 2026-12-15) |
| Code        | `worker/durable-objects/IrisConversationDO.ts`, `worker/realtime-stt.ts`, `worker/character-scenes.ts`, `worker/live-webrtc.ts`, `client/live-webrtc.ts`, `scripts/live-webrtc-agent.mjs` |
| Generated assets | `public/iris-demo.mp3` (homepage demo audio, generated by ElevenLabs TTS) |
| Data opt-out | We have opted out of ElevenLabs training use (per Terms §8) |
| Date first used  | 2026-11 |
| Date last checked | 2026-12-11 |

**Character-scene cast voice IDs (library voices, accessed 2026-12-11):**

| Character | Voice ID               | Library voice name |
|-----------|------------------------|--------------------|
| Lena      | pFZP5JQG7iQjIQuC4Bku  | Lily               |
| Max       | nPczCjzI2devNBz1zQrb   | Brian              |
| Sophie    | Xb7hH8MSUJpSbSDYk0k2   | Alice              |

These are ElevenLabs library voices (pre-made, available on all plans). They
should be auditioned before launch; replacements should update
`worker/character-scenes.ts → SCENE_CAST` and this table together.

---

### Anthropic (Claude)

| Field       | Value |
|-------------|-------|
| URL         | https://anthropic.com |
| Terms       | https://anthropic.com/aup |
| Used for    | AI language model for conversation, grading, vocab glosses, word-study |
| Models      | Claude Opus 4.7 (conversation), Haiku (glosses seed script) |
| Code        | `worker/durable-objects/IrisConversationDO.ts`, `worker/grading.ts`, `scripts/seed/glosses.ts` |
| Data opt-out | Anthropic does not use API data to train models by default |
| Date first used  | 2026-11 |
| Date last checked | 2026-12-11 |

---

### Stripe

| Field       | Value |
|-------------|-------|
| URL         | https://stripe.com |
| Terms       | https://stripe.com/ssa |
| Used for    | Payment processing for credit top-ups |
| Code        | `worker/billing.ts`, `worker/index.ts` (Stripe webhook handler) |
| Date first used  | 2026-12 |
| Date last checked | 2026-12-11 |

---

### Apple App Store Server API and StoreKit 2

| Field       | Value |
|-------------|-------|
| URL         | https://developer.apple.com/documentation/appstoreserverapi |
| License     | Apple Developer Program License Agreement |
| Purpose     | Sell credit packs inside the iPhone app; read each purchase back from Apple before granting credits; refund notifications |
| Code        | `worker/apple-iap.ts`, `client/apple-iap.ts`, iris-mobile `ios/App/App/IrisPurchasesPlugin.swift` |
| First used  | 2026-12-28 (off until the In-App Purchase key is set) |

### Cloudflare

| Field       | Value |
|-------------|-------|
| URL         | https://cloudflare.com |
| Terms       | https://www.cloudflare.com/terms/ |
| Used for    | Hosting (Workers + Pages), D1 database, DNS, CDN |
| Code        | All worker code runs on Cloudflare Workers; `wrangler.toml` |
| Date first used  | 2026-11 |
| Date last checked | 2026-12-11 |

---

### Mandrill (Mailchimp)

| Field       | Value |
|-------------|-------|
| URL         | https://mandrillapp.com |
| Terms       | https://mailchimp.com/legal/terms/ |
| Used for    | Transactional email (password reset, account emails) |
| Code        | `worker/email.ts`, `worker/email-templates.ts` |
| Date first used  | 2026-12 |
| Date last checked | 2026-12-11 |

---

### Azure Speech

| Field       | Value |
|-------------|-------|
| URL         | https://azure.microsoft.com/products/ai-services/speech |
| Terms       | https://www.microsoft.com/licensing/terms/product/MicrosoftAzure |
| Used for    | Pronunciation Assessment REST API (de-DE, word/phoneme granularity, HundredMark grading) |
| Code        | `worker/durable-objects/IrisConversationDO.ts` — `scoreWithAzure()` |
| Date first used  | 2026-12-11 |
| Date last checked | 2026-12-11 |

### Google Gemini Live API (iris-gemini-live weblab)

| Field       | Value |
|-------------|-------|
| URL         | https://ai.google.dev/gemini-api/docs/live |
| Terms       | https://ai.google.dev/gemini-api/terms |
| Used for    | Live voice turns end to end (speech in, reply, speech out) for learners in treatment T1 of the `iris-gemini-live` weblab; model `gemini-3.8-live` over BidiGenerateContent WebSocket; paid-tier prices read 2026-12-17 from https://aistudio.google.com/docs/pricing |
| Code        | `worker/gemini-live.ts`, `worker/gemini-live-session.ts`, `worker/gemini-live-turn.ts` |
| Key         | Worker secret `GEMINI_API_KEY` (currently the box's shared key; originator-only until Iris has its own) |
| Date first used  | 2026-12-21 |
| Date last checked | 2026-12-21 |

---

## npm Packages (Material External Dependencies)

Standard open-source npm packages do not require user-facing attribution
but are listed here for reference.

| Package | License | Used for |
|---------|---------|---------|
| `react`, `react-dom` | MIT | UI framework |
| `react-virtuoso` | MIT | Virtual scroll in conversation history |
| `zustand` | MIT | Client state management |
| `@anthropic-ai/sdk` | MIT | Anthropic API client |
| `@prmichaelsen/chat-core` | Private | Shared chat turn types (first-party) |
| `@elevenlabs/client` 1.42.1 | MIT | WebRTC voice session for the `iris-live-webrtc` weblab (`client/live-webrtc.ts`); added 2026-12-15, https://www.npmjs.com/package/@elevenlabs/client |

---

## Update Rule

Any commit that introduces a new external data source, word corpus,
audio corpus, font, icon set, or service dependency must add an entry
to this file in the same commit. The entry must include at minimum:
URL, license (or "unknown, needs checking"), purpose, code location,
and date first used.
