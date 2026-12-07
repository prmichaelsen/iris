#!/usr/bin/env python3
"""
Stage 4a — Build Reference Set for iris vocabulary chapter pipeline.

Usage:
    python3 stage4a_reference.py <lang> <level>
    # e.g. python3 stage4a_reference.py deu A1

Reads:
    pipeline-data/{lang}/{level}/01-extracted.json
    pipeline-data/{lang}/{level}/03-chapters-approved.yaml
Writes:
    pipeline-data/{lang}/{level}/04-reference-candidates.txt
    pipeline-data/{lang}/{level}/04-reference-labeled.yaml
    pipeline-data/{lang}/{level}/04-reference-skim.yaml

Requires:
    ANTHROPIC_API_KEY env var (or proxy at ANTHROPIC_BASE_URL)
    pyyaml: pip install pyyaml
    anthropic: pip install anthropic
"""

import json
import os
import random
import sys
import time
from pathlib import Path
import yaml
import anthropic

BATCH_SIZE = 25
TARGET_CANDIDATES = 150
MODEL = "claude-haiku-4-5"   # haiku is fast + cheap for labeling
SKIM_SIZE = 20


def load_json(path: Path) -> dict:
    with open(path) as f:
        return json.load(f)


def load_yaml(path: Path) -> dict:
    with open(path) as f:
        return yaml.safe_load(f)


def all_wortgruppen_members(extracted: dict) -> set:
    """Return all lemmata that are locked Wortgruppen members."""
    members = set()
    for group_members in extracted["wortgruppen"].values():
        members.update(group_members)
    return members


def select_candidates(
    extracted: dict,
    chapters: list[dict],
    locked_members: set,
    target: int = TARGET_CANDIDATES,
) -> list[dict]:
    """
    Select ~target non-Wortgruppen lemmata as reference candidates.
    Proportional allocation by chapter expected_words; floor 3, ceiling 25.
    Returns list of {lemma, display, pos} dicts.
    """
    all_lemmata = {
        e["lemma"]: e for e in extracted["lemmata"]
    }
    free_lemmata = {k: v for k, v in all_lemmata.items() if k not in locked_members}

    # Compute total expected_words across non-wortgruppe chapters.
    thema_chapters = [c for c in chapters if c.get("source") != "wortgruppe"]
    total_expected = sum(c.get("expected_words", 30) for c in thema_chapters)

    # Proportional allocation.
    allocations: list[dict] = []
    for ch in thema_chapters:
        exp = ch.get("expected_words", 30)
        alloc = max(3, min(25, round(target * exp / total_expected)))
        allocations.append({"chapter": ch, "count": alloc})

    # Pick words randomly from free pool for now (stage 4b will do boundary bias).
    free_pool = list(free_lemmata.values())
    random.shuffle(free_pool)

    selected: list[dict] = []
    used = set()
    for alloc in allocations:
        count = alloc["count"]
        picked = [w for w in free_pool if w["lemma"] not in used][:count]
        selected.extend(picked)
        used.update(w["lemma"] for w in picked)
        if len(used) >= target:
            break

    # Fill to target from remaining pool if needed.
    if len(selected) < target:
        remaining = [w for w in free_pool if w["lemma"] not in used]
        selected.extend(remaining[: target - len(selected)])

    return selected[:target]


def build_chapter_context(chapters: list[dict]) -> str:
    """Build the chapter list string for the prompt."""
    lines = ["Chapters:"]
    for ch in chapters:
        lines.append(f"  - {ch['name']}: {ch.get('description', '').strip()}")
    return "\n".join(lines)


def sanitize_yaml(raw: str) -> str:
    """
    Fix common YAML output issues from Claude:
    - Unquoted strings starting with a quote: reason: "word" is ...
    - Colon in unquoted value
    Replace with block-scalar style or single-quoted strings.
    """
    import re
    lines = raw.splitlines()
    out = []
    for line in lines:
        # Fix: reason: "word" ... (opening quote, text continues after closing quote)
        m = re.match(r'^(\s+reason:\s+)"(.+)"(.*)$', line)
        if m:
            prefix, word, rest = m.group(1), m.group(2), m.group(3)
            combined = (word + rest).replace("'", "''")
            line = f"{prefix}'{combined}'"
        out.append(line)
    return "\n".join(out)


