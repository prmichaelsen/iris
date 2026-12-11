/**
 * German pronunciation fix list for Iris.
 *
 * Sources (all accessed 2026-12-11):
 *   UBC eNunciate German — https://blogs.ubc.ca/germanpronunciation/
 *   UT Austin Deutsch im Blick ch.2–4 — https://coerll.utexas.edu/dib/
 *   Christian Lehmann course site — https://christianlehmann.eu/ling/
 *   Kristin Kopf / Sprachlog — https://www.sprachlog.de/?p=1902
 *   Wikipedia Standard German phonology — https://en.wikipedia.org/wiki/Standard_German_phonology
 *   Wikipedia German orthography — https://en.wikipedia.org/wiki/German_orthography
 *   Stanford German pronunciation guide (jrb) — https://web.stanford.edu/~jrb/reference/german.html
 *   Open University OpenLearn Getting started with German 1 — https://www.open.edu/openlearn/
 *
 * Rules:
 * - Never flag "probably harmless" standard variants:
 *     trilled r, -ig as [ɪk], -en without schwa, no glottal stop, final devoicing
 * - For vowel/r errors (ö, ü, r, vowel length): show as listen-and-compare,
 *   never assert Azure detected a specific vowel error.
 * - Only confident consonant fixes (z, w, v, sp/st, ch) can be stated directly.
 * - Fix text is shown verbatim — do not rephrase.
 *
 * Keyed by sound ID (used in hint derivation logic).
 * `reliable`: true when Azure de-DE catches this error reliably (consonants).
 */

export interface SoundFix {
  id: string
  /** Short label for the sound used in hint headers. */
  label: string
  /** Verbatim fix instruction shown in the hint. */
  fix: string
  /** Sub-label shown below the fix (sans font, smaller). */
  sub?: string
  /** Grapheme patterns that map to this sound (checked against reference_text). */
  graphemes: string[]
  /** If false: show as listen-and-compare, never claim Azure confirmed the error. */
  reliable: boolean
}

