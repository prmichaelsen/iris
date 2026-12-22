<!-- @scry.entry
id: design.iris-nudges-push-email~40b94023
kind: design
status: active
weight: 0.8
tags: ["topic:iris", "iris", "topic:notifications", "notifications",
       "topic:push", "push", "topic:email", "email", "nudges",
       "topic:retention", "retention", "backoff", "personalization",
       "habit-timing", "apns", "capacitor", "scope:iris-worker"]
summary: >
  Design-only audit and proposal for Ask Iris push and email nudges.
  Records what the code has today (Mandrill EmailService with no
  learner email, global crons, user_facts, a Capacitor iOS shell with no
  push plugin or entitlement, no service worker), then proposes a
  catalogue of notifications (weekly study list, daily nudge, habit-timed
  nudge, streak at risk, level-up close, win-back), the originator's
  five-rung backoff ladder with a definition of "ignored" and of reset,
  a small-LLM personalization step with a validator and a fallback,
  habit detection from message timestamps, consent and privacy rules,
  plumbing gaps, pre-launch checks per piece, and 16 build units.
  Nothing was built or sent. Also: iris nudges, push notifications,
  email digest, weekly quiz email, daily reminder, backoff ladder,
  ignored nudge, APNs, Capacitor push, VAPID, habit-timed nudge,
  Arabella dog park, personalized notification, user-facts nudge,
  unsubscribe, quiet hours, streak at risk, win-back, Haiku nudge cost.
rationale: >
  The originator asked for a push and email nudge proposal with backoff
  and personalization before anything is built. This is the single
  reference the build units cite, so each unit can be accepted on its
  own against one agreed design.
applies: >
  building iris push or email notifications, adding a notification
  weblab, choosing a nudge model, writing an unsubscribe route, adding
  a push plugin to iris-mobile, deciding how often to contact a learner
seeded_questions:
  - "What notifications should Ask Iris send?"
  - "How does the nudge backoff ladder work?"
  - "What counts as an ignored nudge in iris?"
  - "What is missing for iOS push in iris-mobile?"
  - "Which model writes the personalized iris nudge and what does it cost?"
  - "iris nudge build units"
  - "habit-timed nudge Arabella"
depends_on:
  - "design.iris-user-facts-memory~8e5ea07a"
@scry.entry.end -->

# Iris push and email nudges: audit and proposal

**Status:** proposal. **Written:** 2026-12-22 by iris-worker. Nothing
was built, sent or changed in production. Every claim about current
code names the file it was read from; a claim I could not check is
marked *unverified*.

**The originator's words (2026-12-22, relayed in the request):**