def label_batch(
    client: anthropic.Anthropic,
    chapter_context: str,
    batch: list[dict],
) -> list[dict]:
    """
    Call Claude to label a batch of words.
    Returns list of {lemma, chapter, reason, confidence, second_choice}.
    """
    word_lines = []
    for w in batch:
        pos_str = f" [{w['pos']}]" if w.get("pos") else ""
        word_lines.append(f"  - {w['lemma']}{pos_str} ({w.get('display', w['lemma'])})")
    words_text = "\n".join(word_lines)

    system = (
        "You are a German language curriculum designer assigning vocabulary words "
        "to thematic learning chapters. For each lemma, assign it to exactly one chapter.\n"
        "Output a YAML list. Use plain (unquoted) strings for all fields — do NOT wrap "
        "values in double quotes. The fields for each entry are:\n"
        "  lemma:         the word as given\n"
        "  chapter:       verbatim chapter name from the list\n"
        "  reason:        one plain sentence, no quotes, explaining why this chapter fits\n"
        "  confidence:    0.0-1.0 (1.0 = no plausible alternative; 0.5 = genuinely ambiguous)\n"
        "  second_choice: next-best chapter name, or null\n"
        "Apply chapter descriptions strictly. Output valid YAML only — a list of entries, "
        "no markdown fences, no explanations outside the YAML."
    )

    user = f"{chapter_context}\n\nWords to assign:\n{words_text}"

    for attempt in range(3):
        try:
            resp = client.messages.create(
                model=MODEL,
                max_tokens=2500,
                system=system,
                messages=[{"role": "user", "content": user}],
            )
            raw = resp.content[0].text.strip()
            # Strip markdown fences if present.
            if raw.startswith("```"):
                raw = "\n".join(raw.splitlines()[1:])
            if raw.endswith("```"):
                raw = raw.rsplit("```", 1)[0]
            # Sanitize common YAML issues.
            raw = sanitize_yaml(raw)
            parsed = yaml.safe_load(raw)
            if isinstance(parsed, list):
                return parsed
            print(f"  Unexpected YAML shape (attempt {attempt+1}): {type(parsed)}")
        except Exception as e:
            print(f"  Batch error (attempt {attempt+1}): {e}")
            if attempt < 2:
                time.sleep(2)
    return []


def build_skim(
    labeled: list[dict],
    chapters: list[dict],
    target: int = SKIM_SIZE,
) -> list[dict]:
    """
    Sample ~target entries for originator skim.
    Stratify by chapter (proportional, min 1, max 3).
    Prefer entries with lowest confidence within each chapter.
    """
    by_chapter: dict[str, list[dict]] = {}
    for entry in labeled:
        ch = entry.get("chapter", "unknown")
        by_chapter.setdefault(ch, []).append(entry)

    # Sort each chapter's entries by confidence ascending.
    for ch in by_chapter:
        by_chapter[ch].sort(key=lambda e: e.get("confidence", 0.5))

    # Allocate slots proportionally.
    thema_chapters = [c for c in chapters if c.get("source") != "wortgruppe"]
    total_expected = sum(c.get("expected_words", 30) for c in thema_chapters)
    skim: list[dict] = []
    used_lemmata: set[str] = set()

    for ch in thema_chapters:
        ch_name = ch["name"]
        entries = by_chapter.get(ch_name, [])
        exp = ch.get("expected_words", 30)
        alloc = max(1, min(3, round(target * exp / total_expected)))
        picked = [e for e in entries if e.get("lemma") not in used_lemmata][:alloc]
        skim.extend(picked)
        used_lemmata.update(e.get("lemma", "") for e in picked)
        if len(skim) >= target:
            break

    # Fill remaining slots with lowest-confidence entries not already included.
    if len(skim) < target:
        remaining = sorted(
            [e for e in labeled if e.get("lemma") not in used_lemmata],
            key=lambda e: e.get("confidence", 0.5),
        )
        skim.extend(remaining[: target - len(skim)])

    return skim[:target]


