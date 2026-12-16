<!-- @scry.entry
id: design.iris-a1-grammar-lesson-drafts~b029bb6b
kind: design
status: active
weight: 0.85
tags:
  - "scope:iris"
  - "iris"
  - "topic:grammar"
  - "grammar"
  - "topic:a1"
  - "a1"
  - "topic:lessons"
  - "lessons"
  - "topic:review"
  - "review"
depends_on:
  - "design.iris-a1-german-grammar~3e1de513"
summary: >
  Drafted A1 German grammar lesson content for originator review:
  10 topics with explanation (plain English, <=4 sentences),
  2-3 bilingual examples (German + English side-by-side), and a
  voice transition line. Format matches §2 of the grammar design.
  Approved by the originator 2026-12-11 (all 10 topics as written);
  ready to load into D1 and publish. Also: iris grammar lesson draft, A1 grammar
  explanations, ten topics, Präsens, sein haben, gender articles,
  V2 word order, accusative, negation nicht kein, modal verbs,
  separable verbs, dative prepositions, Perfekt, originator review.
rationale: >
  Originator decision OQ-2 (2026-12-11): architect drafts all 10,
  originator reviews and corrects. This file is the draft artifact.
  It is kept separate from the design and from any migration so the
  originator can mark corrections before anything ships to D1.
applies: >
  reviewing A1 grammar lesson content, correcting lesson
  explanations, approving grammar lesson text before migration,
  checking iris grammar explanations
seeded_questions:
  - "What are the 10 drafted A1 grammar lesson explanations?"
  - "What examples does iris use for teaching Perfekt?"
  - "iris grammar lesson content draft"
  - "A1 german grammar explanations for review"
@scry.entry.end -->

# Iris A1 Grammar — Lesson Draft for Originator Review

**Status: APPROVED 2026-12-11 — not yet in D1.**

Originator, 2026-12-11, after reading all 10 topics on the
dashboard: "lessons draft looks good to me". No corrections. The
text below is the approved content to load verbatim.

This file holds the pre-authored content for all 10 A1 grammar
topics. Each entry follows the §2 format from the grammar design:
explanation (plain English, ≤4 sentences) + 2-3 paired examples
(German/English) + voice transition line.

German text for every example includes the English beside it.
The originator can mark corrections directly in this file.

---

## Topic 1 — Präsens: Regular Verbs

**Explanation**

German verbs change their ending depending on who is doing the
action. For regular verbs, remove the "-en" from the infinitive
(the dictionary form) and add the right ending. The endings are:
ich -e, du -st, er/sie/es -t, wir -en, ihr -t, sie/Sie -en.

**Examples**

| German                       | English                 |
|------------------------------|-------------------------|
| Ich gehe nach Hause.         | I go home.              |
| Er spielt Fußball.           | He plays soccer.        |
| Wir lernen Deutsch.          | We learn German.        |

**Voice transition**

"Jetzt üben wir. I'll give you some verb conjugation practice."

---

## Topic 2 — Präsens: sein and haben

**Explanation**

"Sein" (to be) and "haben" (to have) are the two most important
irregular verbs in German — they appear in almost every sentence.
Sein: ich bin, du bist, er/sie/es ist, wir sind, ihr seid,
sie/Sie sind. Haben: ich habe, du hast, er/sie/es hat, wir haben,
ihr habt, sie/Sie haben.

**Examples**

| German                       | English                 |
|------------------------------|-------------------------|
| Ich bin müde.                | I am tired.             |
| Sie hat eine Katze.          | She has a cat.          |
| Wir sind in Berlin.          | We are in Berlin.       |

**Voice transition**

"Jetzt üben wir. I'll give you some fill-in-the-blank sentences."

---

## Topic 3 — Gender and Articles (Nominative)

**Explanation**

Every German noun has a grammatical gender: masculine (der),
feminine (die), or neuter (das). The gender must be memorized with
the noun — it is not always predictable from the meaning. The
indefinite articles are ein (m), eine (f), ein (n). When a noun is
the subject of the sentence, use the nominative article.

**Examples**

| German                       | English                 |
|------------------------------|-------------------------|
| Der Mann ist groß.           | The man is tall.        |
| Eine Frau kauft Brot.        | A woman buys bread.     |
| Das Kind spielt.             | The child plays.        |

**Voice transition**

"Jetzt üben wir. I'll test you on articles."

---

## Topic 4 — V2 Word Order and Questions

Revised 2026-12-16 (migration `0089_v2_lesson_content.sql`) after the
originator's in-app feedback asking for V2 to be taught as a
structured lesson: adds the fronted object, the subject moving behind
the verb, and a preview of verb-final clauses. Rule checked against
https://en.wikipedia.org/wiki/V2_word_order (REFERENCES.md).

**Explanation**

In a German statement, the conjugated verb is always the second
element, whatever comes first. If you start with a time phrase or an
object, the verb stays second and the subject moves behind it: "Heute
gehe ich", never "Heute ich gehe". Questions with a question word
(wer, was, wo, wann, warum) also keep the verb second, but yes/no
questions put the verb first: "Gehst du mit?" Later you will meet
clauses after weil and dass, where the verb goes to the end instead.

**Examples** (verb bolded on the card)

