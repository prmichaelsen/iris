<!-- @scry.entry
id: design.iris-goethe-a1-chapters-review~dd9bb532
kind: design
status: draft
weight: 0.8
tags:
  - "topic:iris"
  - "iris"
  - "topic:curriculum"
  - "curriculum"
  - "topic:vocabulary"
  - "vocabulary"
  - "scope:iris-worker"
  - "iris-worker"
summary: >
  Review document for Goethe A1 vocabulary chapters staged in the iris D1
  lessons table (is_published=0). 678 A1 words assigned to 16 chapters: 2
  Wortgruppen (Zahlen, Farben — sparse), 14 Themen including Personalien,
  Familie, Essen und Trinken, Reisen, Kommunikation, Alltag catch-all (344
  words). Assignment was done from training knowledge; flagged for
  originator verification against official Goethe A1 PDF. Known
  misclassifications listed. Approval step: flip is_published=1 to
  publish. Also: goethe themen, goethe wortgruppen, vocab chapters,
  lessons table, is_published flag, curriculum review, A1 chapters.
rationale: >
  Required by the vocab-chapters directive before any lessons are visible
  to users. The originator reviews this document, corrects misclassifications,
  and runs the publish SQL. Without this, the chapter data is permanently
  staged (is_published=0) and never surfaces.
applies: >
  reviewing A1 vocabulary chapter assignments, approving goethe A1 lessons,
  deciding which words belong in which theme, publishing vocabulary chapters
seeded_questions:
  - "What are the Goethe A1 Themen chapters?"
  - "How were A1 words assigned to Themen?"
  - "Which words are misclassified in the vocabulary chapters?"
  - "How do I publish the staged vocabulary chapters?"
  - "goethe A1 themen word assignments review"
  - "iris vocabulary chapters approval"
@scry.entry.end -->

# Goethe A1 Vocabulary Chapters — Review

**Status:** Staged (is_published=0). Awaiting originator approval.
**Level:** A1 — 678 vocab items total across 16 chapters

## How this was generated

The Themen were defined from training knowledge of the Goethe Institut A1
curriculum (Zertifikat A1 / Start Deutsch 1). Word assignments were made
by keyword matching against each word's German lemma and English gloss.

**Flagged for verification:** The originator should cross-check the Themen
list against the official Goethe Institut A1 word list PDF, as the
assignment was done from training knowledge without direct PDF access.

The two Wortgruppen that the official list typically includes
(Zahlen/numbers, Wochentage/days of the week, Monate/months) are
under-represented because those words are not in the current
`vocab_items` table. 'Nummer' is the only number-adjacent word present.
This is a known gap.

## Chapters and word counts

| # | Chapter                | Type       | Words |
|---|------------------------|------------|-------|
|  1 | Zahlen                | Wortgruppe |     1 |
|  4 | Farben                | Wortgruppe |     1 |
|  5 | Personalien           | Thema      |    23 |
|  6 | Familie               | Thema      |    30 |
|  7 | Wohnen                | Thema      |    31 |
|  8 | Essen und Trinken     | Thema      |    50 |
|  9 | Kleidung              | Thema      |     9 |
| 10 | Gesundheit und Körper | Thema      |    23 |
| 11 | Reisen und Verkehr    | Thema      |    49 |
| 12 | Kommunikation         | Thema      |    25 |
| 13 | Einkaufen             | Thema      |    17 |
| 14 | Arbeit und Beruf      | Thema      |    16 |
| 15 | Bildung und Sprache   | Thema      |    34 |
| 16 | Freizeit              | Thema      |    17 |
| 18 | Alltag                | Thema      |   344 |
| 19 | Natur und Wetter      | Thema      |     8 |

**Total: 678 words across 16 chapters**

## Per-chapter detail (10 sample words each)

### Zahlen (Wortgruppe, 1 word)

`Nummer` (number)

### Farben (Wortgruppe, 1 word)

`Farbe` (color)

### Personalien (23 words)

`(sich) anmelden` (to register), `Adresse` (address), `Alter` (age),
`Anmeldung` (registration), `Anrede` (form of address), `Ausweis`
(passport), `Dame` (lady), `Datum` (date), `Familienname` (surname),
`Familienstand` (marital status)... and 13 more.

### Familie (30 words)

`Baby` (baby), `Bruder` (brother), `Ehefrau/Ehemann` (wife/husband),
`Eltern` (parents), `Erwachsene` (adult), `Familie` (family), `Freund`
(friend), `Geschwister` (siblings), `Großeltern` (grandparents),
`Großmutter` (grandmother)... and 20 more.

### Wohnen (31 words)

`Apartment` (apartment), `Aufzug` (elevator), `Ausgang` (exit),
`Bad` (bathroom), `Balkon` (balcony), `Bett` (bed), `Eingang`
(entrance), `Garten` (garden), `Haus` (house), `Herd` (stove)...
and 21 more.

### Essen und Trinken (50 words)

`Apfel` (apple), `Appetit` (appetite), `Banane` (banana), `Bier`
(beer), `Birne` (pear), `Brot` (bread), `Brötchen` (roll), `Butter`
(butter), `Bäckerei` (bakery), `Café` (café)... and 40 more.

### Kleidung (9 words)

`(sich) anziehen` (to get dressed), `(sich) ausziehen` (to undress),
`Größe` (size), `Jacke` (jacket), `Kleidung` (clothing), `Koffer`
(suitcase — MISCLASSIFIED, see below), `Schuh` (shoe),
`was` (what — MISCLASSIFIED), `was für ein` (what kind of —
MISCLASSIFIED)

