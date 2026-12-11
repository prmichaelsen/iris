#!/usr/bin/env tsx
/**
 * kaikki-import.ts
 *
 * Downloads the kaikki.org dewiktionary German extract, converts German
 * verb and noun entries to the WordForms format, and writes a SQL seed
 * file for word_forms_wikt.
 *
 * Data source: https://kaikki.org/dewiktionary/raw-wiktextract-data.jsonl.gz
 * License:     CC BY-SA 4.0 — Wiktionary contributors via kaikki.org
 *
 * Usage:
 *   cd /home/prmichaelsen/.acp/projects/iris
 *   npx tsx scripts/kaikki-import.ts
 *
 * Output:
 *   migrations/0045_kaikki_seed.sql  — apply with:
 *     wrangler d1 execute iris --file=migrations/0045_kaikki_seed.sql --remote
 *   scripts/kaikki-coverage.json     — coverage report
 */

import { createWriteStream, readFileSync, writeFileSync } from 'node:fs'
import { createGunzip } from 'node:zlib'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { join } from 'node:path'

// ---- Types ----

interface KaikkiForm {
  form: string
  tags: string[]
  pronouns?: string[]
}

interface KaikkiEntry {
  word: string
  pos: string
  lang_code: string
  tags?: string[]
  forms?: KaikkiForm[]
}

interface WordFormRow {
  label: string
  form: string  // may start with * or **...** per convention
}

interface WordFormTab {
  name: string
  rows: WordFormRow[]
  tip: string
}

interface WordFormTag {
  text: string
  warn: boolean
}

interface WordForms {
  pos: 'verb' | 'noun' | 'adj'
  tabs: WordFormTab[]
  tags: WordFormTag[]
}

// ---- German article declension ----

const ARTICLE: Record<string, Record<string, Record<string, string>>> = {
  masculine: {
    singular: { nominative: 'der', genitive: 'des', dative: 'dem', accusative: 'den' },
    plural:   { nominative: 'die', genitive: 'der', dative:  'den', accusative: 'die' },
  },
  feminine: {
    singular: { nominative: 'die', genitive: 'der', dative: 'der', accusative: 'die' },
    plural:   { nominative: 'die', genitive: 'der', dative: 'den', accusative: 'die' },
  },
  neuter: {
    singular: { nominative: 'das', genitive: 'des', dative: 'dem', accusative: 'das' },
    plural:   { nominative: 'die', genitive: 'der', dative: 'den', accusative: 'die' },
  },
}

// ---- Verb tab mapping ----

const PRONOUN_LABELS: Record<string, string> = {
  'ich':             'ich',
  'du':              'du',
  'er':              'er / sie / es',
  'sie':             'er / sie / es',
  'es':              'er / sie / es',
  'er,sie,es':       'er / sie / es',
  'wir':             'wir',
  'ihr':             'ihr',
  'sie/Sie':         'sie / Sie',
}

function pronounsToLabel(pronouns: string[]): string | null {
  if (!pronouns || pronouns.length === 0) return null
  const key = pronouns[0].toLowerCase()
  if (key === 'ich') return 'ich'
  if (key === 'du') return 'du'
  if (key === 'er' || key === 'sie' || key === 'es') return 'er / sie / es'
  if (key === 'wir') return 'wir'
  if (key === 'ihr') return 'ihr'
  return 'sie / Sie'
}

const PERSON_ORDER = ['ich', 'du', 'er / sie / es', 'wir', 'ihr', 'sie / Sie']

// ---- Verb conversion ----

