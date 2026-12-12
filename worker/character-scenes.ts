/// <reference types="@cloudflare/workers-types" />
/**
 * Character scenes — Lena, Max, Sophie recurring cast.
 *
 * Cast: three Berlin characters who act out example conversations for the
 * learner to observe. Scene characters are never quest hosts and never
 * address the learner directly. They share the same Berlin world as the
 * quest characters (Karl, Mila, Jule) and may incidentally mention them.
 *
 * Voice IDs — ElevenLabs library voices:
 *   Lena:   pFZP5JQG7iQjIQuC4Bku  (Lily   — warm female, 28-32)
 *   Max:    nPczCjzI2devNBz1zQrb   (Brian  — relaxed male, 29-34)
 *   Sophie: Xb7hH8MSUJpSbSDYk0k2   (Alice  — precise female, 25-30)
 *
 * Pre-authored A1-A2 scripts are seeded here and inserted via the
 * /api/character-scene/seed admin endpoint (one-time setup).
 * Generated B1+ scripts are produced on-demand by the show_scene tool.
 */

import type { D1Database } from '@cloudflare/workers-types'
import type { CharacterSceneLine, SceneSpeakerId, SceneLineBlock } from '../shared/types/widgets'

// ---------------------------------------------------------------------------
// Cast configuration
// ---------------------------------------------------------------------------

export const SCENE_CAST: Record<SceneSpeakerId, {
  name: string
  color: string
  voice_id: string
  voice_speed: number
}> = {
  lena: {
    name: 'Lena',
    color: '#c75d3a',   // accent orange — central character
    voice_id: 'pFZP5JQG7iQjIQuC4Bku',
    voice_speed: 1.0,
  },
  max: {
    name: 'Max',
    color: '#6a8fa8',   // muted blue — close friend
    voice_id: 'nPczCjzI2devNBz1zQrb',
    voice_speed: 1.0,
  },
  sophie: {
    name: 'Sophie',
    color: '#7fa86a',   // muted green — flatmate
    voice_id: 'Xb7hH8MSUJpSbSDYk0k2',
    voice_speed: 1.0,
  },
}

// ---------------------------------------------------------------------------
// Pre-authored A1–A2 scripts (at least 8, covering required topics)
// ---------------------------------------------------------------------------

export interface SceneScript {
  script_id: string
  title_de: string
  title_en: string
  cefr_level: 'A1' | 'A2'
  chapter_id: number | null
  characters: SceneSpeakerId[]
  where_de: string
  tags: string[]
  lines: Array<{
    line_id: string
    speaker_id: SceneSpeakerId
    text_de: string
    text_en: string
  }>
}

