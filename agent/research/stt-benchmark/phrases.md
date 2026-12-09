<!-- @scry.entry
id: research.iris-stt-benchmark-phrases~dd59d80b
kind: research
summary: >
  Ground-truth phrase script for the iris speech-to-text benchmark on the
  originator's real voice (a German learner). There are 30 numbered
  phrases covering:
  - near-homophones (Bäcker/Becker, wäre, seit/seid);
  - umlauts;
  - ch, r and z sounds;
  - bakery quest lines;
  - numbers;
  - compound words;
  - learner hesitations and self-corrections;
  - English/German code-switching;
  - English-only requests;
  - commands to Iris.

  The originator records them in one take, saying each number first.
  iris-worker splits the take into clips and scores Scribe batch and
  realtime plus 2–3 alternative STT providers on word error rate and
  cost per minute.
  Also: STT benchmark, speech recognition benchmark, ElevenLabs Scribe
  accuracy, learner accent German, Bäcker Becker, code-switching
  transcription, WER, word error rate, ground truth transcript, voice
  clips, recording script.
status: active
weight: 0.6
tags: ["topic:iris", "iris", "topic:stt", "stt", "topic:benchmark", "benchmark", "scope:askiris", "askiris"]
rationale: >
  Scribe mis-transcribes the originator's learner German (Becker for
  Bäcker, "mente" for "meinte"). Choosing or tuning an STT provider
  needs real learner audio with known transcripts, and iris keeps no
  user audio, so the originator records this fixed script.
applies: >
  running the iris STT benchmark, comparing speech-to-text providers,
  scoring transcripts against ground truth, adding phrases to the
  benchmark set
seeded_questions:
  - "What phrases are in the iris STT benchmark?"
  - "How was the originator's voice recorded for STT testing?"
  - "iris speech to text benchmark ground truth"
  - "Bäcker Becker transcription test"
@scry.entry.end -->

# Iris STT benchmark: recording script

## How to record

- **App:** iPhone Voice Memos, all 30 phrases in one take.
- **Numbers:** say the number first ("eins", or "one"), pause, then the
  phrase.
- **Delivery:** speak as you normally talk to Iris. Don't
  over-enunciate, and keep any hesitations that happen naturally. The
  benchmark measures your real speech, not studio German.
- **Room:** a quiet room is fine. An optional second take of phrases
  1–5 and 22–26 somewhere noisier (kitchen, street) adds a useful
  contrast.
- **Delivery to control:** attach the recording to the chat with the
  control session.

The text below is the ground truth: each clip is scored against it.
Phrase 22 is written the way it's meant to be said, with the hesitation
included.

## Near-homophones (spelling only from context)

1. Ich möchte zum Bäcker gehen.
2. Mein Nachbar heißt Herr Becker.
3. Ich meinte den Bäcker, nicht Boris Becker.
4. Wäre es möglich, morgen zu kommen?
5. Seit wann seid ihr hier?

## Umlauts

6. Die Brötchen sind schön warm.
7. Ich würde gern über die Brücke gehen.
8. Können Sie das bitte wiederholen?
9. Fünf Äpfel und zwei Möhren, bitte.

## ch, r and z

10. Ich spreche ein bisschen Deutsch.
11. Das Mädchen lacht laut.
12. Zwölf Spatzen sitzen auf dem Zaun.
13. Ich brauche noch Zucker für den Kuchen.

## Bakery quest

14. Drei Berliner und fünf Apfeltaschen, bitte.
15. Was kostet ein Roggenbrot?
16. Haben Sie auch Laugenbrezeln?
17. Das macht acht Euro fünfzig.

## Numbers and dates

18. Am dreiundzwanzigsten Dezember fahre ich nach Wien.
19. Ich bin neunundneunzig Kilometer gefahren.

## Compound words

20. Die Straßenbahnhaltestelle ist gleich um die Ecke.
21. Ich habe morgen einen Termin beim Zahnarzt.

## Learner hesitations

22. Äh, ich mein... ich meinte, ich habe gestern gearbeitet.
23. Ich bin... wie sagt man... müde.

## Code-switching

24. Ich weiß nicht, how do you say "remember" auf Deutsch?
25. Can you explain the difference between der, die und das?
26. Ich habe einen Hund, he's called Max.

## English only

27. Let's just chat in English for a minute.
28. Can you quiz me on the words from today?

## Commands to Iris

29. Kannst du bitte langsamer sprechen?
30. Füge das Wort "erinnern" zu meiner Liste hinzu.