export const SOUND_FIXES: SoundFix[] = [
  // ---- Reliably detected by Azure ----
  {
    id: 'z-ts',
    label: 'German z',
    fix: 'German z is always "ts", like the end of English "cats", including at the start of a word: Zeit is "tsehn".',
    sub: 'Never say it like English "z" in "zoo".',
    graphemes: ['z', 'tz'],
    reliable: true,
  },
  {
    id: 'w-v',
    label: 'German w',
    fix: 'German w is English "v": touch your upper teeth to your lower lip and buzz.',
    sub: 'Do not round your lips — it is not English "w".',
    graphemes: ['w'],
    reliable: true,
  },
  {
    id: 'v-f',
    label: 'German v',
    fix: 'In most native German words, v sounds like f: Vater is "Fahter".',
    sub: 'In borrowed words like Vase or Universität, v sounds like English v.',
    graphemes: ['v'],
    reliable: true,
  },
  {
    id: 'sp-shp',
    label: 'sp / st at start',
    fix: 'At the start of a word or word stem, s before p or t is said "sh": Straße is "SHTRAH-suh".',
    sub: 'Inside a word (Fenster, Wurst) it stays s.',
    graphemes: ['sp', 'st'],
    reliable: true,
  },
  {
    id: 'ich-laut',
    label: 'ch (soft — ich-Laut)',
    fix: 'Whisper the "h" at the start of "huge" and stretch it into a long hiss. The middle of your tongue arches up toward the hard roof of your mouth, tip behind your lower teeth.',
    sub: 'Used after e, i, ä, ö, ü, ei, eu/äu, consonants, and always in -chen.',
    graphemes: ['ch'],
    reliable: true,
  },
  {
    id: 'ach-laut',
    label: 'ch (hard — ach-Laut)',
    fix: 'Start to say "k", but do not let the back of your tongue touch the roof. Let air scrape through the narrow gap — like "ch" in Scottish "loch".',
    sub: 'Used only after a, o, u, and au.',
    graphemes: ['ch'],
    reliable: true,
  },

  // ---- Unreliable in Azure — show as listen-and-compare ----
  {
    id: 'long-oe',
    label: 'ö (long)',
    fix: 'Say the German long e in See and hold it. Keep your tongue exactly there and round your lips as if for "o".',
    sub: 'Contrast: schon / schön. Listen: tap the play button and repeat.',
    graphemes: ['ö', 'oe'],
    reliable: false,
  },
  {
    id: 'short-oe',
    label: 'ö (short)',
    fix: 'Say the short e in "bet", then round your lips without moving your tongue. Keep it short.',
    sub: 'Contrast: Ofen / Öfen.',
    graphemes: ['ö', 'oe'],
    reliable: false,
  },
  {
    id: 'long-ue',
    label: 'ü (long)',
    fix: 'Say "ee" as in "see" and hold it. Keep your tongue where it is and push your lips into a tight round "oo" shape.',
    sub: 'Contrast: Tier / Tür. Listen and compare.',
    graphemes: ['ü', 'ue'],
    reliable: false,
  },
  {
    id: 'short-ue',
    label: 'ü (short)',
    fix: 'Say the short i in "bit", then round your lips without moving your tongue. Keep it short.',
    sub: 'Contrast: Mutter / Mütter.',
    graphemes: ['ü', 'ue'],
    reliable: false,
  },
  {
    id: 'vowel-length',
    label: 'Vowel length',
    fix: 'Long vowels are held longer and steady, with no glide at the end. Short vowels are quick and relaxed.',
    sub: 'Contrast: Staat / Stadt, Miete / Mitte. Listen and compare.',
    graphemes: ['aa', 'ee', 'oo', 'ie', 'ß'],
    reliable: false,
  },
  {
    id: 'ei-ie',
    label: 'ei vs ie',
    fix: 'Say the second letter\'s name in English. ei sounds like the letter "I" (mein = "mine"). ie sounds like the letter "E" (sie = "zee").',
    sub: 'Contrast: Wien / Wein, Lied / Leid.',
    graphemes: ['ei', 'ie'],
    reliable: false,
  },
  {
    id: 'eu-aeue',
    label: 'eu / äu',
    fix: 'eu and äu sound close to "oy" in "boy". Start with an open o and finish with rounded lips.',
    sub: 'Euro is "OY-roh". Contrast: Haus / Häuser.',
    graphemes: ['eu', 'äu', 'au'],
    reliable: false,
  },
  {
    id: 'german-r',
    label: 'German r',
    fix: 'Rest your tongue tip behind your lower front teeth and raise the back of your tongue toward the back of the roof. Make a soft voiced scrape there — a gentle gargle. Do not curl the tongue tip.',
    sub: 'After a vowel, r often becomes a soft "uh": Uhr sounds like "oo-uh".',
    graphemes: ['r'],
    reliable: false,
  },
]

/** Look up the best fix entry for a given grapheme and position context.
 *  Returns null if no entry matches or the sound is harmless. */
export function findFix(
  grapheme: string,
  referenceText: string,
  syllableOrWord: string,
): SoundFix | null {
  const g = syllableOrWord.toLowerCase()
  const ref = referenceText.toLowerCase()

  // ch disambiguation: ich-Laut vs ach-Laut based on preceding vowel
  if (g.includes('ch')) {
    // Find ch position in syllable, check the preceding vowel
    const idx = g.indexOf('ch')
    const preceding = idx > 0 ? g[idx - 1] : ''
    if ('aou'.includes(preceding)) {
      return SOUND_FIXES.find((f) => f.id === 'ach-laut') ?? null
    }
    return SOUND_FIXES.find((f) => f.id === 'ich-laut') ?? null
  }

  for (const fix of SOUND_FIXES) {
    if (fix.graphemes.some((pattern) => g.includes(pattern))) {
      // Skip harmless variants
      if (fix.id === 'v-f' && !['vater', 'vier', 'viel', 'von', 'vogel'].some((w) => ref.includes(w))) {
        // Only show v→f tip for native German words; skip for borrowed words
        continue
      }
      return fix
    }
  }
  return null
}