export const PRE_AUTHORED_SCRIPTS: SceneScript[] = [
  // ---- A1: Greetings & Introductions ----------------------------------------
  {
    script_id: 'scene_lena_max_sophie_a1_intro',
    title_de: 'Lena stellt Sophie vor',
    title_en: 'Lena Introduces Sophie',
    cefr_level: 'A1',
    chapter_id: null,
    characters: ['lena', 'max', 'sophie'],
    where_de: 'ein Café in Prenzlauer Berg',
    tags: ['greetings', 'introductions', 'cafe'],
    lines: [
      { line_id: 'scene_intro_0', speaker_id: 'lena', text_de: 'Hallo Max! Das ist Sophie, meine Mitbewohnerin.', text_en: 'Hi Max! This is Sophie, my flatmate.' },
      { line_id: 'scene_intro_1', speaker_id: 'max',  text_de: 'Hallo Sophie! Ich bin Max. Freut mich!', text_en: 'Hi Sophie! I\'m Max. Nice to meet you!' },
      { line_id: 'scene_intro_2', speaker_id: 'sophie', text_de: 'Freut mich auch! Woher kommst du?', text_en: 'Nice to meet you too! Where are you from?' },
      { line_id: 'scene_intro_3', speaker_id: 'max',  text_de: 'Ich komme aus Hamburg. Und du?', text_en: 'I\'m from Hamburg. And you?' },
      { line_id: 'scene_intro_4', speaker_id: 'sophie', text_de: 'Ich komme aus Köln. Aber ich wohne jetzt in Berlin.', text_en: 'I\'m from Cologne. But I live in Berlin now.' },
      { line_id: 'scene_intro_5', speaker_id: 'lena',  text_de: 'Kommt, wir holen Brötchen bei Karl!', text_en: 'Come on, let\'s get bread rolls at Karl\'s!' },
    ],
  },

  // ---- A1: First meeting / name exchange ------------------------------------
  {
    script_id: 'scene_lena_max_a1_first_meet',
    title_de: 'Erstes Treffen',
    title_en: 'First Meeting',
    cefr_level: 'A1',
    chapter_id: null,
    characters: ['lena', 'max'],
    where_de: 'die U-Bahn',
    tags: ['greetings', 'introductions'],
    lines: [
      { line_id: 'scene_meet_0', speaker_id: 'lena', text_de: 'Hallo! Ich heiße Lena. Wie heißt du?', text_en: 'Hello! My name is Lena. What\'s your name?' },
      { line_id: 'scene_meet_1', speaker_id: 'max',  text_de: 'Ich heiße Max. Schön, dich kennenzulernen!', text_en: 'My name is Max. Nice to meet you!' },
      { line_id: 'scene_meet_2', speaker_id: 'lena', text_de: 'Fährst du auch nach Mitte?', text_en: 'Are you going to Mitte too?' },
      { line_id: 'scene_meet_3', speaker_id: 'max',  text_de: 'Ja, ich arbeite dort. Und du?', text_en: 'Yes, I work there. And you?' },
      { line_id: 'scene_meet_4', speaker_id: 'lena', text_de: 'Ich auch. Was für eine Arbeit machst du?', text_en: 'Me too. What kind of work do you do?' },
      { line_id: 'scene_meet_5', speaker_id: 'max',  text_de: 'Ich bin Softwareentwickler. Du?', text_en: 'I\'m a software developer. You?' },
      { line_id: 'scene_meet_6', speaker_id: 'lena', text_de: 'Ich bin Produktmanagerin.', text_en: 'I\'m a product manager.' },
    ],
  },

  // ---- A1: Ordering at a café -----------------------------------------------
  {
    script_id: 'scene_lena_max_a1_cafe_order',
    title_de: 'Bestellung im Café',
    title_en: 'Ordering at the Café',
    cefr_level: 'A1',
    chapter_id: null,
    characters: ['lena', 'max'],
    where_de: 'Karls Bäckerei, Prenzlauer Berg',
    tags: ['cafe', 'bakery', 'ordering', 'food'],
    lines: [
      { line_id: 'scene_cafe_0', speaker_id: 'max',  text_de: 'Was nimmst du, Lena?', text_en: 'What are you having, Lena?' },
      { line_id: 'scene_cafe_1', speaker_id: 'lena', text_de: 'Ich nehme einen Kaffee und ein Croissant. Und du?', text_en: 'I\'ll have a coffee and a croissant. And you?' },
      { line_id: 'scene_cafe_2', speaker_id: 'max',  text_de: 'Ich möchte einen Tee und ein Brötchen, bitte.', text_en: 'I\'d like a tea and a bread roll, please.' },
      { line_id: 'scene_cafe_3', speaker_id: 'lena', text_de: 'Ist der Kaffee hier gut?', text_en: 'Is the coffee good here?' },
      { line_id: 'scene_cafe_4', speaker_id: 'max',  text_de: 'Ja, sehr gut! Karl macht immer frischen Kaffee.', text_en: 'Yes, very good! Karl always makes fresh coffee.' },
    ],
  },

  // ---- A1: At home / household ----------------------------------------------
  {
    script_id: 'scene_lena_sophie_a1_flat',
    title_de: 'Zu Hause in der Wohnung',
    title_en: 'At Home in the Flat',
    cefr_level: 'A1',
    chapter_id: null,
    characters: ['lena', 'sophie'],
    where_de: 'die Wohnung in Prenzlauer Berg',
    tags: ['flat', 'household', 'home'],
    lines: [
      { line_id: 'scene_flat_0', speaker_id: 'sophie', text_de: 'Lena, wo ist die Küche?', text_en: 'Lena, where is the kitchen?' },
      { line_id: 'scene_flat_1', speaker_id: 'lena',   text_de: 'Die Küche ist links, neben dem Wohnzimmer.', text_en: 'The kitchen is on the left, next to the living room.' },
      { line_id: 'scene_flat_2', speaker_id: 'sophie', text_de: 'Und das Badezimmer?', text_en: 'And the bathroom?' },
      { line_id: 'scene_flat_3', speaker_id: 'lena',   text_de: 'Das Badezimmer ist geradeaus, am Ende des Flurs.', text_en: 'The bathroom is straight ahead, at the end of the hall.' },
      { line_id: 'scene_flat_4', speaker_id: 'sophie', text_de: 'Danke! Die Wohnung ist wirklich schön.', text_en: 'Thank you! The flat is really nice.' },
      { line_id: 'scene_flat_5', speaker_id: 'lena',   text_de: 'Ja, ich bin sehr glücklich hier.', text_en: 'Yes, I\'m very happy here.' },
    ],
  },

  // ---- A1: Asking for directions -------------------------------------------
  {
    script_id: 'scene_max_sophie_a1_directions',
    title_de: 'Nach dem Weg fragen',
    title_en: 'Asking for Directions',
    cefr_level: 'A1',
    chapter_id: null,
    characters: ['max', 'sophie'],
    where_de: 'eine Straße in Berlin-Mitte',
    tags: ['directions', 'city'],
    lines: [
      { line_id: 'scene_dir_0', speaker_id: 'max',    text_de: 'Entschuldigung! Wo ist der Bahnhof?', text_en: 'Excuse me! Where is the train station?' },
      { line_id: 'scene_dir_1', speaker_id: 'sophie', text_de: 'Der Bahnhof? Der ist geradeaus und dann links.', text_en: 'The train station? Go straight ahead and then turn left.' },
      { line_id: 'scene_dir_2', speaker_id: 'max',    text_de: 'Ist es weit?', text_en: 'Is it far?' },
      { line_id: 'scene_dir_3', speaker_id: 'sophie', text_de: 'Nein, nur fünf Minuten zu Fuß.', text_en: 'No, just five minutes on foot.' },
      { line_id: 'scene_dir_4', speaker_id: 'max',    text_de: 'Super, danke schön!', text_en: 'Great, thank you very much!' },
      { line_id: 'scene_dir_5', speaker_id: 'sophie', text_de: 'Kein Problem. Gute Reise!', text_en: 'No problem. Have a good journey!' },
    ],
  },

  // ---- A2: Weekend plans ---------------------------------------------------
  {
    script_id: 'scene_lena_max_a2_weekend',
    title_de: 'Pläne fürs Wochenende',
    title_en: 'Weekend Plans',
    cefr_level: 'A2',
    chapter_id: null,
    characters: ['lena', 'max'],
    where_de: 'das Büro',
    tags: ['plans', 'weekend', 'activities'],
    lines: [
      { line_id: 'scene_wknd_0', speaker_id: 'max',  text_de: 'Was machst du am Wochenende, Lena?', text_en: 'What are you doing this weekend, Lena?' },
      { line_id: 'scene_wknd_1', speaker_id: 'lena', text_de: 'Ich gehe am Samstag in den Park. Und am Sonntag besuche ich meine Familie.', text_en: 'I\'m going to the park on Saturday. And on Sunday I\'m visiting my family.' },
      { line_id: 'scene_wknd_2', speaker_id: 'max',  text_de: 'Schön! Ich spiele am Samstag Fußball mit Freunden.', text_en: 'Nice! I\'m playing football with friends on Saturday.' },
      { line_id: 'scene_wknd_3', speaker_id: 'lena', text_de: 'Klasse! Und am Sonntag?', text_en: 'Great! And on Sunday?' },
      { line_id: 'scene_wknd_4', speaker_id: 'max',  text_de: 'Am Sonntag entspanne ich mich zu Hause. Vielleicht lese ich ein Buch.', text_en: 'On Sunday I\'ll relax at home. Maybe I\'ll read a book.' },
      { line_id: 'scene_wknd_5', speaker_id: 'lena', text_de: 'Was für ein Buch liest du gerade?', text_en: 'What book are you reading at the moment?' },
      { line_id: 'scene_wknd_6', speaker_id: 'max',  text_de: 'Einen Kriminalroman. Er ist sehr spannend!', text_en: 'A crime novel. It\'s very exciting!' },
    ],
  },

  // ---- A2: At the grocery store -------------------------------------------
  {
    script_id: 'scene_lena_sophie_a2_shopping',
    title_de: 'Einkaufen im Supermarkt',
    title_en: 'Shopping at the Supermarket',
    cefr_level: 'A2',
    chapter_id: null,
    characters: ['lena', 'sophie'],
    where_de: 'der Supermarkt',
    tags: ['shopping', 'food', 'household'],
    lines: [
      { line_id: 'scene_shop_0', speaker_id: 'sophie', text_de: 'Lena, ich gehe einkaufen. Brauchst du etwas?', text_en: 'Lena, I\'m going shopping. Do you need anything?' },
      { line_id: 'scene_shop_1', speaker_id: 'lena',   text_de: 'Ja! Kannst du Milch, Brot und Eier mitbringen?', text_en: 'Yes! Can you bring milk, bread and eggs?' },
      { line_id: 'scene_shop_2', speaker_id: 'sophie', text_de: 'Klar. Wie viel Milch?', text_en: 'Sure. How much milk?' },
      { line_id: 'scene_shop_3', speaker_id: 'lena',   text_de: 'Einen Liter, bitte. Und sechs Eier.', text_en: 'One litre, please. And six eggs.' },
      { line_id: 'scene_shop_4', speaker_id: 'sophie', text_de: 'OK. Ich kaufe auch Orangen. Die sehen frisch aus.', text_en: 'OK. I\'ll also buy oranges. They look fresh.' },
      { line_id: 'scene_shop_5', speaker_id: 'lena',   text_de: 'Super Idee! Danke, Sophie.', text_en: 'Great idea! Thanks, Sophie.' },
    ],
  },

  // ---- A2: Talking about work and colleagues -------------------------------
  {
    script_id: 'scene_lena_max_a2_work',
    title_de: 'Gespräch über die Arbeit',
    title_en: 'Talking About Work',
    cefr_level: 'A2',
    chapter_id: null,
    characters: ['lena', 'max'],
    where_de: 'ein Mittagessen in der Nähe des Büros',
    tags: ['work', 'professional', 'daily-life'],
    lines: [
      { line_id: 'scene_work_0', speaker_id: 'max',  text_de: 'Wie war dein Morgen, Lena?', text_en: 'How was your morning, Lena?' },
      { line_id: 'scene_work_1', speaker_id: 'lena', text_de: 'Stressig! Wir hatten drei Meetings hintereinander.', text_en: 'Stressful! We had three meetings in a row.' },
      { line_id: 'scene_work_2', speaker_id: 'max',  text_de: 'Oh, das klingt anstrengend. Worum ging es?', text_en: 'Oh, that sounds tiring. What was it about?' },
      { line_id: 'scene_work_3', speaker_id: 'lena', text_de: 'Um das neue Projekt. Wir starten nächste Woche.', text_en: 'About the new project. We start next week.' },
      { line_id: 'scene_work_4', speaker_id: 'max',  text_de: 'Bist du aufgeregt?', text_en: 'Are you excited?' },
      { line_id: 'scene_work_5', speaker_id: 'lena', text_de: 'Ja, ein bisschen nervös, aber vor allem aufgeregt!', text_en: 'Yes, a little nervous, but mostly excited!' },
    ],
  },

  // ---- A1: Saying goodbye --------------------------------------------------
  {
    script_id: 'scene_lena_sophie_max_a1_goodbye',
    title_de: 'Auf Wiedersehen sagen',
    title_en: 'Saying Goodbye',
    cefr_level: 'A1',
    chapter_id: null,
    characters: ['lena', 'max', 'sophie'],
    where_de: 'vor dem Café',
    tags: ['greetings', 'goodbyes'],
    lines: [
      { line_id: 'scene_bye_0', speaker_id: 'lena',   text_de: 'So, ich muss jetzt gehen. Es war schön!', text_en: 'Right, I have to go now. It was nice!' },
      { line_id: 'scene_bye_1', speaker_id: 'max',    text_de: 'Ja, sehr schön! Wir machen das wieder.', text_en: 'Yes, very nice! We\'ll do this again.' },
      { line_id: 'scene_bye_2', speaker_id: 'sophie', text_de: 'Auf Wiedersehen, Max! Bis zum nächsten Mal.', text_en: 'Goodbye, Max! Until next time.' },
      { line_id: 'scene_bye_3', speaker_id: 'max',    text_de: 'Tschüss! Bis bald!', text_en: 'Bye! See you soon!' },
      { line_id: 'scene_bye_4', speaker_id: 'lena',   text_de: 'Tschüss, Max! Schönen Tag noch!', text_en: 'Bye, Max! Have a nice day!' },
    ],
  },
]