function convertVerb(entry: KaikkiEntry): WordForms | null {
  const forms = entry.forms ?? []
  const isStrong = (entry.tags ?? []).some(t =>
    t === 'strong' || t === 'irregular' || t === 'mixed'
  )

  // Group by tab
  const presentRows: WordFormRow[] = []
  const pastRows: WordFormRow[] = []
  const perfectRows: WordFormRow[] = []
  let participleII = ''
  let auxiliary = ''

  for (const f of forms) {
    const tags = f.tags ?? []
    const pronouns = f.pronouns ?? []

    // Present tense (indicative)
    if (tags.includes('present') && !tags.includes('subjunctive') && !tags.includes('auxiliary') && !tags.includes('passive') && pronouns.length > 0) {
      const label = pronounsToLabel(pronouns)
      if (label) {
        // Mark irregular stem-vowel change forms with *
        const form = isStrong && label !== 'ich' && label !== 'wir' && label !== 'ihr'
          ? `*${f.form}`
          : f.form
        // Check for stem change: if du/er form stem differs from infinitive stem
        // Simple detection: a → ä, e → i/ie, au → äu vowel shifts
        const baseForm = isStrong ? markedIfStemChange(entry.word, f.form, label) : f.form
        // Don't add duplicates
        if (!presentRows.some(r => r.label === label)) {
          presentRows.push({ label, form: baseForm })
        }
      }
    }

    // Simple past (Präteritum) — first-person singular for each verb
    if (tags.includes('past') && !tags.includes('subjunctive') && !tags.includes('auxiliary') && !tags.includes('passive') && pronouns.length > 0) {
      const label = pronounsToLabel(pronouns)
      if (label) {
        // Simple past forms are always marked irregular for strong verbs
        const form = isStrong ? `*${f.form}` : f.form
        if (!pastRows.some(r => r.label === label)) {
          pastRows.push({ label, form })
        }
      }
    }

    // Partizip II
    if (tags.includes('participle-2') || tags.includes('past-participle')) {
      participleII = f.form
    }

    // Auxiliary (haben/sein)
    if (tags.includes('auxiliary') && tags.includes('perfect')) {
      if (!auxiliary) auxiliary = f.form
      else if (!auxiliary.includes(f.form)) auxiliary += ' / ' + f.form
    }
  }

  if (participleII) {
    const auxDisplay = auxiliary || 'haben'
    perfectRows.push({ label: 'Partizip II', form: `**${auxDisplay}** ${participleII}` })
  }

  const sortedPresent = PERSON_ORDER
    .map(label => presentRows.find(r => r.label === label))
    .filter(Boolean) as WordFormRow[]

  const sortedPast = PERSON_ORDER
    .map(label => pastRows.find(r => r.label === label))
    .filter(Boolean) as WordFormRow[]

  if (sortedPresent.length === 0 && sortedPast.length === 0 && perfectRows.length === 0) {
    return null
  }

  const tabs: WordFormTab[] = []

  if (sortedPresent.length > 0) {
    const tip = isStrong
      ? 'Highlighted: forms that don\'t follow the regular pattern.'
      : ''
    tabs.push({ name: 'Present', rows: sortedPresent, tip })
  }

  if (sortedPast.length > 0) {
    const tip = isStrong
      ? 'Highlighted: strong verb — simple past uses a different stem.'
      : ''
    tabs.push({ name: 'Simple past', rows: sortedPast, tip })
  }

  if (perfectRows.length > 0) {
    const auxText = auxiliary && auxiliary.includes(' / ') ? auxiliary : (auxiliary || 'haben')
    tabs.push({
      name: 'Perfect',
      rows: perfectRows,
      tip: `Uses <b>${auxText}</b> as the auxiliary.`,
    })
  }

  const entryTags: WordFormTag[] = []
  if (isStrong) entryTags.push({ text: 'strong verb', warn: true })
  if (auxiliary === 'sein') entryTags.push({ text: 'Perfect with sein', warn: false })
  else if (auxiliary === 'haben / sein' || auxiliary === 'sein / haben') {
    entryTags.push({ text: 'Perfect with haben or sein', warn: false })
  }
  entryTags.push({ text: 'verb', warn: false })

  return { pos: 'verb', tabs, tags: entryTags }
}