| German                              | English                              |
|-------------------------------------|--------------------------------------|
| Heute **gehe** ich ins Kino.        | Today I am going to the cinema.      |
| Den Kaffee **trinke** ich ohne Milch. | I drink the coffee without milk.   |
| **Gehst** du mit?                   | Are you coming along?                |

**Practice items added** (`drills_json`, alongside v2_1 to v2_5)

- v2_6: "Den Kaffee ___ ich ohne Milch." (ich trinke / **trinke** /
  trinkt / trinken)
- v2_7: "Which sentence is correct? (Today I am drinking coffee in the
  café.)" (Heute bin ich trinke ... / Heute ich trinke ... / **Heute
  trinke ich Kaffee im Café.** / Heute trinke Kaffee ich ...)

**Voice transition**

"Jetzt üben wir. I'll give you some word-order practice."

---

## Topic 5 — Accusative Case

**Explanation**

When a noun is the direct object of a verb — the thing being acted
on — it is in the accusative case. For feminine and neuter nouns
the article does not change. For masculine nouns only: "der"
becomes "den" and "ein" becomes "einen". This is the most common
case change you will encounter.

**Examples**

| German                       | English                 |
|------------------------------|-------------------------|
| Ich sehe den Mann.           | I see the man.          |
| Sie kauft einen Apfel.       | She buys an apple.      |
| Er hat die Katze.            | He has the cat.         |

**Voice transition**

"Jetzt üben wir. I'll give you some article practice."

---

## Topic 6 — Negation: nicht and kein

**Explanation**

German has two ways to say "no" or "not". Use "nicht" to negate a
verb, an adjective, or a noun that already has a definite article.
Use "kein" (masculine/neuter) or "keine" (feminine and plural)
where you would have used "ein/eine" in the positive. Use "keinen"
for masculine nouns in accusative. The rule of thumb: if you would
say "ein/eine", replace it with kein/keine; otherwise use nicht.

**Examples**

| German                       | English                       |
|------------------------------|-------------------------------|
| Ich schlafe nicht.           | I am not sleeping.            |
| Ich habe keinen Hund.        | I don't have a dog.           |
| Das ist keine Schule.        | That is not a school.         |

**Voice transition**

"Jetzt üben wir. I'll give you some negation practice."

---

## Topic 7 — Modal Verbs

**Explanation**

Modal verbs express ability, necessity, or desire. The main A1
modals are können (can), müssen (must), and möchten (would like).
With a modal verb, the conjugated modal goes in position 2 and the
main verb in its infinitive form moves to the end of the sentence.
This two-verb pattern is called the verb bracket.

**Examples**

| German                              | English                               |
|-------------------------------------|---------------------------------------|
| Ich kann gut schwimmen.             | I can swim well.                      |
| Du musst jetzt schlafen.            | You must sleep now.                   |
| Er möchte einen Kaffee trinken.     | He would like to drink a coffee.      |

**Voice transition**

"Jetzt üben wir. I'll give you some modal verb practice."

---

## Topic 8 — Separable Verbs

**Explanation**

Some German verbs have a detachable prefix. In a present-tense
sentence, the prefix breaks off and moves to the end of the
sentence; the conjugated part stays in position 2. Common examples:
anrufen (to call), aufstehen (to get up), einkaufen (to shop),
mitkommen (to come along).

**Examples**

| German                       | English                     |
|------------------------------|-----------------------------|
| Ich rufe dich an.            | I will call you.            |
| Er steht um sieben auf.      | He gets up at seven.        |
| Wir kaufen heute ein.        | We are shopping today.      |

**Voice transition**

"Jetzt üben wir. I'll give you some word-order practice with
separable verbs."

---

## Topic 9 — Dative Prepositions

**Explanation**

Six common prepositions always require the dative case: mit
(with), bei (at/with), nach (after/to), aus (from/out of), von
(from/of), zu (to). After these prepositions, the articles change:
der → dem, die → der, das → dem, ein → einem, eine → einer. You do
not need the full dative table yet — just the forms that follow
these six fixed prepositions.

**Examples**

| German                           | English                          |
|----------------------------------|----------------------------------|
| Ich fahre mit dem Bus.           | I travel by bus.                 |
| Sie kommt aus der Schule.        | She is coming from school.       |
| Wir gehen zu dem Supermarkt.     | We are going to the supermarket. |

**Voice transition**

"Jetzt üben wir. I'll give you some article practice after dative
prepositions."

---

## Topic 10 — Perfekt (Past Tense)

**Explanation**

German uses the Perfekt tense to talk about past events in
conversation. It is built from two parts: a conjugated auxiliary
verb in position 2, and a past participle at the end of the
sentence. Most verbs use "haben" as the auxiliary; verbs of motion
or change of state (gehen, fahren, kommen) use "sein". Regular
past participles are formed as ge- + stem + -(e)t (e.g. gemacht,
gelernt). Many common verbs are irregular (e.g. gegessen, getrunken,
gesehen).

**Examples**

| German                            | English                           |
|-----------------------------------|-----------------------------------|
| Ich habe gegessen.                | I ate / I have eaten.             |
| Sie ist nach Hause gegangen.      | She went home.                    |
| Wir haben Deutsch gelernt.        | We learned German.                |

**Voice transition**

"Jetzt üben wir. I'll give you some Perfekt conjugation practice."

---

## Corrections

Leave notes here or reply to the originator inbox message.
Format: `Topic N: [correction]`. iris-worker will not receive
the build directive until this file is re-committed with
`status: active`.