// ---------------------------------------------------------------------------
// DB helpers
// ---------------------------------------------------------------------------

export interface SceneScriptRow {
  script_id: string
  title_de: string
  title_en: string
  cefr_level: string
  chapter_id: number | null
  characters: string   // JSON array
  lines: string        // JSON array
  tags: string | null  // JSON array
  where_de?: string
  is_published: number
}

/** Retrieve one scene script by ID. Returns null if not found. */
export async function getSceneScript(
  db: D1Database,
  scriptId: string,
): Promise<SceneScript | null> {
  const row = await db
    .prepare('SELECT * FROM character_scene_scripts WHERE script_id = ?1 AND is_published = 1')
    .bind(scriptId)
    .first<SceneScriptRow>()
  if (!row) return null
  return rowToScript(row)
}

/** Retrieve published scripts by level. */
export async function getSceneScriptsByLevel(
  db: D1Database,
  cefrLevel: string,
): Promise<SceneScript[]> {
  const { results } = await db
    .prepare('SELECT * FROM character_scene_scripts WHERE cefr_level = ?1 AND is_published = 1')
    .bind(cefrLevel)
    .all<SceneScriptRow>()
  return results.map(rowToScript)
}

/** All published scripts. */
export async function getAllPublishedScripts(db: D1Database): Promise<SceneScript[]> {
  const { results } = await db
    .prepare('SELECT * FROM character_scene_scripts WHERE is_published = 1 ORDER BY cefr_level, script_id')
    .all<SceneScriptRow>()
  return results.map(rowToScript)
}