> audit app and propose a set of push/email notifications, such as a
> weekly quiz / study list, or daily nudges (with backoff if nudges
> ignored, ie, two nudges ignored, switch to once every 3 days, 2
> ignored -> one a week -> one ignored -> once two weeks -> one
> ignored -> once a month only. nudges know things about the user, so
> they can be personalized with a subllm call. we can even fire based
> on timing of user's habits. "Hallo, bist du im Hundepark mit
> Arabella?" if its the time and date of week when the user usually
> talks about being at the dog park with Arabella. "Willst du ein Quiz
> machen, oder willst du mit Arabella Balle spielen?"

## 1. What exists today

The control session's list of what exists was right on every point. I
re-read each one, and found more that matters.

| Area                | Finding                                                | Source |
|---------------------|--------------------------------------------------------|--------|
| Email service       | `EmailService` over Mandrill, five templates, all system mail (reset password, signup confirmation, provider low balance, secret expiry, feedback digest to the admin). No learner-facing nudge or digest. | `worker/email.ts:141`, `worker/email-templates.ts` |
| Email tracking      | Mandrill is called with `track_opens: false` and `track_clicks: false`, so email opens and clicks are not recorded anywhere. | `worker/email.ts:69` |
| Email headers       | `OutboundMessage` has no `headers` field, so a `List-Unsubscribe` header cannot be set today. | `worker/email.ts:32` |
| Opt-in and unsubscribe | No email preference columns, no unsubscribe table or route. `users` gained only `ui_locale`, `email_verified_at`, `memories_enabled`, `tts_speed` and a few others. | `migrations/0024_email_service.sql`, `migrations/0057_memories_enabled.sql` |
| Scheduled jobs      | One 15-minute trigger plus four daily ones. The 15-minute tick runs the weblab ramp and a stalled-turn check on every trigger; each daily cron maps to one job in a registry. | `wrangler.toml:73`, `worker/cron-jobs.ts`, `worker/index.ts` (`scheduled`) |
| Queue pattern       | A Cloudflare Queue (`iris-content-validator`, batch size 1) already exists for work that needs its own 30 s budget. A nudge sender can copy it. | `wrangler.toml:57` |
| Learner memory      | `user_facts` rows: one English sentence of at most 120 characters, soft-deleted, with `created_at`, `updated_at`, `last_used_at`. Selected per turn by recency plus full-text match; extracted by `claude-haiku-4-5` after a reply; switched off per user by `memories_enabled`. | `migrations/0056_user_facts.sql`, `worker/user-facts.ts:33,258,372` |
| Conversation times  | `messages` has `role`, `content`, `created_at` (unix seconds) and a conversation row per user. This is where habit timing can come from. | `migrations/0001_initial.sql:32`, `migrations/0037_messages_status.sql` |
| Spaced repetition   | `user_vocab_progress` carries SM-2 fields (`ease`, `interval_days`, `due_at`, `correct_count`, `incorrect_count`). A word is only due after the learner drills it; words Iris merely mentions are never due. | `migrations/0003_curriculum_schema.sql:74`, `worker/tools/shared.ts:144`, `worker/db-helpers.ts:301` |
| Other study data    | `user_study_list`, `quiz_attempts` and `quiz_answers` (with `cefr_level`), `user_quests`, `xp_events` (reasons include `quest_daily`, `quest_weekly`), `user_progress` (`level`, `xp_current`, `xp_to_next_level`). | `migrations/0012`, `0015`, `0008`, `0053` |
| Streak              | There is no streak counter. The quest category `streak` exists in the schema, and the XP mapping for it is commented out. A streak would have to be computed from message or XP dates. | `worker/xp.ts:205-213` |
| Time zone           | No time-zone column and no client code that reads one. `ui_locale` is a language, not a place. | grep of `worker/`, `client/`, `migrations/` |
| Last-active time    | No `last_active_at`. Activity is only inferable from `messages`, `quiz_attempts`, `xp_events`. | same |
| Weblabs             | A weblab system with kill switch, email overrides, per-user grants and percentage ramps already gates features, so each notification type can ship behind its own flag. | `worker/weblab.ts` |
| iOS app             | `iris-mobile` is a Capacitor 8 shell whose WebView loads the live site (`server.url = https://askiris.chat`). Native dependencies are `@capacitor/core`, `@capacitor/ios` and `@capacitor/splash-screen` only. | `iris-mobile/capacitor.config.ts`, `iris-mobile/package.json` |
| iOS push            | No push plugin. `App.entitlements` holds only `associated-domains`; there is no `aps-environment`. `AppDelegate.swift` does not implement `didRegisterForRemoteNotificationsWithDeviceToken`. | `iris-mobile/ios/App/App/App.entitlements`, `AppDelegate.swift` |
| Web push            | No service worker, no VAPID key, no `PushManager` use anywhere in `client/`, `src/`, `worker/` or `index.html`. A web manifest exists (`display: standalone`). | grep; `public/manifest.webmanifest` |
| Secrets present     | The reflection secret store has `apns.auth_key`, `apns.key_id` and `apns.team_id`, written 2026-12-20, and `mandrill-iris.api_key`. I did not read any value. Whether the APNs key belongs to the team that owns `chat.askiris.app`, and whether it has APNs enabled, is *unverified*. | `reflect secret ls` (names and dates only) |

Two consequences shape the rest of the design.

1. Because the iOS app is a WebView on the live site, the settings
   screen, the opt-in prompt and the token-registration call ship with
   a normal deploy. Only the native push plugin needs a new TestFlight
   build, and builds already in testers' hands will not have it. The
   web code must test for the plugin and hide the push toggle when it
   is absent.
2. Email opens cannot be measured today and are unreliable in general
   (mail clients that preload images, *unverified* in detail). The
   design therefore measures engagement by what the learner does in
   the app afterwards, not by email opens.

## 2. The catalogue

Eight candidates. Six are worth building; two are not. "Slot" means
the one send the backoff ladder (section 3) allows at that moment:
the composer picks which of these fills it.

| #  | Name               | Trigger                                   | Channel       | Frequency                        | Build? |
|----|--------------------|-------------------------------------------|---------------|----------------------------------|--------|
| N1 | Weekly study list  | Sunday 10:00 local, the user has at least 3 due or missed words | email | at most weekly, fills a ladder slot | build |
| N2 | Daily nudge        | ladder slot due, nothing more specific applies | push, else email | per ladder, push at most 1 a day | build |
| N3 | Habit-timed nudge  | a detected routine starts within 15 min   | push          | per ladder, at most 2 a week     | build, after N1 and N2 prove out |
| N4 | Streak at risk     | streak of 3 or more days, no activity today by 19:00 local | push | at most 1 per streak, ladder stage 0 or 1 only | build later |
| N5 | Level-up close     | at most 15% of `xp_to_next_level` left, no activity in 24 h | push | at most 1 per level | build later |
| N6 | Win-back           | the ladder reaches its monthly rung       | email         | monthly                          | build, as the content of that rung |
| N7 | New content        | a new lesson or chapter is published      | none alone    | one line inside N1 only          | do not build as its own send |
| N8 | Promotions and upsell | credit packs, offers                   | none          | never                            | do not build |

Also not built, as a rule: social comparison ("12 learners did their
lesson today"), guilt copy ("Du hast uns enttäuscht"), anything at
night, and any message about credits or billing. A low balance belongs
in the app as a notice, not a push; the existing system emails stay
transactional and are not part of this design.

### Copy and data reads, per type

German is written at A1 to B1: present tense, "du", sentences of at
most 14 words. The English gloss is for the originator's review and
for the learner's optional translation line; the push carries German
first.

**N1 Weekly study list (email).** Reads `user_vocab_progress` where
`due_at <= now` or `incorrect_count > correct_count`, joined to
`vocab_items` for the gloss; `user_study_list` ordered by
`base_priority`; the last seven days of `quiz_answers` marked wrong;
`user_quests` not completed.

- Subject: *Deine Woche: 9 Wörter warten auf dich* (Your week: 9
  words are waiting for you).
- Body: the 10 most overdue words with glosses, one line on a quest
  that is close to done, and one button, "Quiz starten" (Start quiz),
  which opens the app on a quiz of exactly those words.

**N2 Daily nudge (push).** Reads count of due words, `last activity`
(latest user message), `ui_locale`.

- *Hallo! Fünf Minuten Deutsch?* (Hello! Five minutes of German?)
- *Du hast 6 Wörter zum Wiederholen.* (You have 6 words to review.)

**N3 Habit-timed nudge (push).** Reads the detected routine (section
5), the `user_facts` row it came from, the due-word count.

- *Hallo, bist du im Hundepark mit Arabella?* (Hello, are you at the
  dog park with Arabella?)
- *Willst du ein Quiz machen oder mit Arabella Balle spielen?* (Do you
  want to do a quiz, or play ball with Arabella?)

**N4 Streak at risk (push).** Reads active days from `messages`,
`quiz_attempts` and `xp_events`.

- *Dein 6-Tage-Streak wartet. Zwei Minuten reichen.* (Your 6-day
  streak is waiting. Two minutes is enough.)

**N5 Level-up close (push).** Reads `user_progress`.

- *Noch 40 XP bis Level 5.* (40 XP to go to level 5.)

**N6 Win-back (email, monthly rung).** Reads last activity and the
user's best-known recent fact when personal nudges are allowed.

- Subject: *Hallo! Ein kleiner Gruß von Iris* (Hello, a small greeting
  from Iris).
- Body: one sentence, one button, one unsubscribe line. No list.

The N2 push never contains a number the code did not compute from the
database. That rule is also enforced for the personalized text
(section 4).

## 3. Backoff

### The ladder, exactly as the originator stated it

| Rung | Interval between sends | Moves to the next rung after |
|------|------------------------|------------------------------|
| 0    | daily                  | 2 ignored sends in a row     |
| 1    | every 3 days           | 2 more ignored               |
| 2    | weekly                 | 1 more ignored               |
| 3    | every 2 weeks          | 1 more ignored               |
| 4    | monthly, and no faster | (terminal, see question 34) |

```
        2 ignored      2 ignored     1 ignored    1 ignored
 [0 daily]--->[1 every 3d]--->[2 weekly]--->[3 2-weekly]--->[4 monthly]
     ^             |              |              |              |
     +-------------+--------------+--------------+--------------+
              any return to the app: back to rung 0, count 0
```

One ladder per learner, not one per channel. A learner who has
ignored two pushes has also ignored two nudges, whichever channel
carried them, and sending the email the same day would defeat the
back-off. The channel is chosen per send: push when the learner has a
live device token and push is on; otherwise email when email is on.
Email is also held to one send every 3 days at the fastest, so an
email-only learner on rung 0 gets every third day, not every day.

### What "ignored" means

A send is **engaged** if the learner does any of these before the
window closes, and **ignored** if none:

- taps the push, or follows the email link (both go through a
  `/n/<token>` redirect on the Worker that records the tap, because
  Mandrill click tracking is off);
- sends a message, finishes a quiz or earns XP, found by reading
  `messages`, `quiz_attempts` and `xp_events` after the send time.

The window is 24 hours after the send on rungs 0 and 1 and 72 hours on
rungs 2 to 4. Email opens are not used: they are not recorded and are
unreliable.

Three cases are neither engaged nor ignored, so they do not move the
ladder:

- the send was suppressed (quiet hours, the learner was active in the
  last 2 hours, or the learner paused reminders);
- the send failed (push token rejected, email bounced);
- the weekly study list went out while the learner was already on a
  slower rung than weekly. It counts as that rung's send.

### What resets it

Any user activity at any time sets the learner back to rung 0 with the
ignored count at 0. That includes coming back with no nudge sent. A
returning learner who is already practicing gets no nudge on days they
have been active.

An unsubscribe or a switch-off of both channels stops sends and
removes the learner from the scheduler; it is not a rung.

### Where the state lives

A table `nudge_state` with one row per learner: `rung`, `ignored_count`,
`next_due_at` (unix seconds), `last_sent_at`, `last_activity_at`,
`paused_until`. A second table `nudge_log` holds one row per send
(type, channel, rung, outcome, model, tokens, cost in microdollars).
Rung changes happen in a pure function that takes the state and an
outcome and returns the new state, so the whole ladder can be unit
tested without a database.

## 4. Personalization with a small LLM call

### Inputs, and what the model never receives

The composer builds one prompt per send from facts the code selected,
not from the raw conversation. The model sees:

- up to 3 `user_facts` rows (each at most 120 characters, English).
  For a habit nudge these are the fact the routine came from plus two
  recent ones; for other nudges, the three most recently used. Only
  facts whose category passes the allow-list in section 6.
- counts computed by SQL: due words, words missed this week, minutes
  since last activity, the learner's `cefr_level` from the latest
  `quiz_attempts` row.
- local weekday and time of day, the ladder rung, and the learner's
  last 3 nudge texts, so it does not repeat itself.

It does not receive message text, the email address, the name of the
learner unless a fact states it, or any other personal field.

### Prompt shape

System prompt, fixed (abridged):

```
You write one push notification for a German learner at CEFR level
{level}. Write German at A1-B1: present tense, "du", at most 14 words.
Use ONLY the facts listed. Do not state anything about the learner
that is not in a listed fact. Use the numbers exactly as given.
No emoji. Return JSON:
{"title": "<=30 chars", "body": "<=110 chars", "gloss_en": "...",
 "used_fact_ids": ["..."]}
```

User turn: the facts with their ids, the numbers, the weekday and the
rung. Higher rungs get a gentler instruction ("it has been a while;
no pressure").

### The validator is code, and it decides

The model's output is sent only if all of these hold; otherwise the
fallback template is sent. The model is not asked to check itself.

1. The JSON parses and `used_fact_ids` is a subset of the ids given.
2. Every capitalised word that is not the first word of a sentence, and
   every number, appears in a cited fact, in the supplied numbers, or
   in a short allow-list of German function words and quiz terms. This
   is the check that stops "Arabella" being invented or "7 Tage"
   being miscounted.
3. Length limits hold, no emoji, at most 14 words per sentence.
4. No word from a deny-list (health, money, family trouble, romance,
   religion, politics, children) appears in the text.

A personal nudge that cannot be tied to a stored fact in the learner's
own words is a generic nudge.

### Model and cost

The worker already calls `claude-haiku-4-5` for fact extraction
(`worker/user-facts.ts:258`) and its code prices it at $0.80 per million
input tokens and $4.00 per million output tokens
(`worker/index.ts:1326`). I recommend the same model: it writes
natural A1 to B1 German, it needs no new vendor, and at this size
the cost is not what matters.

| Item                              | Tokens | Cost at the repo's Haiku price |
|-----------------------------------|--------|--------------------------------|
| Input (system, 3 facts, numbers, 3 prior texts) | about 700 | $0.00056 |
| Output (the JSON)                 | about 120 | $0.00048 |
| **One nudge**                     |        | **about $0.0010** |

At 1,000 personalized sends a day that is about $1.04 a day. The token
counts are my estimate, not measured; U10 measures them and logs real
cost per send. Cheaper models would cut this by about 8 to 10 times
(for example Gemini Flash-Lite or GPT-4.1-nano at roughly $0.10 per
million input tokens, *unverified*, prices from memory), and I would
only look at them past about 50,000 personalized sends a month or if
German quality tests well. Whether they write natural A1 German is
*unverified*; the comparison is a U10 test, run on 30 fixed prompts,
before any switch.

The weekly study list needs no model: the list is SQL, and the
sentences around it are fixed templates.

### Fallback

When the call fails, times out (5 s), is refused by the spend cap, or
fails validation, the send uses a fixed template by type and rung:

- N2: *Hallo! Fünf Minuten Deutsch?* / *Du hast {n} Wörter zum
  Wiederholen.* (the second only when `n > 0`)
- N3 with a verified routine: *Hallo! Zeit für ein bisschen Deutsch?*
  The routine label is not used without the model; a template that
  inserts raw fact text would repeat the model's risk without its
  validator.
- N4: *Dein {n}-Tage-Streak wartet.*

A failed personalized call never delays or cancels the send.

## 5. Habit timing

### What it learns, and from what

A routine is a fact plus a recurring slot in the learner's week.
"Arabella at the dog park on Saturday around 10" needs two things:
the fact (`user_facts`: "has a dog named Arabella") and the times the
learner talks about it (`messages.created_at` of their own messages).

Detection, deterministic first (no model call), run weekly per
learner who has personal nudges allowed:

1. For each active fact, take its distinctive tokens: capitalised
   words and nouns of at least 4 characters that are not in a
   stoplist. For "has a dog named Arabella" that is *Arabella* and
   *dog* (and the German *Hund*, from a small lookup).
2. Scan the learner's user messages from the last 90 days for those
   tokens. Roughly 2,000 rows a learner at most; one indexed read per
   learner.
3. Convert each hit time to the learner's local time and bucket by
   weekday and half-hour.
4. A routine exists when the same fact has hits in the same weekday
   group and a window of plus or minus 90 minutes in at least **3
   different weeks of the last 8**, and the latest hit is within 6
   weeks.

Rows go in `user_routines` (fact id, weekday, window start and end,
weeks counted, last hit, status). The label shown to the learner is
the fact text, which is in the learner's own words as stored.

### How sure it must be

- Minimum 3 weeks of 8, as above. Two weeks is a coincidence.
- The nudge fires once per routine occurrence, at the window's median
  start, and only if the learner has not been active in the last 2
  hours.
- Two ignored habit nudges for one routine turn that routine off. The
  learner can also say "Nicht mehr fragen" (Don't ask again) from the
  notification detail, which sets the same state.
- A deleted fact deletes its routines at once.

The detector cannot tell "I am at the dog park now" from "Arabella is
sick today" if both fall in the slot. The model-free version accepts
that; the nudge text is a question, not a claim, and the two-ignored
rule limits the cost of a miss. If testing shows too many misses, U14
can add one cheap classification call over the matched messages.

### Time zone

There is no time-zone data today. The proposal:

- The client sends `Intl.DateTimeFormat().resolvedOptions().timeZone`
  with the first request of each session. The Worker stores it in
  `users.timezone` when it changes (U1).
- Until a time zone is known, a learner gets no push (push needs the
  app open once to register anyway) and gets email at the learner's
  median active hour in UTC, never within 3 hours of the quietest
  hours seen in `messages`. No habit nudges without a time zone.
- DST: the stored value is an IANA name, so a slot stays at local
  time across the change.

## 6. Consent and privacy

**Opt-in per channel, off until asked.** Push and email are separate
switches, both off for everyone at first (question 35). The app asks
once, after the learner's first completed quiz, with a plain sheet:
what will be sent, how often, and where to turn it off. A "no" is
remembered and not asked again for 60 days. Push also needs the iOS
system permission prompt, which the app triggers only after the
learner says yes to our sheet, so the system prompt is not spent on
a cold ask.

**Settings.** A "Reminders" section on the existing settings screen:

- Push on or off (hidden when the app build has no push plugin).
- Email on or off, showing the address it goes to.
- "Personal reminders" on or off. It is available only when
  `memories_enabled = 1`, and it links to the My Memories screen where
  the learner already sees and deletes facts
  (`client/IrisMyMemories.tsx`, `/api/memories`).
- Quiet hours, default 21:00 to 08:00 local, editable.
- "Pause for 2 weeks" and "Pause for 2 months".
- Every control is a form input of at least 16 px, icons are Lucide,
  and no emoji anywhere (originator rules). The screen needs 2 to 3
  mock options before it is built (unit U3).

**Email.** Every email carries a visible unsubscribe link and the
`List-Unsubscribe` and `List-Unsubscribe-Post` headers for one-click
unsubscribe. The link uses a signed token, so it works without logging
in. The templates are light, never hard-coded dark (the email include).
Unsubscribe takes effect at once; the sender never relies on a
10-day grace period.

**Quiet hours and caps.** No send inside quiet hours. At most one
push a day and one email every 3 days. No send within 2 hours of
activity. A send that quiet hours or a cap defers is dropped, not
queued for later in a burst.

**Personal nudges and surveillance.** A personal nudge can feel like
being watched when it knows something the learner does not remember
saying. These rules keep it to what they said:

- Only facts already stored from the learner's own messages, and
  only the topics on the allow-list (pets, hobbies, places, routines,
  food); family, health, money, romance, religion, politics and
  children are never used (question 36).
- The nudge shows the fact in the learner's own words. Its detail
  view, opened from the notification or the Reminders screen, reads
  "Because you told me: *has a dog named Arabella*", with a "Forget
  this" button that deletes the fact.
- Time and place are never inferred. The routine is built only from
  when the learner mentioned the fact, never from location or device
  data, and the push is phrased as a question.
- Turning off memories or deleting a fact stops its nudges at once.
- The lock-screen text is the same short message the learner sees in
  the app. A setting to show a neutral line ("Zeit für Deutsch?") on
  the lock screen is a later unit; until then the allow-list is the
  protection.

**Law.** All of this is *unverified*; I checked no statute text and a
lawyer should review before launch to learners in the EU.

- US marketing email (CAN-SPAM): honest sender and subject, a postal
  address in the message, and an opt-out honored within 10 business
  days. Whether a study reminder counts as "commercial" is not settled
  in my reading.
- Germany and the EU (ePrivacy and the German UWG, GDPR): marketing
  email generally needs prior consent, and double opt-in is the common
  practice. This is why question 35 recommends opt-in only. Iris
  already has verified emails (`users.email_verified_at`), so a second
  confirmation click may not be needed for the in-app opt-in; a lawyer
  decides.
- Apple App Store guideline on push (4.5.4): push may not be required
  to use the app, and promotional push needs an explicit in-app opt-in
  and an opt-out. This design is opt-in and keeps promotions out.

## 7. Plumbing gaps

### iOS push (iris-mobile)

| Gap | Detail | Whose move |
|-----|--------|------------|
| Plugin | Add `@capacitor/push-notifications` to `iris-mobile/package.json` and `npx cap sync`. | iris-worker (unit U11) |
| Entitlement | Add `aps-environment` to `App.entitlements`; it has only `associated-domains`. | iris-worker |
| App ID capability | Enable Push Notifications on the App ID `chat.askiris.app` in the Apple developer account, then re-create the provisioning profile. A stale profile from before the capability was added keeps failing the Codemagic build (lesson `lesson.codemagic-stale-profile-lacks-new-capability~a9d36d7a`). | **originator** |
| AppDelegate | Implement `didRegisterForRemoteNotificationsWithDeviceToken` and its failure twin to hand the token to Capacitor (`AppDelegate.swift` has neither). | iris-worker |
| APNs key | A `.p8` key, its key id and the team id. Three secrets with those names exist as of 2026-12-20; whether they are Iris's is *unverified* (question 39). | **originator** to confirm |
| Sender | A Worker module that signs an ES256 JWT with the key and POSTs to `api.push.apple.com`. APNs speaks HTTP/2 only; whether Workers' outbound `fetch` negotiates HTTP/2 with it is *unverified*. A spike (U12) settles it. If it fails, a relay (OneSignal, as cleanbook uses, or a small Node relay) is the fallback. | iris-worker |
| Token store | A `push_devices` table (user, token, platform, build, last seen), pruned on APNs 410. | iris-worker |
| Build | A new TestFlight build (Codemagic runs on push to main). Existing TestFlight builds lack the plugin; the settings screen hides push for them. | iris-worker, then **originator** installs |

### Web push

There is no service worker, no VAPID keypair and no subscription
table. Building it needs a service worker, a VAPID keypair (I can
generate one; it is a Worker secret), a `push_subscriptions` table and
a Web Push encryption routine that runs on Workers (the `web-push`
npm package does not; a WebCrypto-based library does, *unverified*).
On iOS, web push only works for a site added to the Home Screen
(*unverified*, iOS 16.4 and later). I would not build it: iOS learners
are served by the native app, and desktop learners by email. Revisit if
desktop web becomes a large share of returning learners.

### Email

| Gap | Detail |
|-----|--------|
| Templates | `EmailTemplate` is a fixed union of five; add `study-list`, `nudge`, `winback`, in `en` and `de`. |
| Headers | Add an optional `headers` map to `OutboundMessage` and pass it in the Mandrill payload (Mandrill's `message.headers`, *unverified* in detail) for `List-Unsubscribe`. |
| Engagement | Mandrill tracking is off. Use the `/n/<token>` redirect for taps and the in-app activity reads for engagement. |
| Isolation | A Mandrill subaccount and sender subdomain (question 38); DNS records are minted through the Cloudflare API (iris-worker charter). |
| Unsubscribe | A signed-token route that records the opt-out in `notif_prefs` and returns a plain confirmation page. |

### Per-user scheduling

The existing crons are global. Add one job on the 15-minute trigger
that selects learners with `nudge_state.next_due_at <= now` (indexed),
at most 200 per tick, and puts one message per learner on a new Queue,
`iris-nudges`, modeled on `iris-content-validator`
(`wrangler.toml:57`). The consumer takes one learner per invocation so
a slow model call cannot starve the others, composes the send, calls
the channel, writes `nudge_log` and advances `nudge_state`. A failure
for one learner is caught and logged for that learner only, the same
isolation `dispatchCronJob` gives crons
(`worker/cron-jobs.ts`).

Activity tracking: a `last_active_at` column on `users`, written at
most once per 10 minutes from the voice WebSocket connect and the
messages route, so "ignored" and "active in the last 2 hours" are a
column read.

### Needs the originator's hands

1. Enable Push Notifications on the App ID `chat.askiris.app`, then
   re-create the App Store provisioning profile in Apple developer.
2. Confirm which app the `apns.*` secrets are for (question 39).
3. A dedicated Anthropic API key for nudges, in its own workspace with
   a monthly spend limit, saved as the Worker secret
   `ANTHROPIC_NUDGE_API_KEY`. The existing `ANTHROPIC_API_KEY` is the
   chat key and fails the "own key" check. Spend-limit support per
   workspace is *unverified*; the daily cap in code is the backstop.
4. A Mandrill API key for the nudge subaccount, only if the existing
   key cannot create subaccounts (question 38).
5. Install each new TestFlight build on the test phone.

## 8. Pre-launch checks (wake.md Entry 0029)

Each launch is a weblab flag ramped from a pinned group (the
originator, the test accounts in `IRIS_E2E_USER_IDS`, entity grants) to
a share of opted-in users. Nothing ramps until all four checks pass
and the report states how each was verified. Launching also needs the
learner to have opted in, so the share applies to opted-in users only.

| Piece | Costs billed or capped | Own keys | Failure handled | Others unchanged |
|-------|------------------------|----------|-----------------|------------------|
| N1 weekly email | Send count capped by the Mandrill subaccount hourly quota and by the 200 per tick limit. No model call. | Mandrill nudge key or subaccount; sender subdomain. | Bounce or reject logged, ladder not advanced, one retry next tick. | Flag `nudge-email-weekly`; users outside it get no new mail and no settings section. |
| N2 daily push | Push is free; send count capped by one a day and the ladder. | Dedicated APNs key (question 39). | Token rejected (410): token deleted, email used if on, else logged. Send error: not counted as ignored. | Flag `nudge-push-daily`; old app builds show no toggle. |
| Personalized text (N2 to N6) | Daily LLM cap (question 37) and per-send cost row in `nudge_log`; cap reached means the fixed template, still sent. | `ANTHROPIC_NUDGE_API_KEY`, own workspace, spend limit. | 5 s timeout, parse or validator failure means the fixed template; never a missed send. | Sub-flag `nudge-personal`; off means templates only. |
| N3 habit | Same LLM cap; detector reads D1 only. | Same. | No routine, no send. A wrong routine is switched off after two ignored sends. | Flag `nudge-habit`; routines are computed only for users with the flag, personal reminders on and `memories_enabled`. |
| N4, N5 | Same as N2. | Same. | Same as N2. | Flags `nudge-streak`, `nudge-levelup`. |
| Unsubscribe route | None. | Signing secret `NUDGE_UNSUB_SECRET`, not shared with another product. | Bad or expired token: a plain page that offers to open settings. | The route exists for flagged mail only. |

Each type has its own flag so one can be killed without the others,
and each flag gets a monitor in `weblab_monitors` before it ramps:
unsubscribe or switch-off rate above 1% of sends, push failure rate
above 20%, or any user complaint report mentioning reminders.
Nothing here is billed to the learner; all costs are ours, so every
cost is capped instead.

## 9. Build units

Smallest and least risky first. Each is one deliverable that can be
accepted alone. **None has been sent or started.** A unit that needs
UI is mocked first (2 to 3 options) per the iris charter.

| Unit | Deliverable | Acceptance, in short | Needs |
|------|-------------|----------------------|-------|
| U1  | `users.timezone` and `users.last_active_at`; client sends the IANA zone, Worker stores it, activity writes throttled to 10 min | migration applies; test shows the zone stored and the write throttled | none |
| U2  | Pure ladder module `worker/nudge-ladder.ts` with the five rungs, ignored, reset, pause, and unit tests | tests cover each rung move, reset on activity, suppression not counted | none |
| U3  | `notif_prefs` table and `GET/PUT /api/notifications/prefs` (channels, personal, quiet hours, pause) | route tests incl. `memories_enabled = 0` blocks personal | none |
| U4  | Reminders settings UI behind flag `nudge-settings` (mocks first) | mock pick recorded; screen works; inputs 16 px; no emoji | mocks, U3 |
| U5  | Unsubscribe: signed-token route, `headers` on `OutboundMessage`, `List-Unsubscribe` headers, test with `TestTransport` | one-click POST and link GET both record the opt-out | U3 |
| U6  | `nudge_state` and `nudge_log` tables plus the engagement recorder (`/n/<token>` redirect, activity read, ignored sweep) | sweep marks engaged and ignored per the section 3 rules | U1, U2 |
| U7  | Study-list builder: SQL for due, missed and quest items; admin dry-run endpoint that renders and sends nothing | fixture test; dry-run output for a test account | none |
| U8  | Weekly study-list email template in `en` and `de` and an in-app deep link to a quiz of those words | renders in `TestTransport`; link opens the quiz | U7 |
| U9  | Nudge tick, `iris-nudges` queue and consumer, sending N1 to the pinned group only (flag `nudge-email-weekly`) | one real email to the originator's test account; log row written | U2, U3, U5, U6, U8 |
| U10 | Composer: Haiku call, validator, fallback, spend cap, dedicated key; dry-run endpoint; measures real tokens; German quality check on 30 fixed prompts against one cheaper model | validator rejects invented names in tests; cost per call recorded | `ANTHROPIC_NUDGE_API_KEY` |
| U11 | iris-mobile: push plugin, entitlement, AppDelegate hooks; web token registration to `push_devices`; hides toggle when plugin absent | TestFlight build registers a token for the test phone | App ID capability, question 39 |
| U12 | APNs sender spike: Worker to `api.push.apple.com` in sandbox; relay fallback if HTTP/2 fails | one push to the test phone | U11 |
| U13 | Daily push nudge (N2) through the tick, pinned group only (flag `nudge-push-daily`) | push arrives, tap recorded, ladder moves on ignore | U6, U10, U12 |
| U14 | Habit detector and `user_routines`, with an admin dry-run listing a test account's routines; sends nothing | routine found on seeded messages; none found below 3 weeks | U1 |
| U15 | Habit-timed push (N3), flag `nudge-habit`, pinned group only | fires inside the window, not outside; two ignored turn it off | U10, U13, U14 |
| U16 | Streak counter and N4, then N5 (separate units later) | counts days from `messages`, `quiz_attempts`, `xp_events` | U13 |

Order of work follows question 40: U1 to U10 are the email track,
U11 to U13 the push track, U14 and U15 the habit track. U7 can run
beside U1 to U6. I would not build N7, N8, or web push.

## 10. Decisions for the originator

The report to the originator poses these as numbered questions from
the question registry: 34 (ladder end), 35 (opt-in default), 36 (fact
allow-list), 37 (daily LLM cap), 38 (Mandrill isolation), 39 (APNs
secrets) and 40 (build order). The recommendation for each is the
first option in the registry.
