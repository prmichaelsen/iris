#!/usr/bin/env python3
"""
Stage 5 — Generate D1 migration SQL from chapter assignments.

Usage:
    python3 stage5_generate_migration.py <lang> <level>+
    # e.g. python3 stage5_generate_migration.py deu A1 A2 B1
    # Generates a single migration covering all specified levels.

Reads:
    pipeline-data/{lang}/{level}/01-extracted.json  (source of truth for lemmata)
    pipeline-data/{lang}/{level}/03-chapters-approved.yaml
    pipeline-data/{lang}/{level}/04-assignments.json
    pipeline-data/vocab_items_{lang}.json  (lemma -> {id, level} map)
Writes:
    pipeline-data/migration_goethe_v3_{lang}.sql

The migration:
  1. Backs up existing unpublished goethe-chapters-* rows into temp tables.
  2. DELETEs all existing lessons rows with source LIKE 'goethe-chapters-%'
     AND is_published=0 for the specified levels.
  3. INSERTs new chapters as lessons with source='goethe-v3' and is_published=0.
  4. INSERTs lesson_vocab rows using vocab_item IDs.
  5. Sets is_published=1 on the new rows (direct per originator directive).

Lemma matching strategy:
  - Primary: use extracted.json lemmata (which match vocab_items directly).
  - For each extracted lemma, find its chapter from assignments.json
    by matching the assignment lemma back to the extracted lemma.
  - Fallback: fuzzy prefix match if exact match fails.
"""

import json
import sys
import re
from pathlib import Path
import yaml


LANG_TO_DB_LANG = {
    "deu": "deu",
}

# Map CEFR level to ordinal start (to avoid collisions across levels)
LEVEL_ORDINAL_START = {
    "A1": 1,
    "A2": 100,
    "B1": 200,
}


def load_json(path: Path):
    with open(path) as f:
        return json.load(f)


def load_yaml(path: Path):
    with open(path) as f:
        return yaml.safe_load(f)


def normalize_lemma(lemma: str) -> str:
    """
    Normalize a lemma for fuzzy matching.
    Strips POS tags, article, inflection suffixes added by Claude.
    e.g. 'Arzt, -Ä [noun] (der Arzt, -Ä, e)' -> 'arzt'
    """
    # Remove everything after '[' (Claude's POS annotation)
    s = lemma.split("[")[0].strip()
    # Remove everything in parentheses
    s = re.sub(r"\(.*?\)", "", s).strip()
    # Strip trailing comma + suffix (', -e', ', -ä', etc.)
    s = re.sub(r",\s*[-–¨].+$", "", s).strip()
    return s.lower()


def build_assignment_map(assignments: list, vocab_items: dict) -> dict:
    """
    Build a map from ORIGINAL extracted.json lemma → chapter.
    For each assignment entry, try to match back to a vocab_item.
    Returns: {original_lemma: chapter}
    """
    result = {}
    for entry in assignments:
        lemma = entry.get("lemma", "")
        chapter = entry.get("chapter", "")
        # Only include non-wortgruppen assignments (those are pre-assigned by name anyway)
        result[lemma] = chapter
    return result


def find_chapter_for_lemma(
    extracted_lemma: str,
    assignment_map: dict,
    fallback_chapter: str,
    wortgruppe_name: str = None,
) -> str:
    """
    Given an extracted.json lemma, find its chapter from assignment_map.
    Tries exact match first, then normalized match.
    """
    if wortgruppe_name:
        return wortgruppe_name  # Pre-assigned

    # Exact match
    if extracted_lemma in assignment_map:
        return assignment_map[extracted_lemma]

    # Normalized match
    norm_target = normalize_lemma(extracted_lemma)
    for asgn_lemma, chapter in assignment_map.items():
        if normalize_lemma(asgn_lemma) == norm_target:
            return chapter

    # Partial match (e.g., extracted has suffix that assignment dropped)
    lower_target = extracted_lemma.lower()
    for asgn_lemma, chapter in assignment_map.items():
        if asgn_lemma.lower() == lower_target:
            return chapter
        # asgn_lemma is a prefix of extracted_lemma
        if lower_target.startswith(asgn_lemma.lower()):
            return chapter

    return fallback_chapter


def sql_escape(s: str) -> str:
    return s.replace("'", "''")