function rowToScript(row: SceneScriptRow): SceneScript {
  return {
    script_id: row.script_id,
    title_de: row.title_de,
    title_en: row.title_en,
    cefr_level: row.cefr_level as 'A1' | 'A2',
    chapter_id: row.chapter_id ?? null,
    characters: JSON.parse(row.characters) as SceneSpeakerId[],
    where_de: row.where_de ?? '',
    tags: row.tags ? (JSON.parse(row.tags) as string[]) : [],
    lines: JSON.parse(row.lines) as SceneScript['lines'],
  }
}

/** Seed all pre-authored scripts into D1 (idempotent — INSERT OR IGNORE). */
export async function seedPreAuthoredScripts(db: D1Database): Promise<{ inserted: number }> {
  let inserted = 0
  for (const script of PRE_AUTHORED_SCRIPTS) {
    const result = await db
      .prepare(`
        INSERT OR IGNORE INTO character_scene_scripts
          (script_id, title_de, title_en, cefr_level, where_de, chapter_id, characters, lines, tags, is_published)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1)
      `)
      .bind(
        script.script_id,
        script.title_de,
        script.title_en,
        script.cefr_level,
        script.where_de,
        script.chapter_id ?? null,
        JSON.stringify(script.characters),
        JSON.stringify(script.lines),
        JSON.stringify(script.tags),
      )
      .run()
    if (result.meta.changes > 0) inserted++
  }
  return { inserted }
}

