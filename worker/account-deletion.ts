/**
 * In-app account deletion (L/A1, Apple 5.1.1(v)).
 *
 * The users row is kept but emptied of personal data, because the billing
 * rows that must be retained for accounting reference it. Every other row
 * that belongs to the user is deleted. tests/account-deletion.test.ts fails
 * when a new table with user data is in neither list below.
 */

const OWN_CONVERSATIONS = 'SELECT id FROM conversations WHERE user_id = ?1'
const OWN_MESSAGES = `SELECT id FROM messages WHERE conversation_id IN (${OWN_CONVERSATIONS})`

/**
 * Apple's reviewers sign in with this account (A4). It is kept: nothing may
 * delete it, including the reviewer trying the Delete account button.
 */
export const PROTECTED_EMAILS: ReadonlySet<string> = new Set(['appreview@askiris.chat'])

/** Path on the user's Durable Object that closes their open connections. */
export const ACCOUNT_DELETED_DO_PATH = '/account-deleted'

/** [table, rows of user ?1], children before parents. */
export const DELETED_TABLES: ReadonlyArray<readonly [string, string]> = [
  ['widget_answers', `widget_session_id IN (SELECT id FROM widget_sessions WHERE conversation_id IN (${OWN_CONVERSATIONS}))`],
  ['widget_sessions', `conversation_id IN (${OWN_CONVERSATIONS})`],
  ['pronunciation_check_attempts', `session_id IN (SELECT id FROM pronunciation_check_sessions WHERE conversation_id IN (${OWN_CONVERSATIONS}))`],
  ['pronunciation_check_sessions', `conversation_id IN (${OWN_CONVERSATIONS})`],
  ['translate_swap_cache', `message_id IN (${OWN_MESSAGES})`],
  ['messages', `conversation_id IN (${OWN_CONVERSATIONS})`],
  ['conversations', 'user_id = ?1'],
  ['quiz_answers', 'attempt_id IN (SELECT id FROM quiz_attempts WHERE user_id = ?1)'],
  ['quiz_attempts', 'user_id = ?1'],
  ['fairy_tale_turns', 'fairy_tale_id IN (SELECT id FROM user_fairy_tales WHERE user_id = ?1)'],
  ['user_fairy_tales', 'user_id = ?1'],
  ['character_interactions', 'user_id = ?1'],
  ['pen_pal_letters', 'user_id = ?1'],
  ['point_transactions', 'user_id = ?1'],
  ['user_badges', 'user_id = ?1'],
  ['user_character_relationships', 'user_id = ?1'],
  ['user_collectibles', 'user_id = ?1'],
  ['user_fotos', 'user_id = ?1'],
  ['user_pen_pals', 'user_id = ?1'],
  ['user_points', 'user_id = ?1'],
  ['user_quests', 'user_id = ?1'],
  ['user_regions', 'user_id = ?1'],
  ['vocab_mastery', 'user_id = ?1'],
  ['user_progress', 'user_id = ?1'],
  ['grammar_progress', 'user_id = ?1'],
  ['race_runs', 'user_id = ?1'],
  ['user_facts', 'user_id = ?1'],
  ['user_lesson_progress', 'user_id = ?1'],
  ['user_script_preferences', 'user_id = ?1'],
  ['user_study_list', 'user_id = ?1'],
  ['user_vocab_progress', 'user_id = ?1'],
  ['xp_events', 'user_id = ?1'],
  ['feedback', 'user_id = ?1'],
  ['problem_reports', 'user_id = ?1'],
  ['client_logs', 'user_id = ?1'],
  ['weblab_exposures', 'entity_id = ?1'],
  ['weblab_entity_grants', 'entity_id = ?1'],
  ['weblab_email_overrides', 'email = (SELECT email FROM users WHERE id = ?1)'],
  ['auth_rate_limits', "key = 'tts_user:' || ?1"],
  ['password_reset_tokens', 'user_id = ?1'],
  ['email_confirmation_tokens', 'user_id = ?1'],
  ['sessions', 'user_id = ?1'],
]

/** Tables with user data that stay, and why. */
export const RETAINED_TABLES: Readonly<Record<string, string>> = {
  users: 'Emptied of personal data; the billing rows reference it.',
  credit_ledger: 'Accounting record of credits granted, bought and spent.',
  credit_lots: 'Accounting record of purchases; unused credits bought by card are still refunded after 12 months.',
  turn_usage: 'What each charge in the ledger was for (counts only, no text).',
  live_calls: 'Billing record of live calls (times and cost, no text).',
  gemini_live_usage: 'Provider cost record (counts only, no text).',
  ai_consent_log: 'Proof of the consent given, kept with the pseudonymous id.',
  account_deletions: 'The record that this deletion happened.',
  // The search index of user_facts; its AFTER DELETE trigger empties it.
  user_facts_fts: 'Emptied by the trigger on user_facts.',
}

export async function deleteAccountData(db: D1Database, userId: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  await db.batch([
    ...DELETED_TABLES.map(([table, where]) => db.prepare(`DELETE FROM ${table} WHERE ${where}`).bind(userId)),
    db.prepare(
      `UPDATE users SET email = 'deleted-' || id || '@deleted.invalid', password_hash = 'deleted',
         email_verified_at = NULL, auto_comp_topup = 0, target_lang_code = NULL,
         target_lang_name = NULL, target_lang_english = NULL, tutorial_memory = NULL,
         ai_consent_version = 0, ai_consent_at = NULL, apple_account_token = NULL
       WHERE id = ?1`,
    ).bind(userId),
    db.prepare('INSERT OR REPLACE INTO account_deletions (user_id, requested_at, completed_at) VALUES (?1, ?2, ?2)')
      .bind(userId, now),
  ])
}
