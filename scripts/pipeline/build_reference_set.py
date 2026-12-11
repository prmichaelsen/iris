#!/usr/bin/env python3
"""
Build 04-reference-set.yaml from 04-reference-labeled.yaml + originator corrections.

Usage:
    python3 build_reference_set.py <lang> <level>
    # e.g. python3 build_reference_set.py deu A1

Reads:
    pipeline-data/{lang}/{level}/04-reference-labeled.yaml
    pipeline-data/{lang}/{level}/04-reference-skim-reviewed.yaml  (optional)
Writes:
    pipeline-data/{lang}/{level}/04-reference-set.yaml
"""

import sys
from pathlib import Path
import yaml


def main():
    if len(sys.argv) != 3:
        print(f"Usage: {sys.argv[0]} <lang> <level>")
        sys.exit(1)

    lang = sys.argv[1]
    level = sys.argv[2]
    base = Path(f"pipeline-data/{lang}/{level}")

    labeled_path = base / "04-reference-labeled.yaml"
    reviewed_path = base / "04-reference-skim-reviewed.yaml"
    output_path = base / "04-reference-set.yaml"

    if not labeled_path.exists():
        print(f"ERROR: {labeled_path} not found. Run stage 4a first.")
        sys.exit(1)

    with open(labeled_path) as f:
        labeled = yaml.safe_load(f) or []

    # Build a map from canonical lemma key → entry.
    # The labeled file uses lemma as the key (may include pos/display suffix).
    labeled_by_lemma = {}
    for entry in labeled:
        lemma = entry.get("lemma", "")
        labeled_by_lemma[lemma] = dict(entry)
        labeled_by_lemma[lemma]["provenance"] = entry.get("provenance", "architect")

    # Apply originator corrections if present.
    corrections_applied = 0
    if reviewed_path.exists():
        with open(reviewed_path) as f:
            corrections = yaml.safe_load(f) or []

        for corr in corrections:
            orig_lemma = corr.get("lemma", "")
            new_chapter = corr.get("originator_chapter", "")
            if not orig_lemma or not new_chapter:
                continue

            # Find the matching entry — exact match first, then prefix.
            matched_key = None
            if orig_lemma in labeled_by_lemma:
                matched_key = orig_lemma
            else:
                # Try prefix match (e.g. "Geld [noun] (das Geld)" starts with "Geld")
                for key in labeled_by_lemma:
                    if key.startswith(orig_lemma) or orig_lemma.lower() in key.lower():
                        matched_key = key
                        break

            if matched_key:
                old_chapter = labeled_by_lemma[matched_key].get("chapter", "?")
                labeled_by_lemma[matched_key]["chapter"] = new_chapter
                labeled_by_lemma[matched_key]["provenance"] = "originator"
                labeled_by_lemma[matched_key]["originator_chapter"] = new_chapter
                labeled_by_lemma[matched_key]["architect_chapter"] = old_chapter
                corrections_applied += 1
                print(f"  Correction applied: {matched_key!r} → {new_chapter!r} (was {old_chapter!r})")
            else:
                print(f"  WARNING: No match found for correction lemma: {orig_lemma!r}")

    result = list(labeled_by_lemma.values())

    with open(output_path, "w") as f:
        f.write(f"# 04-reference-set.yaml — {lang.upper()} {level}\n")
        f.write(f"# Merged from 04-reference-labeled.yaml")
        if corrections_applied > 0:
            f.write(f" + {corrections_applied} originator correction(s)")
        f.write(f"\n# Total entries: {len(result)}\n\n")
        yaml.dump(result, f, allow_unicode=True, sort_keys=False)

    print(f"=== Reference set built: {lang} {level} ===")
    print(f"  {len(result)} entries, {corrections_applied} originator correction(s)")
    print(f"  Written: {output_path}")


if __name__ == "__main__":
    main()