// ---------------------------------------------------------------------------
// TTS cache helpers
// ---------------------------------------------------------------------------

/** Look up cached audio for a scene line. Returns base64 MP3 or null. */
export async function getCachedLineAudio(
  db: D1Database,
  voiceId: string,
  textDe: string,
): Promise<string | null> {
  const key = await cacheKey(voiceId, textDe)
  const now = Math.floor(Date.now() / 1000)
  const row = await db
    .prepare(`
      SELECT audio_b64 FROM character_scene_tts_cache
      WHERE cache_key = ?1 AND (expires_at IS NULL OR expires_at > ?2)
    `)
    .bind(key, now)
    .first<{ audio_b64: string }>()
  return row?.audio_b64 ?? null
}

/** Store audio in the TTS cache. expiresInSec = null for permanent. */
export async function cacheLineAudio(
  db: D1Database,
  voiceId: string,
  textDe: string,
  audioB64: string,
  expiresInSec: number | null,
): Promise<void> {
  const key = await cacheKey(voiceId, textDe)
  const now = Math.floor(Date.now() / 1000)
  const expiresAt = expiresInSec !== null ? now + expiresInSec : null
  await db
    .prepare(`
      INSERT INTO character_scene_tts_cache (cache_key, voice_id, text_de, audio_b64, generated_at, expires_at)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6)
      ON CONFLICT (cache_key) DO UPDATE SET audio_b64 = excluded.audio_b64, generated_at = excluded.generated_at
    `)
    .bind(key, voiceId, textDe, audioB64, now, expiresAt)
    .run()
}

