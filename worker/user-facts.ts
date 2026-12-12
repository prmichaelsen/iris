/**
 * user-facts.ts — per-user memory facts for iris.
 *
 * Design: design.iris-user-facts-memory~8e5ea07a
 *
 * Public helpers:
 *   loadUserFacts       — select N≤10 facts for injection (recency+FTS)
 *   runFactExtraction   — Haiku extraction + dedup; call via ctx.waitUntil
 *   buildFactsBlock     — format facts for the system prompt §B
 *   getMemoriesEnabled  — read memories_enabled for a user
 *   setMemoriesEnabled  — write memories_enabled for a user
 */

import Anthropic from '@anthropic-ai/sdk'

/** One active fact row */
export interface UserFact {
  id: string
  content: string
  created_at: string
  updated_at: string
  last_used_at: string | null
  use_count: number
}

// ---- §3: Fact selection per turn ----

/**
 * Load up to 10 facts for injection into the system prompt.
 * Split: 5 recency (most recently used) + 5 FTS relevance
 * against the current user message. Deduplicates across sets.
 */
export async function loadUserFacts(
  db: D1Database,
  userId: string,
  userMessage: string,
): Promise<UserFact[]> {
  // Recency set: top 5 by last_used_at DESC, then created_at DESC
  const recencyRes = await db
    .prepare(
      `SELECT id, content, created_at, updated_at, last_used_at, use_count
       FROM user_facts
       WHERE user_id = ? AND deleted_at IS NULL
       ORDER BY
         CASE WHEN last_used_at IS NULL THEN 0 ELSE 1 END DESC,
         last_used_at DESC,
         use_count DESC,
         created_at DESC
       LIMIT 5`,
    )
    .bind(userId)
    .all<UserFact>()
  const recencyFacts: UserFact[] = recencyRes.results ?? []
  const recencyIds = new Set(recencyFacts.map((f) => f.id))

  // Relevance set: FTS5 match against user message
  const ftsResults: UserFact[] = []
  if (userMessage.trim()) {
    // Sanitize for FTS5: strip punctuation that could break the query
    const ftsQuery = userMessage
      .replace(/["*()^]/g, ' ')
      .trim()
      .slice(0, 200)
    if (ftsQuery) {
      try {
        const ftsRes = await db
          .prepare(
            `SELECT uf.id, uf.content, uf.created_at, uf.updated_at,
                    uf.last_used_at, uf.use_count
             FROM user_facts_fts
             JOIN user_facts uf ON uf.id = user_facts_fts.fact_id
             WHERE user_facts_fts MATCH ?
               AND uf.user_id = ?
               AND uf.deleted_at IS NULL
             LIMIT 10`,
          )
          .bind(ftsQuery, userId)
          .all<UserFact>()
        for (const f of ftsRes.results ?? []) {
          if (!recencyIds.has(f.id) && ftsResults.length < 5) {
            ftsResults.push(f)
          }
        }
      } catch {
        // FTS query syntax error — skip relevance set gracefully
      }
    }
  }

  // Fill relevance slots with more recency facts if FTS didn't yield 5
  if (ftsResults.length < 5) {
    const moreRecencyRes = await db
      .prepare(
        `SELECT id, content, created_at, updated_at, last_used_at, use_count
         FROM user_facts
         WHERE user_id = ? AND deleted_at IS NULL
         ORDER BY
           CASE WHEN last_used_at IS NULL THEN 0 ELSE 1 END DESC,
           last_used_at DESC,
           created_at DESC
         LIMIT 10`,
      )
      .bind(userId)
      .all<UserFact>()
    for (const f of moreRecencyRes.results ?? []) {
      if (!recencyIds.has(f.id) && !ftsResults.find((r) => r.id === f.id)) {
        ftsResults.push(f)
        if (ftsResults.length >= 5) break
      }
    }
  }

  return [...recencyFacts, ...ftsResults].slice(0, 10)
}

// ---- §3.3: Usage tracking ----

/**
 * After a completed turn, scan the assistant reply for fact overlap.
 * Any fact whose content overlaps the reply at ≥50% word match gets
 * last_used_at bumped and use_count incremented.
 */
export async function updateFactUsage(
  db: D1Database,
  userId: string,
  selectedFacts: UserFact[],
  assistantReply: string,
  now: string,
): Promise<void> {
  if (selectedFacts.length === 0 || !assistantReply.trim()) return

  const replyWords = new Set(
    assistantReply.toLowerCase().match(/\b\w{3,}\b/g) ?? [],
  )
  if (replyWords.size === 0) return

  const toUpdate: string[] = []
  for (const fact of selectedFacts) {
    const factWords = fact.content.toLowerCase().match(/\b\w{3,}\b/g) ?? []
    if (factWords.length === 0) continue
    const matchCount = factWords.filter((w) => replyWords.has(w)).length
    const matchRatio = matchCount / factWords.length
    if (matchRatio >= 0.5) {
      toUpdate.push(fact.id)
    }
  }

  if (toUpdate.length === 0) return

  // Batch updates — D1 doesn't support WHERE id IN (?) with arrays natively,
  // so run individual updates (at most 10, cheap enough).
  for (const id of toUpdate) {
    await db
      .prepare(
        `UPDATE user_facts
         SET last_used_at = ?, use_count = use_count + 1, updated_at = ?
         WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      )
      .bind(now, now, id, userId)
      .run()
      .catch(() => {/* non-critical */})
  }
}

// ---- §2: Haiku extraction ----

/** Haiku extraction output */
interface ExtractionOutput {
  add: string[]
  update: Array<{ id: string; content: string }>
  ignore: string[]
}

/**
 * Run Haiku extraction on the last assistant reply.
 * Fetches all active facts for dedup, writes add/update results to D1.
 * Called via ctx.waitUntil — failure is silent and non-blocking.
 */
export async function runFactExtraction(
  db: D1Database,
  userId: string,
  assistantReply: string,
  anthropic: Anthropic,
  now: string,
): Promise<void> {
  if (!assistantReply.trim()) return

  // Fetch a bounded set of facts for dedup (§2.2):
  // Top 10 most recent + up to 30 FTS matches against the reply text.
  // Sending all facts is unnecessary for dedup quality and wastes tokens
  // as the fact pool grows; at 1,000 facts that is ~25k tokens for no gain.
  const recentFactsRes = await db
    .prepare(
      `SELECT id, content, created_at, updated_at, last_used_at, use_count
       FROM user_facts
       WHERE user_id = ? AND deleted_at IS NULL
       ORDER BY last_used_at DESC, created_at DESC
       LIMIT 10`,
    )
    .bind(userId)
    .all<UserFact>()
  const recentFacts: UserFact[] = recentFactsRes.results ?? []
  const recentIds = new Set(recentFacts.map((f) => f.id))

  // FTS matches against the assistant reply (up to 30 additional)
  const ftsFacts: UserFact[] = []
  const ftsQueryForDedup = assistantReply
    .replace(/["*()^]/g, ' ')
    .trim()
    .slice(0, 200)
  if (ftsQueryForDedup) {
    try {
      const ftsDedup = await db
        .prepare(
          `SELECT uf.id, uf.content, uf.created_at, uf.updated_at,
                  uf.last_used_at, uf.use_count
           FROM user_facts_fts
           JOIN user_facts uf ON uf.id = user_facts_fts.fact_id
           WHERE user_facts_fts MATCH ?
             AND uf.user_id = ?
             AND uf.deleted_at IS NULL
           LIMIT 30`,
        )
        .bind(ftsQueryForDedup, userId)
        .all<UserFact>()
      for (const f of ftsDedup.results ?? []) {
        if (!recentIds.has(f.id)) ftsFacts.push(f)
      }
    } catch { /* FTS syntax error — skip */ }
  }

  const dedupFacts = [...recentFacts, ...ftsFacts]
  const existingFactsText = dedupFacts.length > 0
    ? dedupFacts.map((f, i) => `[${i + 1}] id="${f.id}" ${f.content}`).join('\n')
    : '(none yet)'

  const userContent =
    `Assistant reply to analyze:\n${assistantReply}\n\n` +
    `Existing facts:\n${existingFactsText}`

  // §2.3: Extraction prompt
  const systemPrompt =
    `You extract and maintain a concise fact list about a language ` +
    `learner. Each fact is one specific, memorable personal detail ` +
    `(≤120 characters, in English, one grammatically consistent clause).\n\n` +
    `Fact format rules:\n` +
    `- Use simple declarative sentences with a clear subject: ` +
    `"Studies German at A1 level." "Has a dog named Rex." "Works as a teacher."\n` +
    `- Do NOT mix a gerund phrase with a finite verb in the same clause. ` +
    `Wrong: "Learning German and practices greetings." ` +
    `Right: "Learning German; has practised basic greetings."\n\n` +
    `Selection rules:\n` +
    `- Extract only specific, stable personal facts (names, pets, ` +
    `hobbies, jobs, family, interests). Not preferences for the ` +
    `current lesson.\n` +
    `- Use gerund phrase form for every fact: "Learning German.", ` +
    `"Interested in hiking.", "Has a dog named Max." — never mix ` +
    `verb forms in a single fact (e.g. NOT "Learning German and ` +
    `practices greetings.").\n` +
    `- For each candidate: check existing facts. If a matching fact ` +
    `exists, update it; if not, add it; if redundant, ignore.\n` +
    `- Return JSON: { "add": ["..."], "update": [{"id":"...", ` +
    `"content":"..."}], "ignore": [] }\n` +
    `- Maximum 2 new facts per extraction run.\n` +
    `- Never invent; extract only from the reply text provided.`

  const resp = await anthropic.messages.create({
    model: 'claude-haiku-4-5',
    max_tokens: 200,
    system: systemPrompt,
    messages: [{ role: 'user', content: userContent }],
  })

  const rawText = resp.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim()

  let parsed: ExtractionOutput
  try {
    // Extract JSON from the response (may have surrounding text)
    const jsonMatch = rawText.match(/\{[\s\S]*\}/)
    if (!jsonMatch) return
    parsed = JSON.parse(jsonMatch[0]) as ExtractionOutput
  } catch {
    return
  }

  // Insert new facts (unbounded table — no eviction; injection cap N=10 stays)
  for (const content of (parsed.add ?? []).slice(0, 2)) {
    if (!content || typeof content !== 'string') continue
    const id = crypto.randomUUID()
    await db
      .prepare(
        `INSERT INTO user_facts (id, user_id, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(id, userId, content.slice(0, 120), now, now)
      .run()
      .catch(() => {})
  }

  // Update existing facts
  for (const upd of parsed.update ?? []) {
    if (!upd.id || !upd.content || typeof upd.content !== 'string') continue
    await db
      .prepare(
        `UPDATE user_facts
         SET content = ?, updated_at = ?
         WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
      )
      .bind(upd.content.slice(0, 120), now, upd.id, userId)
      .run()
      .catch(() => {})
  }
}

// ---- §4.3: System prompt facts block ----

/**
 * Format selected facts for injection into the system prompt §B section.
 * Returns empty string if no facts (don't add an empty section).
 */
export function buildFactsBlock(facts: UserFact[]): string {
  if (facts.length === 0) return ''
  const lines = facts.map((f) => `- ${f.content}`)
  return (
    `\n\nWhat you know about this person (reference only when naturally ` +
    `relevant — do not force them into every reply):\n${lines.join('\n')}`
  )
}

// ---- §4.5: Tool-result view trimming ----

/**
 * Trim large tool_result messages in the assembled context array before
 * sending to Claude. D1 rows are NEVER modified — only the view.
 *
 * Rules (§4.5):
 * - Only acknowledged results (at least one assistant turn follows in history)
 * - Only content > 200 characters
 * - Replace with a compact one-line summary
 */
export function trimToolResultsForContext(
  messages: Anthropic.MessageParam[],
): Anthropic.MessageParam[] {
  // Find indices of user messages containing tool_results that have
  // a following assistant message.
  return messages.map((msg, idx) => {
    if (msg.role !== 'user') return msg
    if (!Array.isArray(msg.content)) return msg

    // Check if there is any assistant turn AFTER this user message
    const hasFollowingAssistant = messages.slice(idx + 1).some(
      (m) => m.role === 'assistant',
    )
    if (!hasFollowingAssistant) return msg

    const trimmedContent = msg.content.map((block) => {
      if (block.type !== 'tool_result') return block
      const content = block.content
      if (!content) return block
      const contentStr = typeof content === 'string' ? content : JSON.stringify(content)
      if (contentStr.length <= 200) return block

      // Build a compact summary from the content
      const summary = summarizeToolResult(contentStr)
      return { ...block, content: summary }
    })

    return { ...msg, content: trimmedContent }
  })
}

// ---- memories_enabled flag ----

/**
 * Returns whether memory feature is enabled for the user.
 * Defaults to true (1) if the column is missing or the user row is not found.
 */
export async function getMemoriesEnabled(
  db: D1Database,
  userId: string,
): Promise<boolean> {
  try {
    const row = await db
      .prepare(`SELECT memories_enabled FROM users WHERE id = ?`)
      .bind(userId)
      .first<{ memories_enabled: number }>()
    if (!row) return true
    return row.memories_enabled !== 0
  } catch {
    return true
  }
}

/**
 * Set memories_enabled for the user (1 = on, 0 = off).
 * Off never deletes facts; they persist until the user deletes them.
 */
export async function setMemoriesEnabled(
  db: D1Database,
  userId: string,
  enabled: boolean,
): Promise<void> {
  await db
    .prepare(`UPDATE users SET memories_enabled = ? WHERE id = ?`)
    .bind(enabled ? 1 : 0, userId)
    .run()
}

function summarizeToolResult(raw: string): string {
  try {
    const obj = JSON.parse(raw) as Record<string, unknown>

    // quest_complete
    if (obj.type === 'quest_complete' || obj.quest_id) {
      const id = obj.quest_id ?? obj.id ?? 'unknown'
      const score = obj.score ?? ''
      const total = obj.total ?? ''
      const xp = obj.xp ?? ''
      if (score && total) return `Quest ${id} completed: score ${score}/${total}${xp ? `, +${xp} XP` : ''}`
      return `Quest ${id} completed`
    }

    // quests_list
    if (Array.isArray(obj.quests)) {
      const n = obj.quests.length
      const titles = (obj.quests as Array<{ id?: string; title?: string }>)
        .slice(0, 3).map((q) => q.title ?? q.id ?? '').filter(Boolean).join(', ')
      return `Quests available: ${n} quests${titles ? ` (${titles})` : ''}`
    }

    // quest_activate
    if (obj.type === 'quest_activate' || obj.activated) {
      const id = obj.quest_id ?? obj.id ?? 'unknown'
      return `Quest ${id} activated`
    }

    // Generic: first 60 chars
    return raw.slice(0, 60) + ' [trimmed]'
  } catch {
    return raw.slice(0, 60) + ' [trimmed]'
  }
}