### Gesundheit und Körper (23 words)

`Arm` (arm), `Arzt` (doctor), `Auge` (eye), `Bauch` (belly),
`Bein` (leg), `Doktor` (doctor), `Dorf` (village — MISCLASSIFIED),
`Fieber` (fever), `Fuß` (foot), `Fußball` (football — might
belong in Freizeit)... and 13 more.

### Reisen und Verkehr (49 words)

`(Kredit)-Karte` (credit card — might belong in Einkaufen),
`Abfahrt` (departure), `Abflug` (takeoff), `Ankunft` (arrival),
`Anschluss` (connection), `Ausflug` (excursion), `Ausland` (abroad),
`Ausländer` (foreigner), `Auto` (car), `Autobahn` (motorway)...
and 39 more.

### Kommunikation (25 words)

`Absender` (sender), `Anruf` (phone call), `Anrufbeantworter`
(answering machine), `Ansage` (announcement), `Anzeige`
(advertisement), `Brief` (letter), `Briefmarke` (stamp), `CD` (CD),
`Computer` (computer), `Drucker` (printer)... and 15 more.

### Einkaufen (17 words)

`Angebot` (offer), `Automat` (vending machine), `Geld` (money),
`Kasse` (cash register), `Kiosk` (kiosk), `Kunde` (customer), `Laden`
(shop), `Verkäufer` (salesman), `bezahlen` (to pay)... and 8 more.

### Arbeit und Beruf (16 words)

`Arbeit` (work), `Arbeitsplatz` (workplace), `Beamte` (official),
`Beruf` (profession), `Chef` (boss), `Firma` (company), `Job` (job),
`Kollege` (colleague), `Praktikum` (internship), `Stelle` (position)...
and 6 more.

### Bildung und Sprache (34 words)

`Antwort` (answer), `Beispiel` (example), `Bleistift` (pencil),
`Buch` (book), `Buchstabe` (letter of alphabet), `Ergebnis` (result),
`Frage` (question), `Hausaufgabe` (homework), `Kindergarten`
(kindergarten), `Klasse` (class)... and 24 more.

### Freizeit (17 words)

`Bild` (picture), `Disco` (disco), `Film` (film), `Foto` (photo),
`Freizeit` (leisure), `Hobby` (hobby), `Kino` (cinema), `Party`
(party), `Schwimmbad` (swimming pool), `Sport` (sport)... and 7 more.

### Alltag (344 words)

`(sich) duschen` (to shower), `(sich) freuen` (to be glad),
`(sich) treffen` (to meet), `(sich) vorstellen` (to introduce),
`(sich) waschen` (to wash), `Achtung` (attention), `Anfang`
(beginning)... and 337 more.

### Natur und Wetter (8 words)

`Baum` (tree), `Blume` (flower), `Grad Celsius` (degree), `Regen`
(rain), `Sonne` (sun), `Wetter` (weather), `Wind` (wind),
`regnen` (to rain)

## Alltag catch-all analysis

The 'Alltag' chapter holds 344 words that did not match any specific
theme. The majority are function words, common adjectives/adverbs, and
general-purpose verbs:

- Function words: ich, du, er, sie, wir, für, von, in, an, bei, nach,
  mit, zu, und, oder, aber, denn, kein, all, euer, unser, welch...
- Common adjectives/adverbs: gut, schlecht, schnell, langsam, groß,
  klein, alt, neu, teuer, früh, spät, immer, nie, oft, manchmal...
- General verbs: gehen, kommen, haben, sein, machen, sagen, sehen,
  hören, bleiben, bringen, finden, stehen, legen, laufen, wissen...

These 344 words form the grammatical and functional backbone of A1
German — they appear in every context and resist thematic assignment.

## Known misclassifications to fix before publishing

| Word          | Current       | Should be            |
|---------------|---------------|----------------------|
| Koffer        | Kleidung      | Reisen und Verkehr   |
| Einzelzimmer  | Familie       | Reisen und Verkehr   |
| Dorf          | Gesundheit    | Alltag               |
| (Kredit)-Karte| Reisen        | Einkaufen            |
| was           | Kleidung      | Alltag               |
| was für ein   | Kleidung      | Alltag               |
| Fußball       | Gesundheit    | Freizeit             |
| Dusche        | Wohnen        | Wohnen (acceptable)  |

The Wortgruppen for Zahlen/Wochentage/Monate are nearly empty — those
vocabulary items are not in the current `vocab_items` table. If the
chapters are to be useful for structured number/time learning, those
items need to be seeded separately.

## Approval

Once the misclassifications above look acceptable (or have been
corrected via direct D1 `UPDATE`), publish with:

```sql
UPDATE lessons SET is_published = 1 WHERE source = 'goethe-a1';
```

Or fix individual misclassifications first with targeted updates to
`lesson_vocab`, then publish.

**To move a word from one chapter to another:**

```sql
-- Remove from wrong chapter:
DELETE FROM lesson_vocab
WHERE vocab_item_id = <vocab_id>
  AND lesson_id = (SELECT id FROM lessons
                   WHERE source='goethe-a1' AND theme='<wrong-theme>');

-- Add to correct chapter (pick next position):
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
SELECT id, <vocab_id>, (
  SELECT COALESCE(MAX(position),0)+1 FROM lesson_vocab lv2
  WHERE lv2.lesson_id = l.id
)
FROM lessons l WHERE source='goethe-a1' AND theme='<correct-theme>';
```