/** SHA-256 hex digest of voice_id + ':' + text_de. */
async function cacheKey(voiceId: string, textDe: string): Promise<string> {
  const data = new TextEncoder().encode(`${voiceId}:${textDe}`)
  const hash = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---------------------------------------------------------------------------
// Scene selection helpers
// ---------------------------------------------------------------------------

/**
 * Pick a scene appropriate for the learner's current level.
 * Returns the script_id and the script rows, or null if none suitable.
 */
export async function selectSceneForLevel(
  db: D1Database,
  cefrLevel: string,
): Promise<SceneScript | null> {
  // Normalize level: B1 and above → use A2 scripts until B1 generated scenes exist
  const level = ['A1', 'A2'].includes(cefrLevel) ? cefrLevel : 'A2'
  const scripts = await getSceneScriptsByLevel(db, level)
  if (!scripts.length) return null
  // Pick a random script from available ones
  return scripts[Math.floor(Math.random() * scripts.length)]
}

/**
 * Build CharacterSceneLine[] with audio_url for a scene, calling
 * ElevenLabs TTS for each line and caching results.
 *
 * Returns the lines array ready for the CharacterSceneWidget payload.
 * Lines with failed TTS will have audio_url omitted (client falls back to silent).
 */
export async function buildSceneLines(
  db: D1Database,
  script: SceneScript,
  elevenLabsApiKey: string,
  workerBaseUrl: string,
): Promise<CharacterSceneLine[]> {
  const lines: CharacterSceneLine[] = []

  for (const rawLine of script.lines) {
    const cast = SCENE_CAST[rawLine.speaker_id]
    if (!cast) {
      lines.push({ ...rawLine, audio_url: undefined })
      continue
    }

    // Try cache first
    let audioB64 = await getCachedLineAudio(db, cast.voice_id, rawLine.text_de)

    if (!audioB64) {
      // Generate TTS
      audioB64 = await generateLineTTS(elevenLabsApiKey, cast.voice_id, rawLine.text_de).catch(() => null)
      if (audioB64) {
        // Pre-authored scripts = permanent cache; B1+ = 7 days
        const expires = script.cefr_level === 'A1' || script.cefr_level === 'A2' ? null : 7 * 86400
        await cacheLineAudio(db, cast.voice_id, rawLine.text_de, audioB64, expires).catch(() => {})
      }
    }

    // Build the audio URL — the client calls this endpoint to fetch the audio as MP3
    const audioUrl = audioB64
      ? `${workerBaseUrl}/api/character-scene/audio?script_id=${encodeURIComponent(script.script_id)}&line_id=${encodeURIComponent(rawLine.line_id)}`
      : undefined

    lines.push({
      line_id: rawLine.line_id,
      speaker_id: rawLine.speaker_id,
      text_de: rawLine.text_de,
      text_en: rawLine.text_en,
      audio_url: audioUrl,
    })
  }

  return lines
}

/** Call ElevenLabs TTS for one line and return base64-encoded MP3. */
async function generateLineTTS(
  apiKey: string,
  voiceId: string,
  textDe: string,
): Promise<string | null> {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: textDe,
      model_id: 'eleven_v4_turbo',
      language_code: 'de',
      voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: 1.0 },
    }),
  })
  if (!res.ok) return null
  const buf = await res.arrayBuffer()
  return arrayBufferToBase64(buf)
}