def main():
    if len(sys.argv) != 3:
        print(f"Usage: {sys.argv[0]} <lang> <level>")
        sys.exit(1)

    lang = sys.argv[1]
    level = sys.argv[2]
    base = Path(f"pipeline-data/{lang}/{level}")

    extracted_path = base / "01-extracted.json"
    approved_path = base / "03-chapters-approved.yaml"
    candidates_path = base / "04-reference-candidates.txt"
    labeled_path = base / "04-reference-labeled.yaml"
    skim_path = base / "04-reference-skim.yaml"

    if not extracted_path.exists():
        print(f"ERROR: {extracted_path} not found. Run stage 1 first.")
        sys.exit(1)
    if not approved_path.exists():
        print(f"ERROR: {approved_path} not found. Originator must approve stage 3 first.")
        sys.exit(1)

    print(f"=== Stage 4a: {lang} {level} ===")

    extracted = load_json(extracted_path)
    approved = load_yaml(approved_path)
    chapters = approved["chapters"]

    print(f"  Loaded {len(extracted['lemmata'])} lemmata")
    print(f"  {len(chapters)} chapters")

    locked = all_wortgruppen_members(extracted)
    print(f"  {len(locked)} locked Wortgruppen members (pre-assigned)")

    # Stage 4a — Step 1: Select reference candidates.
    print(f"\n  Selecting ~{TARGET_CANDIDATES} reference candidates...")
    candidates = select_candidates(extracted, chapters, locked)
    print(f"  Selected {len(candidates)} candidates")

    # Write candidates file.
    with open(candidates_path, "w") as f:
        for c in candidates:
            pos_str = f" [{c['pos']}]" if c.get("pos") else ""
            f.write(f"{c['lemma']}{pos_str}\n")
    print(f"  Written: {candidates_path}")

    # Stage 4a — Step 2: Label with Claude in batches.
    if labeled_path.exists():
        print(f"\n  {labeled_path} exists — loading cached labels.")
        with open(labeled_path) as f:
            labeled = yaml.safe_load(f) or []
    else:
        client = anthropic.Anthropic()
        chapter_context = build_chapter_context(chapters)
        batches = [candidates[i:i + BATCH_SIZE] for i in range(0, len(candidates), BATCH_SIZE)]
        print(f"\n  Labeling {len(candidates)} candidates in {len(batches)} batches...")
        labeled: list[dict] = []
        for i, batch in enumerate(batches):
            print(f"  Batch {i+1}/{len(batches)}: {[w['lemma'] for w in batch[:3]]}...")
            results = label_batch(client, chapter_context, batch)
            # Merge lemma back (Claude may omit it or rename it).
            for j, entry in enumerate(results):
                if "lemma" not in entry and j < len(batch):
                    entry["lemma"] = batch[j]["lemma"]
                entry["provenance"] = "architect"
            labeled.extend(results)
            time.sleep(0.5)

        with open(labeled_path, "w") as f:
            yaml.dump(labeled, f, allow_unicode=True, sort_keys=False)
        print(f"  Written: {labeled_path} ({len(labeled)} entries)")

    # Stage 4a — Step 3: Build skim for originator review.
    print(f"\n  Building {SKIM_SIZE}-word skim for originator review...")
    skim = build_skim(labeled, chapters)
    with open(skim_path, "w") as f:
        f.write("# Stage 4a skim — originator review\n")
        f.write(f"# {lang.upper()} {level}: {len(skim)} words sampled from {len(labeled)} labeled\n")
        f.write("# Review each entry. If you disagree, write to 04-reference-skim-reviewed.yaml:\n")
        f.write("#   - lemma: <word>\n")
        f.write("#     architect_chapter: <chapter from this file>\n")
        f.write("#     originator_chapter: <your preferred chapter>\n")
        f.write("#     note: <optional reason>\n")
        f.write("# Omitting a word = architect label accepted.\n\n")
        yaml.dump(skim, f, allow_unicode=True, sort_keys=False)
    print(f"  Written: {skim_path}")
    print(f"\n=== Stage 4a complete: {lang} {level} ===")
    print(f"  Review {skim_path} and write corrections to 04-reference-skim-reviewed.yaml")
    print(f"  Then run stage4b_assign.py {lang} {level}")


if __name__ == "__main__":
    main()