/** Mark a verb form with * if its stem vowel differs from the infinitive. */
function markedIfStemChange(infinitive: string, form: string, label: string): string {
  if (label !== 'du' && label !== 'er / sie / es') return form
  // Simple vowel-change detection: compare first vowel cluster
  const infStem = infinitive.replace(/en$/, '')
  const stemVowels = infStem.match(/[aeiouäöüAEIOUÄÖÜ]+/)
  const formVowels = form.match(/[aeiouäöüAEIOUÄÖÜ]+/)
  if (!stemVowels || !formVowels) return form
  if (stemVowels[0].toLowerCase() !== formVowels[0].toLowerCase()) {
    return `*${form}`
  }
  return form
}

// ---- Noun conversion ----

function convertNoun(entry: KaikkiEntry): WordForms | null {
  const forms = entry.forms ?? []
  const tags = entry.tags ?? []

  const gender = tags.find(t => t === 'masculine' || t === 'feminine' || t === 'neuter')
  if (!gender) return null

  const cases = ['nominative', 'genitive', 'dative', 'accusative']
  const caseLabels = ['Nominative', 'Genitive', 'Dative', 'Accusative']

  const nomArticleSg = ARTICLE[gender]?.singular?.nominative ?? 'der'
  const nomArticlePl = ARTICLE[gender]?.plural?.nominative ?? 'die'

  const singularRows: WordFormRow[] = []
  const pluralRows: WordFormRow[] = []

  for (let i = 0; i < cases.length; i++) {
    const caseName = cases[i]
    const caseLabel = caseLabels[i]

    const sgForm = forms.find(f =>
      f.tags.includes('singular') && f.tags.includes(caseName)
    )
    const plForm = forms.find(f =>
      f.tags.includes('plural') && f.tags.includes(caseName)
    )

    if (sgForm) {
      const article = ARTICLE[gender]?.singular?.[caseName] ?? ''
      const full = `${article} ${sgForm.form}`
      const marked = article !== nomArticleSg ? `*${full}` : full
      singularRows.push({ label: caseLabel, form: marked })
    }

    if (plForm) {
      const article = ARTICLE[gender]?.plural?.[caseName] ?? ''
      const full = plForm.form === '-' ? '—' : `${article} ${plForm.form}`
      const marked = article !== nomArticlePl ? `*${full}` : full
      pluralRows.push({ label: caseLabel, form: marked })
    }
  }

  if (singularRows.length === 0 && pluralRows.length === 0) return null

  const tabs: WordFormTab[] = []
  const hasNomChange = singularRows.some(r => r.form.startsWith('*'))
  const hasPlChange = pluralRows.some(r => r.form.startsWith('*'))

  if (singularRows.length > 0) {
    const genderName = gender === 'masculine' ? 'masculine (der)'
                     : gender === 'feminine'  ? 'feminine (die)'
                     : 'neuter (das)'
    tabs.push({
      name: 'Singular',
      rows: singularRows,
      tip: `${genderName}.${hasNomChange ? ' Highlighted: where the article changes from nominative.' : ''}`,
    })
  }

  if (pluralRows.length > 0) {
    tabs.push({
      name: 'Plural',
      rows: pluralRows,
      tip: hasPlChange ? 'Highlighted: where the article changes from nominative plural.' : '',
    })
  }

  const article_display = { masculine: 'der', feminine: 'die', neuter: 'das' }[gender] ?? ''
  const entryTags: WordFormTag[] = [
    { text: article_display, warn: false },
    { text: 'noun', warn: false },
  ]

  return { pos: 'noun', tabs, tags: entryTags }
}

// ---- Adjective conversion ----