// ---------------------------------------------------------------------------
// Transcript-native scene turn builder (new architecture)
// ---------------------------------------------------------------------------

export interface SceneTurnInsertRow {
  character: string
  role: 'user' | 'assistant'
  content: SceneLineBlock | { type: 'scene_start'; scene_id: string; script_id: string; title_de: string; title_en: string; where_de: string; cefr_level: string } | { type: 'scene_end'; scene_id: string }
  scene_id: string
}

/**
 * Build all per-line turn rows for the new transcript-native scene architecture.
 *
 * Returns:
 *   - lineRows: one row per scene character line, with clip_duration_ms populated.
 *   - sceneStartContent / sceneEndContent: marker row payloads.
 *   - modelNoteText: the hidden user note to include in model history (revised K).
 *
 * clip_duration_ms is computed from Content-Length header when available.
 * mp3_44100_128 = 128 kbps = 16 000 bytes/second → dur_ms = bytes / 16.
 */
export interface SceneTurnBuildResult {
  sceneId: string
  script: SceneScript
  lineRows: Array<{
    lineId: string
    speakerId: SceneSpeakerId
    textDe: string
    textEn: string
    audioUrl: string | undefined
    clipDurationMs: number | undefined
  }>
  modelNoteText: string
}

export async function buildSceneTurnsForInsert(
  db: D1Database,
  script: SceneScript,
  elevenLabsApiKey: string,
  sceneId: string,
): Promise<SceneTurnBuildResult> {
  const lineRows: SceneTurnBuildResult['lineRows'] = []

  for (const rawLine of script.lines) {
    const cast = SCENE_CAST[rawLine.speaker_id]
    if (!cast) {
      lineRows.push({
        lineId: rawLine.line_id,
        speakerId: rawLine.speaker_id,
        textDe: rawLine.text_de,
        textEn: rawLine.text_en,
        audioUrl: undefined,
        clipDurationMs: undefined,
      })
      continue
    }

    // Try cache first (audio_b64 stored from previous generation)
    let audioB64 = await getCachedLineAudio(db, cast.voice_id, rawLine.text_de)
    let clipDurationMs: number | undefined

    if (!audioB64) {
      // Generate TTS — capture Content-Length for duration
      const { b64, durationMs } = await generateLineTTSWithDuration(
        elevenLabsApiKey, cast.voice_id, rawLine.text_de,
      )
      audioB64 = b64
      clipDurationMs = durationMs
      if (audioB64) {
        const expires = script.cefr_level === 'A1' || script.cefr_level === 'A2' ? null : 7 * 86400
        await cacheLineAudio(db, cast.voice_id, rawLine.text_de, audioB64, expires).catch(() => {})
        // Also cache the duration alongside the audio
        if (clipDurationMs !== undefined) {
          await cacheLineDuration(db, cast.voice_id, rawLine.text_de, clipDurationMs).catch(() => {})
        }
      }
    } else {
      // Audio was cached — try to retrieve cached duration too
      clipDurationMs = await getCachedLineDuration(db, cast.voice_id, rawLine.text_de)
    }

    const audioUrl = audioB64
      ? `/api/character-scene/audio?script_id=${encodeURIComponent(script.script_id)}&line_id=${encodeURIComponent(rawLine.line_id)}`
      : undefined

    lineRows.push({
      lineId: rawLine.line_id,
      speakerId: rawLine.speaker_id,
      textDe: rawLine.text_de,
      textEn: rawLine.text_en,
      audioUrl,
      clipDurationMs,
    })
  }

  // Build model note text (revised K) — includes German lines inline
  const linesText = lineRows
    .map((r) => `${SCENE_CAST[r.speakerId]?.name ?? r.speakerId}: "${r.textDe}"`)
    .join('\n')
  const modelNoteText =
    `[A scene was shown: "${script.title_de}" (${script.cefr_level}) at ${script.where_de}.\n` +
    `Lines:\n${linesText}\n` +
    `In your follow-up, comment on one vocabulary item or grammar pattern from these lines.]`

  return { sceneId, script, lineRows, modelNoteText }
}

