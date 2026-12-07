/**
 * emoji-strip.ts — deterministic emoji removal for iris assistant output.
 *
 * Problem: the system prompt says "No emoji" but character/quest prompts may
 * dilute or override that rule. This module provides a code-level backstop that
 * strips emoji from every piece of assistant text before it is streamed to the
 * client, stored in D1, or sent to TTS.
 *
 * What is stripped:
 *   - Unicode Extended_Pictographic (covers all current and future emoji)
 *   - Regional indicator pairs (flag emoji, U+1F1E0–U+1F1FF)
 *   - Emoji variation selector U+FE0F (makes ☎ → ☎️ etc.)
 *   - Zero-width joiner U+200D and skin-tone modifiers U+1F3FB–U+1F3FF
 *     (so ZWJ sequences like 👨‍👩‍👧 and 👋🏾 are removed cleanly)
 *   - Surrounding double-spaces left by removal are collapsed to single spaces.
 *
 * What is NOT stripped:
 *   - Ordinary letters, digits, punctuation
 *   - Umlauts (ä ö ü Ä Ö Ü ß) and other Latin extended characters
 *   - Non-Latin scripts (Japanese, Korean, Chinese, Arabic, etc.)
 *   - Mathematical symbols, currency signs, arrows (non-pictographic)
 *
 * Streaming safety:
 *   EmojiStripBuffer buffers a trailing Unicode "tail" that could be part of an
 *   in-flight sequence (high surrogate, regional indicator, ZWJ + pending char,
 *   skin-tone modifier). Call flush() to drain the buffer after the stream ends.
 *   See unit tests in tests/emoji-strip.test.ts for split-delta scenarios.
 */

// Match any character / codepoint that is part of an emoji sequence:
//   - Extended_Pictographic: covers current emoji chars (U+2194..U+1FA9F and beyond)
//   - Regional indicators: U+1F1E0–U+1F1FF (flag pairs)
//   - Variation selector-16: U+FE0F (turns text presentation into emoji)
//   - Zero-width joiner: U+200D (joins emoji into sequences like family emoji)
//   - Skin-tone modifiers: U+1F3FB–U+1F3FF
//
// JavaScript's /u flag and \p{Extended_Pictographic} handle this cleanly.
const EMOJI_RE = /\p{Extended_Pictographic}[\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}]*/gu

// Regional indicator pair (flag emoji): two consecutive U+1F1E0–U+1F1FF chars.
const FLAG_RE = /[\u{1F1E0}-\u{1F1FF}]{2}/gu

// Stray joiners / modifiers left after removing the base character.
const STRAY_RE = /[\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu

// Collapse double (or more) spaces that remain after stripping.
const MULTI_SPACE_RE = /  +/g

/**
 * Strip all emoji from a fully-assembled string.
 * Safe to call on arbitrary text; non-emoji chars pass through unchanged.
 */
export function stripEmoji(text: string): string {
  let s = text
  s = s.replace(EMOJI_RE, '')
  s = s.replace(FLAG_RE, '')
  s = s.replace(STRAY_RE, '')
  s = s.replace(MULTI_SPACE_RE, ' ')
  return s
}

// High-surrogate range: U+D800–U+DBFF (first half of a surrogate pair)
// A delta ending with a high surrogate is incomplete and must be held.
const HIGH_SURROGATE_RE = /[\uD800-\uDBFF]$/

// A delta ending with a regional indicator (U+1F1E0–U+1F1FF in UTF-16 is a
// surrogate pair 🇠–🇿). The low-surrogate range for
// regional indicators is \uDDE0–\uDDFF.
const REGIONAL_INDICATOR_LOW_RE = /\uD83C[\uDDE0-\uDDFF]$/

// A delta ending with ZWJ means the next char could be part of the sequence.
const ENDS_WITH_ZWJ_RE = /‍$/

/**
 * Streaming emoji stripper.
 *
 * Usage:
 *   const buf = new EmojiStripBuffer()
 *   for (const delta of deltas) {
 *     const safe = buf.push(delta)
 *     if (safe) emit(safe)
 *   }
 *   const tail = buf.flush()
 *   if (tail) emit(tail)
 */
export class EmojiStripBuffer {
  private held = ''

  /**
   * Push the next streaming delta. Returns the stripped text that is safe to
   * emit now, or '' if the entire delta was absorbed into the hold buffer.
   *
   * The buffer holds back any trailing fragment that might be continued in the
   * next delta (high surrogate, regional indicator, ZWJ) until more data
   * arrives to resolve it.
   */
  push(delta: string): string {
    const combined = this.held + delta
    this.held = ''

    // Check if the combined text ends with an incomplete sequence that must
    // be held until the next delta arrives.
    if (
      HIGH_SURROGATE_RE.test(combined) ||
      REGIONAL_INDICATOR_LOW_RE.test(combined) ||
      ENDS_WITH_ZWJ_RE.test(combined)
    ) {
      // Hold the last 2–4 characters where the partial sequence lives.
      // We hold up to 4 chars to cover surrogate pair (2) + ZWJ (1) + base (1).
      const holdLen = Math.min(combined.length, 4)
      this.held = combined.slice(-holdLen)
      const toEmit = combined.slice(0, combined.length - holdLen)
      return stripEmoji(toEmit)
    }

    return stripEmoji(combined)
  }

  /**
   * Flush the internal buffer at stream end. Returns any remaining stripped
   * text. After flush(), the buffer is reset and may be reused.
   */
  flush(): string {
    const remaining = this.held
    this.held = ''
    return stripEmoji(remaining)
  }
}
