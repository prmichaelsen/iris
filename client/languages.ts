// ISO 639-3 codes accepted by ElevenLabs Scribe. Curated list of the most
// commonly studied / used languages. Scribe auto-detects when no code is
// passed; pass a specific code to constrain the transcription.

/**
 * Romanization metadata for non-Latin-script languages.
 * system: standard name of the romanization convention
 * example_native: short word in native script
 * example_roman: romanized form of that word
 */
export interface RomanizationInfo {
  system: string
  example_native: string
  example_roman: string
}

export interface Language {
  code: string  // ISO 639-3
  name: string  // Native name
  english: string  // English name
  /** Present for every language that uses a non-Latin script. */
  romanization?: RomanizationInfo
}

export const LANGUAGES: Language[] = [
  { code: 'eng', name: 'English', english: 'English' },
  { code: 'deu', name: 'Deutsch', english: 'German' },
  { code: 'fra', name: 'Français', english: 'French' },
  { code: 'spa', name: 'Español', english: 'Spanish' },
  { code: 'ita', name: 'Italiano', english: 'Italian' },
  { code: 'por', name: 'Português', english: 'Portuguese' },
  { code: 'nld', name: 'Nederlands', english: 'Dutch' },
  { code: 'pol', name: 'Polski', english: 'Polish' },
  { code: 'rus', name: 'Русский', english: 'Russian',
    romanization: { system: 'BGN/PCGN transliteration', example_native: 'Привет', example_roman: 'Privet' } },
  { code: 'ukr', name: 'Українська', english: 'Ukrainian',
    romanization: { system: 'BGN/PCGN transliteration', example_native: 'Привіт', example_roman: 'Pryvit' } },
  { code: 'ces', name: 'Čeština', english: 'Czech' },
  { code: 'slk', name: 'Slovenčina', english: 'Slovak' },
  { code: 'hun', name: 'Magyar', english: 'Hungarian' },
  { code: 'ron', name: 'Română', english: 'Romanian' },
  { code: 'bul', name: 'Български', english: 'Bulgarian',
    romanization: { system: 'BGN/PCGN transliteration', example_native: 'Здравей', example_roman: 'Zdravey' } },
  { code: 'hrv', name: 'Hrvatski', english: 'Croatian' },
  { code: 'srp', name: 'Српски', english: 'Serbian',
    romanization: { system: 'BGN/PCGN transliteration', example_native: 'Здраво', example_roman: 'Zdravo' } },
  { code: 'slv', name: 'Slovenščina', english: 'Slovenian' },
  { code: 'ell', name: 'Ελληνικά', english: 'Greek',
    romanization: { system: 'ISO 843 transliteration', example_native: 'Γεια σου', example_roman: 'Geia sou' } },
  { code: 'tur', name: 'Türkçe', english: 'Turkish' },
  { code: 'swe', name: 'Svenska', english: 'Swedish' },
  { code: 'dan', name: 'Dansk', english: 'Danish' },
  { code: 'nor', name: 'Norsk', english: 'Norwegian' },
  { code: 'fin', name: 'Suomi', english: 'Finnish' },
  { code: 'isl', name: 'Íslenska', english: 'Icelandic' },
  { code: 'cat', name: 'Català', english: 'Catalan' },
  { code: 'eus', name: 'Euskara', english: 'Basque' },
  { code: 'glg', name: 'Galego', english: 'Galician' },
  { code: 'cmn', name: '中文', english: 'Chinese (Mandarin)',
    romanization: { system: 'Pinyin', example_native: '你好', example_roman: 'Nǐ hǎo' } },
  { code: 'yue', name: '粵語', english: 'Chinese (Cantonese)',
    romanization: { system: 'Jyutping', example_native: '你好', example_roman: 'nei5 hou2' } },
  { code: 'jpn', name: '日本語', english: 'Japanese',
    romanization: { system: 'Hepburn romaji', example_native: '日本語', example_roman: 'nihongo' } },
  { code: 'kor', name: '한국어', english: 'Korean',
    romanization: { system: 'Revised Romanization', example_native: '안녕하세요', example_roman: 'annyeonghaseyo' } },
  { code: 'vie', name: 'Tiếng Việt', english: 'Vietnamese' },
  { code: 'tha', name: 'ไทย', english: 'Thai',
    romanization: { system: 'Royal Thai General System', example_native: 'สวัสดี', example_roman: 'sawatdi' } },
  { code: 'ind', name: 'Bahasa Indonesia', english: 'Indonesian' },
  { code: 'msa', name: 'Bahasa Melayu', english: 'Malay' },
  { code: 'fil', name: 'Filipino', english: 'Filipino' },
  { code: 'hin', name: 'हिन्दी', english: 'Hindi',
    romanization: { system: 'IAST / Hunterian', example_native: 'नमस्ते', example_roman: 'namaste' } },
  { code: 'urd', name: 'اردو', english: 'Urdu',
    romanization: { system: 'ALA-LC transliteration', example_native: 'السلام', example_roman: 'as-salām' } },
  { code: 'ben', name: 'বাংলা', english: 'Bengali',
    romanization: { system: 'ISO 15919', example_native: 'নমস্কার', example_roman: 'namaskār' } },
  { code: 'tam', name: 'தமிழ்', english: 'Tamil',
    romanization: { system: 'ISO 15919', example_native: 'வணக்கம்', example_roman: 'vaṇakkam' } },
  { code: 'tel', name: 'తెలుగు', english: 'Telugu',
    romanization: { system: 'ISO 15919', example_native: 'నమస్కారం', example_roman: 'namaskāram' } },
  { code: 'mal', name: 'മലയാളം', english: 'Malayalam',
    romanization: { system: 'ISO 15919', example_native: 'നമസ്കാരം', example_roman: 'namaskāram' } },
  { code: 'mar', name: 'मराठी', english: 'Marathi',
    romanization: { system: 'IAST / Hunterian', example_native: 'नमस्कार', example_roman: 'namaskār' } },
  { code: 'guj', name: 'ગુજરાતી', english: 'Gujarati',
    romanization: { system: 'ISO 15919', example_native: 'નમસ્કાર', example_roman: 'namaskār' } },
  { code: 'pan', name: 'ਪੰਜਾਬੀ', english: 'Punjabi',
    romanization: { system: 'ISO 15919', example_native: 'ਸਤਿ ਸ੍ਰੀ ਅਕਾਲ', example_roman: 'sat srī akāl' } },
  { code: 'ara', name: 'العربية', english: 'Arabic',
    romanization: { system: 'ALA-LC transliteration', example_native: 'مرحبا', example_roman: 'marḥaban' } },
  { code: 'heb', name: 'עברית', english: 'Hebrew',
    romanization: { system: 'SBL transliteration', example_native: 'שלום', example_roman: 'shalom' } },
  { code: 'fas', name: 'فارسی', english: 'Persian (Farsi)',
    romanization: { system: 'ALA-LC transliteration', example_native: 'سلام', example_roman: 'salām' } },
  { code: 'swa', name: 'Kiswahili', english: 'Swahili' },
  { code: 'amh', name: 'አማርኛ', english: 'Amharic',
    romanization: { system: 'ALA-LC transliteration', example_native: 'ሰላም', example_roman: 'salām' } },
  { code: 'afr', name: 'Afrikaans', english: 'Afrikaans' },
  { code: 'lat', name: 'Latina', english: 'Latin' },
]

const norm = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

export function searchLanguages(query: string, limit = 10): Language[] {
  const q = norm(query.trim())
  if (!q) return LANGUAGES.slice(0, limit)
  const scored: Array<{ lang: Language; score: number }> = []
  for (const lang of LANGUAGES) {
    const native = norm(lang.name)
    const en = norm(lang.english)
    const code = lang.code.toLowerCase()
    let score = -1
    if (native === q || en === q || code === q) score = 100
    else if (native.startsWith(q) || en.startsWith(q) || code.startsWith(q)) score = 50
    else if (native.includes(q) || en.includes(q)) score = 20
    if (score > 0) scored.push({ lang, score })
  }
  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, limit).map((s) => s.lang)
}

export function findLanguage(code: string): Language | null {
  return LANGUAGES.find((l) => l.code === code) ?? null
}