/** Call ElevenLabs TTS and return base64 MP3 plus duration derived from Content-Length. */
async function generateLineTTSWithDuration(
  apiKey: string,
  voiceId: string,
  textDe: string,
): Promise<{ b64: string | null; durationMs: number | undefined }> {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'xi-api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: textDe,
      model_id: 'eleven_v4_turbo',
      language_code: 'de',
      voice_settings: { stability: 0.5, similarity_boost: 0.75, speed: 1.0 },
    }),
  })
  if (!res.ok) return { b64: null, durationMs: undefined }

  const buf = await res.arrayBuffer()
  const b64 = arrayBufferToBase64(buf)

  // mp3_44100_128 = 128 kbps = 128000 / 8 = 16000 bytes/second
  // Content-Length is the most reliable source when available
  const contentLength = res.headers.get('Content-Length')
  let durationMs: number | undefined
  if (contentLength) {
    const bytes = parseInt(contentLength, 10)
    if (!isNaN(bytes) && bytes > 0) {
      durationMs = Math.round((bytes / 16000) * 1000)
    }
  }
  // If Content-Length absent (chunked), derive from actual buffer size
  if (durationMs === undefined && buf.byteLength > 0) {
    durationMs = Math.round((buf.byteLength / 16000) * 1000)
  }

  return { b64, durationMs }
}

/** Retrieve cached clip duration for a line (nullable). */
async function getCachedLineDuration(
  db: D1Database,
  voiceId: string,
  textDe: string,
): Promise<number | undefined> {
  const key = await cacheKey(voiceId, textDe)
  const row = await db
    .prepare('SELECT clip_duration_ms FROM character_scene_tts_cache WHERE cache_key = ?1')
    .bind(key)
    .first<{ clip_duration_ms: number | null }>()
  return row?.clip_duration_ms ?? undefined
}

/** Store clip duration in the TTS cache. */
async function cacheLineDuration(
  db: D1Database,
  voiceId: string,
  textDe: string,
  durationMs: number,
): Promise<void> {
  const key = await cacheKey(voiceId, textDe)
  await db
    .prepare(
      'UPDATE character_scene_tts_cache SET clip_duration_ms = ?1 WHERE cache_key = ?2',
    )
    .bind(durationMs, key)
    .run()
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}