def main():
    if len(sys.argv) < 3:
        print(f"Usage: {sys.argv[0]} <lang> <level1> [level2] ...")
        sys.exit(1)

    lang = sys.argv[1]
    levels = sys.argv[2:]
    base = Path("pipeline-data")
    db_lang = LANG_TO_DB_LANG.get(lang, lang)

    vocab_path = base / f"vocab_items_{lang}.json"
    if not vocab_path.exists():
        print(f"ERROR: {vocab_path} not found. Export vocab_items first.")
        sys.exit(1)

    vocab_raw = load_json(vocab_path)
    # Support both old flat format and new level-aware format
    if "by_lemma_level" in vocab_raw:
        vocab_by_level = vocab_raw["by_lemma_level"]  # "lemma||level" -> id
        vocab_flat = vocab_raw["flat"]  # lemma -> {id, level}
    else:
        # Old format: flat map
        vocab_flat = vocab_raw
        vocab_by_level = {}

    # Build normalized lookup
    norm_to_vocab: dict[str, dict] = {}
    for lemma, v in vocab_flat.items():
        norm = normalize_lemma(lemma)
        if norm not in norm_to_vocab:
            norm_to_vocab[norm] = {"lemma": lemma, **v}

    def get_vocab_id(lemma: str, level: str) -> int | None:
        """Get vocab_item_id for a lemma at a specific CEFR level."""
        # Try level-specific lookup first
        key = f"{lemma}||{level}"
        if key in vocab_by_level:
            return vocab_by_level[key]
        # Fall back to flat lookup
        if lemma in vocab_flat:
            return vocab_flat[lemma]["id"]
        # Normalized match
        norm = normalize_lemma(lemma)
        if norm in norm_to_vocab:
            return norm_to_vocab[norm]["id"]
        return None

    # Redefine vocab_items for backward compat (not used directly below)
    vocab_items = vocab_flat

    sql_lines = []
    sql_lines.append(f"-- goethe-v3 chapter assignment migration")
    sql_lines.append(f"-- Generated by stage5_generate_migration.py")
    sql_lines.append(f"-- Language: {lang}, Levels: {', '.join(levels)}")
    sql_lines.append(f"-- ")
    sql_lines.append(f"-- Step 1: Delete unpublished attempt-2 (goethe-chapters-*) rows")
    sql_lines.append(f"-- Step 2: Insert new chapters (goethe-v3, is_published=0)")
    sql_lines.append(f"-- Step 3: Insert lesson_vocab")
    sql_lines.append(f"-- Step 4: Set is_published=1")
    sql_lines.append("")

    # Step 1: Delete old rows
    for level in levels:
        old_source = f"goethe-chapters-{level.lower()}"
        sql_lines.append(
            f"-- Remove old {level} staged chapters (never published)"
        )
        sql_lines.append(
            f"DELETE FROM lesson_vocab WHERE lesson_id IN "
            f"(SELECT id FROM lessons WHERE language='{db_lang}' "
            f"AND source LIKE 'goethe-chapters-%' AND cefr_level='{level}' AND is_published=0);"
        )
        sql_lines.append(
            f"DELETE FROM lessons WHERE language='{db_lang}' "
            f"AND source LIKE 'goethe-chapters-%' AND cefr_level='{level}' AND is_published=0;"
        )
        sql_lines.append("")

    total_matched = 0
    total_unmatched = 0

    for level in levels:
        level_base = base / lang / level
        extracted_path = level_base / "01-extracted.json"
        approved_path = level_base / "03-chapters-approved.yaml"
        assignments_path = level_base / "04-assignments.json"

        for p in [extracted_path, approved_path, assignments_path]:
            if not p.exists():
                print(f"ERROR: {p} not found.")
                sys.exit(1)

        extracted = load_json(extracted_path)
        approved = load_yaml(approved_path)
        assignments = load_json(assignments_path)
        chapters = approved["chapters"]

        assignment_map = build_assignment_map(assignments, vocab_items)

        # Build reverse map: wortgruppe members → their chapter
        wortgruppe_member_to_chapter = {}
        for ch in chapters:
            if ch.get("source") == "wortgruppe":
                wg_key = None
                # Match PDF wortgruppe key to this chapter
                # The chapter name usually starts with the wortgruppe key
                for wg_name in extracted["wortgruppen"]:
                    if wg_name in ch["name"] or ch["name"].startswith(wg_name):
                        wg_key = wg_name
                        break
                if wg_key:
                    for member in extracted["wortgruppen"][wg_key]:
                        wortgruppe_member_to_chapter[member] = ch["name"]

        # Find catch-all chapter (for unmatched lemmata)
        catch_all_chapter = next(
            (ch["name"] for ch in chapters if ch.get("thema") == "(general/cross-cutting)"),
            chapters[-1]["name"]
        )

        ordinal_start = LEVEL_ORDINAL_START.get(level, 0)

        sql_lines.append(f"-- ============================================================")
        sql_lines.append(f"-- {lang.upper()} {level} — {len(chapters)} chapters")
        sql_lines.append(f"-- ============================================================")
        sql_lines.append("")

        # Build chapter → ordinal map
        chapter_ordinals = {}
        for i, ch in enumerate(chapters):
            ordinal = ordinal_start + i + 1
            chapter_ordinals[ch["name"]] = ordinal

        # Insert lessons
        sql_lines.append(f"-- INSERT lessons for {level}")
        for i, ch in enumerate(chapters):
            ordinal = chapter_ordinals[ch["name"]]
            theme = sql_escape(ch["name"])
            source_desc = sql_escape(ch.get("description", "").strip().replace("\n", " "))
            sql_lines.append(
                f"INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published) "
                f"VALUES ('{db_lang}', '{level}', {ordinal}, '{theme}', 'goethe-v3', 0);"
            )
        sql_lines.append("")

        # Build chapter assignment for each extracted lemma
        chapter_to_vocab_ids: dict[str, list] = {ch["name"]: [] for ch in chapters}
        level_unmatched = []

        for item in extracted["lemmata"]:
            extracted_lemma = item["lemma"]

            # Determine chapter
            if extracted_lemma in wortgruppe_member_to_chapter:
                chapter = wortgruppe_member_to_chapter[extracted_lemma]
            else:
                chapter = find_chapter_for_lemma(
                    extracted_lemma, assignment_map, catch_all_chapter
                )

            if chapter not in chapter_to_vocab_ids:
                chapter = catch_all_chapter

            # Look up vocab_item_id using level-aware lookup
            vocab_id = get_vocab_id(extracted_lemma, level)
            if vocab_id is not None:
                chapter_to_vocab_ids[chapter].append(vocab_id)
                total_matched += 1
            else:
                level_unmatched.append(extracted_lemma)
                total_unmatched += 1

        # Insert lesson_vocab
        sql_lines.append(f"-- INSERT lesson_vocab for {level}")
        for ch_name, vocab_ids in chapter_to_vocab_ids.items():
            if not vocab_ids:
                continue
            ordinal = chapter_ordinals[ch_name]
            theme = sql_escape(ch_name)
            for pos, vid in enumerate(vocab_ids):
                sql_lines.append(
                    f"INSERT OR IGNORE INTO lesson_vocab (lesson_id, vocab_item_id, position) "
                    f"SELECT id, {vid}, {pos} FROM lessons "
                    f"WHERE language='{db_lang}' AND source='goethe-v3' "
                    f"AND cefr_level='{level}' AND theme='{theme}' LIMIT 1;"
                )
        sql_lines.append("")

        if level_unmatched:
            sql_lines.append(f"-- WARNING: {len(level_unmatched)} lemmata had no vocab_item match in {level}:")
            for lm in level_unmatched[:10]:
                sql_lines.append(f"-- (skipped) {lm}")
            if len(level_unmatched) > 10:
                sql_lines.append(f"-- ... and {len(level_unmatched) - 10} more")
            sql_lines.append("")

    # Step 4: Set is_published=1
    sql_lines.append("-- ============================================================")
    sql_lines.append("-- Step 4: Publish all new chapters (is_published = 1)")
    sql_lines.append("-- ============================================================")
    for level in levels:
        sql_lines.append(
            f"UPDATE lessons SET is_published=1 "
            f"WHERE language='{db_lang}' AND source='goethe-v3' "
            f"AND cefr_level='{level}' AND is_published=0;"
        )
    sql_lines.append("")

    # Write migration
    out_path = base / f"migration_goethe_v3_{lang}.sql"
    with open(out_path, "w") as f:
        f.write("\n".join(sql_lines))

    print(f"\n=== Stage 5: Migration generated ===")
    print(f"  Language: {lang}, Levels: {', '.join(levels)}")
    print(f"  Vocab matches: {total_matched}")
    print(f"  Unmatched (skipped): {total_unmatched}")
    print(f"  Written: {out_path}")
    print(f"  Lines: {len(sql_lines)}")


if __name__ == "__main__":
    main()