function convertAdj(entry: KaikkiEntry): WordForms | null {
  const forms = entry.forms ?? []
  const tags = entry.tags ?? []

  // Find base comparative form (nominative singular uninflected or first comparative form)
  const compForms = forms.filter(f => {
    const ft = f.tags ?? []
    return ft.includes('comparative') && !ft.includes('archaic') && !ft.includes('dated')
  })
  // Superlative: prefer uninflected/predicative "am X" form; fall back to first superlative
  const supForms = forms.filter(f => {
    const ft = f.tags ?? []
    return ft.includes('superlative') && !ft.includes('archaic') && !ft.includes('dated')
  })

  if (compForms.length === 0 && supForms.length === 0) return null

  // A word is irregular if kaikki tags say so, or if comparative doesn't follow -er pattern
  const isIrregular = tags.some(t => t === 'irregular') ||
    (compForms.length > 0 && !compForms[0].form.endsWith('er') && !compForms[0].form.endsWith('r'))

  const tabs: WordFormTab[] = []

  if (compForms.length > 0) {
    const form = isIrregular ? `*${compForms[0].form}` : compForms[0].form
    tabs.push({
      name: 'Comparative',
      rows: [{ label: 'comparative', form }],
      tip: isIrregular ? 'Highlighted: irregular comparative.' : '',
    })
  }

  if (supForms.length > 0) {
    // Prefer uninflected predicative "am X" form; take first otherwise
    const best = supForms.find(f => (f.tags ?? []).includes('uninflected')) ?? supForms[0]
    const form = isIrregular ? `*${best.form}` : best.form
    tabs.push({
      name: 'Superlative',
      rows: [{ label: 'superlative', form }],
      tip: isIrregular ? 'Highlighted: irregular superlative.' : '',
    })
  }

  if (tabs.length === 0) return null

  const entryTags: WordFormTag[] = []
  if (isIrregular) entryTags.push({ text: 'irregular', warn: true })
  entryTags.push({ text: 'adj', warn: false })

  return { pos: 'adj', tabs, tags: entryTags }
}

// ---- SQL helpers ----

