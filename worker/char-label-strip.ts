/**
 * char-label-strip.ts — Strip "[Name:] " character labels and inline
 * markdown (`**...**`, `*...*`) from assistant output text.
 *
 * stripLeadingCharLabel: used for one-time D1 data repair — strips the
 * leading "[Name:] " label that was persisted into stored assistant
 * messages after commit 6c7fa02 (2026-12-03).
 *
 * stripInlineMarkdown: strips `*` markdown markers from text before
 * streaming display, TTS, and storage.  The system prompt says
 * "no markdown, no asterisks" but the LLM occasionally outputs them.
 */

// ---- Label stripping (D1 repair) ----

/**
 * Strip a leading "[Name:] " label from a complete string.
 * Strips all leading occurrences (handles "[Karl:] [Karl:] text").
 * Returns the string unchanged if no label is found.
 */
export function stripLeadingCharLabel(text: string): string {
  let s = text
  // Strip repeated occurrences (double-prefix bug produces "[K:] [K:] text").
  for (;;) {
    if (!s.startsWith('[')) break
    const closeIdx = s.indexOf('] ')
    if (closeIdx < 1 || closeIdx > 50) break
    s = s.slice(closeIdx + 2)
  }
  return s
}

// ---- Inline markdown stripping ----

/**
 * Strip `**...**` and `*...*` emphasis markers from text.
 * Also removes any residual stray `*` not part of a matched pair.
 * Applied per-delta in both C and T1 streaming paths so asterisks
 * never reach the client, TTS, or D1 storage.
 */
export function stripInlineMarkdown(text: string): string {
  // Remove bold (**...**) first (must precede single-star removal).
  // Then remove italic (*...*).
  // Finally, remove any residual stray asterisks.
  return text
    .replace(/\*\*([^*]*)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\*/g, '')
}