function escSql(s: string): string {
  return s.replace(/'/g, "''")
}

function toInsert(lemma: string, forms: WordForms): string {
  const now = Math.floor(Date.now() / 1000)
  const json = escSql(JSON.stringify(forms))
  return `INSERT OR REPLACE INTO word_forms_wikt (lemma, lang_code, pos, forms_json, source, created_at) VALUES ('${escSql(lemma)}', 'de', '${forms.pos}', '${json}', 'kaikki', ${now});`
}

// ---- Goethe lemmas ----

function extractGoetheLemmas(sqlPath: string): Set<string> {
  const content = readFileSync(sqlPath, 'utf-8')
  const lemmas = new Set<string>()
  // Match each row in INSERT statements: ('deu', '<lemma>', ...)
  // The original regex only captured the first row per INSERT; this one captures all rows.
  const re = /\(\s*'deu'\s*,\s*'([^']+)'/g
  let m: RegExpExecArray | null
  while ((m = re.exec(content)) !== null) {
    const raw = m[1]
    // Normalize: strip trailing suffixes like "(1)", ", -ä", ", -e" that appear in display forms
    const clean = raw.replace(/\s*[\(\,].*$/, '').trim()
    if (!clean || clean.length < 2) continue
    lemmas.add(clean)
    // Also add lowercase and capitalized variants
    lemmas.add(clean.toLowerCase())
    const cap = clean[0].toUpperCase() + clean.slice(1).toLowerCase()
    lemmas.add(cap)
  }
  return lemmas
}

// ---- Main ----

async function main() {
  const projectRoot = join(import.meta.dirname!, '..')
  // 0056: refresh migration — INSERT OR REPLACE so kaikki data wins over any claude_generated rows
  // Also adds adjective forms not present in 0045.
  const sqlOutPath = join(projectRoot, 'migrations', '0056_kaikki_refresh.sql')
  const coveragePath = join(projectRoot, 'scripts', 'kaikki-coverage.json')
  const goetheSqlPath = join(projectRoot, 'migrations', '0004_seed_goethe.sql')

  const goetheLemmas = extractGoetheLemmas(goetheSqlPath)
  console.log(`Goethe lemma set: ${goetheLemmas.size} entries`)

  const KAIKKI_URL = 'https://kaikki.org/dewiktionary/raw-wiktextract-data.jsonl.gz'
  console.log(`Downloading ${KAIKKI_URL} …`)

  const response = await fetch(KAIKKI_URL)
  if (!response.ok) throw new Error(`Download failed: ${response.status}`)
  if (!response.body) throw new Error('No response body')

  const out = createWriteStream(sqlOutPath)
  out.write('-- kaikki.org dewiktionary German inflection data (CC BY-SA 4.0)\n')
  out.write('-- Auto-generated by scripts/kaikki-import.ts — DO NOT EDIT BY HAND\n')
  out.write('-- Attribution: Inflection data: Wiktionary contributors, via kaikki.org (CC BY-SA 4.0).\n')
  out.write('--              https://kaikki.org/dewiktionary/rawdata.html\n')
  out.write('-- Refresh migration: uses INSERT OR REPLACE to overwrite any claude_generated rows.\n')
  out.write('-- Adds adjective forms (comparative/superlative) not in 0045.\n\n')

  const gunzip = createGunzip()
  // @ts-ignore — Node fetch body → gunzip
  Readable.fromWeb(response.body as any).pipe(gunzip)

  const rl = createInterface({ input: gunzip, crlfDelay: Infinity })

  let total = 0
  let converted = 0
  let goetheMatched = 0
  let goetheTotal = 0
  const missedGoethe: string[] = []
  const seenLemmas = new Set<string>()

  for await (const line of rl) {
    total++
    if (total % 50000 === 0) process.stdout.write(`\r  Processed ${total} entries, converted ${converted}…`)

    let entry: KaikkiEntry
    try { entry = JSON.parse(line) } catch { continue }
    if (entry.lang_code !== 'de') continue
    if (entry.pos !== 'verb' && entry.pos !== 'noun' && entry.pos !== 'adj') continue
    if (!entry.word || seenLemmas.has(entry.word)) continue
    seenLemmas.add(entry.word)

    let forms: WordForms | null = null
    try {
      if (entry.pos === 'verb') forms = convertVerb(entry)
      else if (entry.pos === 'noun') forms = convertNoun(entry)
      else if (entry.pos === 'adj') forms = convertAdj(entry)
    } catch (e) {
      // Conversion error — skip entry
      continue
    }

    if (!forms) continue
    out.write(toInsert(entry.word, forms) + '\n')
    converted++
  }

  out.end()
  console.log(`\nDone. Processed ${total} total entries, wrote ${converted} German verb/noun/adj records.`)

  // Coverage report against Goethe list
  for (const lemma of goetheLemmas) {
    if (lemma.length < 2) continue
    goetheTotal++
    if (seenLemmas.has(lemma)) goetheMatched++
    else missedGoethe.push(lemma)
  }

  const coverage = {
    total_de_entries: total,
    converted: converted,
    goethe_lemmas: goetheTotal,
    goethe_matched: goetheMatched,
    goethe_coverage_pct: Math.round((goetheMatched / goetheTotal) * 100),
    goethe_missed_sample: missedGoethe.slice(0, 50),
  }
  writeFileSync(coveragePath, JSON.stringify(coverage, null, 2))
  console.log(`Coverage: ${goetheMatched}/${goetheTotal} Goethe lemmas (${coverage.goethe_coverage_pct}%)`)
  console.log(`SQL file written to: ${sqlOutPath}`)
  console.log(`Coverage report:     ${coveragePath}`)
  console.log('\nNext step:')
  console.log('  wrangler d1 execute iris --file=migrations/0056_kaikki_refresh.sql --remote')
}

main().catch(err => { console.error(err); process.exit(1) })
