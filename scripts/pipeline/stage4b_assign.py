#!/usr/bin/env python3
"""
Stage 4b — Bulk vocabulary chapter assignment.

Usage:
    python3 stage4b_assign.py <lang> <level>
    # e.g. python3 stage4b_assign.py deu A1

Reads:
    pipeline-data/{lang}/{level}/01-extracted.json
    pipeline-data/{lang}/{level}/03-chapters-approved.yaml
    pipeline-data/{lang}/{level}/04-reference-set.yaml
Writes:
    pipeline-data/{lang}/{level}/04-assignments.json
    pipeline-data/{lang}/{level}/04-validation.txt

Env:
    ANTHROPIC_API_KEY (required)

Procedure:
  1. Load extracted lemmata and chapters.
  2. Pre-assign Wortgruppen members (confidence=1.0, no Claude).
  3. Assign remaining lemmata via Claude in batches of 25.
  4. Validate against reference set (gate: >=90% agreement).
  5. Write assignments and validation report.
"""

import json
import os
import sys
import time
from pathlib import Path
import yaml
import anthropic

BATCH_SIZE = 25
MODEL = "claude-haiku-4-5"
AGREEMENT_GATE = 0.90


def load_json(path: Path) -> dict:
    with open(path) as f:
        return json.load(f)


def load_yaml(path: Path):
    with open(path) as f:
        return yaml.safe_load(f)


def all_wortgruppen_assignments(extracted: dict, chapter_names: set) -> dict:
    """
    Build pre-assigned entries for all Wortgruppen members.
    Maps PDF Wortgruppe key to the matching chapter name in 03-chapters-approved.
    """
    # Build a loose mapping: Wortgruppe key → chapter name
    # The PDF keys are like "Zahlen", "Farben" — chapter names add context.
    # Try exact substring match between chapter name and wortgruppe key.
    wg_to_chapter = {}
    for wg_key in extracted["wortgruppen"]:
        matched = None
        for ch_name in chapter_names:
            if wg_key in ch_name or ch_name.startswith(wg_key):
                matched = ch_name
                break
        if not matched:
            # Fallback: try case-insensitive
            for ch_name in chapter_names:
                if wg_key.lower() in ch_name.lower():
                    matched = ch_name
                    break
        wg_to_chapter[wg_key] = matched

    assignments = {}
    for wg_key, members in extracted["wortgruppen"].items():
        ch_name = wg_to_chapter.get(wg_key)
        for lemma in members:
            assignments[lemma] = {
                "lemma": lemma,
                "chapter": ch_name or wg_key,
                "confidence": 1.0,
                "second_choice": None,
                "reason": f"Locked Wortgruppe member: {wg_key}",
                "provenance": "wortgruppe",
            }
    return assignments


def build_chapter_context(chapters: list[dict]) -> str:
    lines = ["Chapters:"]
    for ch in chapters:
        lines.append(f"  - {ch['name']}: {ch.get('description', '').strip()}")
    return "\n".join(lines)


def sanitize_yaml(raw: str) -> str:
    import re
    lines = raw.splitlines()
    out = []
    for line in lines:
        m = re.match(r'^(\s+reason:\s+)"(.+)"(.*)$', line)
        if m:
            prefix, word, rest = m.group(1), m.group(2), m.group(3)
            combined = (word + rest).replace("'", "''")
            line = f"{prefix}'{combined}'"
        out.append(line)
    return "\n".join(out)


def assign_batch(
    client: anthropic.Anthropic,
    chapter_context: str,
    batch: list[dict],
    chapter_names: set,
) -> list[dict]:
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
                max_tokens=4000,
                system=system,
                messages=[{"role": "user", "content": user}],
            )
            raw = resp.content[0].text.strip()
            if raw.startswith("```"):
                raw = "\n".join(raw.splitlines()[1:])
            if raw.endswith("```"):
                raw = raw.rsplit("```", 1)[0]
            raw = sanitize_yaml(raw)
            parsed = yaml.safe_load(raw)
            if isinstance(parsed, list):
                # Validate chapter names and fix any that are close matches
                for entry in parsed:
                    ch = entry.get("chapter", "")
                    if ch not in chapter_names:
                        # Try fuzzy match
                        lower_ch = ch.lower()
                        for valid_ch in chapter_names:
                            if lower_ch in valid_ch.lower() or valid_ch.lower() in lower_ch:
                                entry["chapter"] = valid_ch
                                break
                return parsed
            print(f"  Unexpected YAML shape (attempt {attempt+1}): {type(parsed)}")
        except Exception as e:
            print(f"  Batch error (attempt {attempt+1}): {e}")
            if attempt < 2:
                time.sleep(2)
    return []


def validate_against_reference(
    assignments: dict,
    reference: list[dict],
) -> tuple[float, list[dict]]:
    """
    Compare assignments against reference set.
    Returns (agreement_rate, mismatches).
    """
    total = 0
    agreements = 0
    mismatches = []

    for ref_entry in reference:
        lemma = ref_entry.get("lemma", "")
        ref_chapter = ref_entry.get("chapter", "")
        if lemma not in assignments:
            continue
        total += 1
        assigned_chapter = assignments[lemma].get("chapter", "")
        if assigned_chapter == ref_chapter:
            agreements += 1
        else:
            # Originator overrides are always correct
            if ref_entry.get("provenance") == "originator":
                mismatches.append({
                    "lemma": lemma,
                    "reference_chapter": ref_chapter,
                    "assigned_chapter": assigned_chapter,
                    "provenance": "originator",
                })
            else:
                mismatches.append({
                    "lemma": lemma,
                    "reference_chapter": ref_chapter,
                    "assigned_chapter": assigned_chapter,
                    "confidence": ref_entry.get("confidence", 0.5),
                })

    rate = agreements / total if total > 0 else 0.0
    return rate, mismatches


def catch_all_pct(assignments: dict, chapters: list[dict]) -> float:
    """Return the fraction of words assigned to the catch-all chapter."""
    # Find the catch-all chapter (the one with general/cross-cutting description).
    catch_all_names = set()
    for ch in chapters:
        if ch.get("thema") == "(general/cross-cutting)":
            catch_all_names.add(ch["name"])
        # Also heuristic: "Alltag" or "Kleine Wörter"
        if "Alltag" in ch.get("name", "") or "Kleine" in ch.get("name", ""):
            catch_all_names.add(ch["name"])

    if not catch_all_names:
        return 0.0

    total = len(assignments)
    catch_all_count = sum(
        1 for a in assignments.values()
        if a.get("chapter") in catch_all_names
    )
    return catch_all_count / total if total > 0 else 0.0


def main():
    if len(sys.argv) != 3:
        print(f"Usage: {sys.argv[0]} <lang> <level>")
        sys.exit(1)

    lang = sys.argv[1]
    level = sys.argv[2]
    base = Path(f"pipeline-data/{lang}/{level}")

    extracted_path = base / "01-extracted.json"
    approved_path = base / "03-chapters-approved.yaml"
    ref_set_path = base / "04-reference-set.yaml"
    assignments_path = base / "04-assignments.json"
    validation_path = base / "04-validation.txt"

    for p in [extracted_path, approved_path, ref_set_path]:
        if not p.exists():
            print(f"ERROR: {p} not found.")
            sys.exit(1)

    print(f"\n=== Stage 4b: {lang} {level} ===")

    extracted = load_json(extracted_path)
    approved = load_yaml(approved_path)
    reference = load_yaml(ref_set_path) or []

    chapters = approved["chapters"]
    chapter_names = {ch["name"] for ch in chapters}
    chapter_context = build_chapter_context(chapters)

    # Step 1: Pre-assign Wortgruppen members.
    assignments = all_wortgruppen_assignments(extracted, chapter_names)
    print(f"  Pre-assigned {len(assignments)} Wortgruppen members")

    # Step 2: Get lemmata not yet assigned.
    all_lemmata = {e["lemma"]: e for e in extracted["lemmata"]}
    free_lemmata = [v for k, v in all_lemmata.items() if k not in assignments]
    print(f"  {len(free_lemmata)} lemmata to assign via Claude")

    # Step 3: Assign in batches.
    client = anthropic.Anthropic()
    batches = [free_lemmata[i:i + BATCH_SIZE] for i in range(0, len(free_lemmata), BATCH_SIZE)]
    print(f"  {len(batches)} batches of up to {BATCH_SIZE}")

    batch_results: list[dict] = []
    failed_lemmata: list[dict] = []

    for i, batch in enumerate(batches):
        if (i + 1) % 10 == 0 or i == 0 or i == len(batches) - 1:
            print(f"  Batch {i+1}/{len(batches)} ({batch[0]['lemma'][:20]}...)")
        results = assign_batch(client, chapter_context, batch, chapter_names)
        if len(results) != len(batch):
            print(f"  WARNING: Batch {i+1} returned {len(results)} results for {len(batch)} words")
            # Fill missing with best-guess (catch-all chapter)
            fallback_ch = next(
                (ch["name"] for ch in chapters if ch.get("thema") == "(general/cross-cutting)"),
                chapters[-1]["name"]
            )
            received_lemmata = {r.get("lemma", "") for r in results}
            for w in batch:
                if w["lemma"] not in received_lemmata:
                    results.append({
                        "lemma": w["lemma"],
                        "chapter": fallback_ch,
                        "confidence": 0.3,
                        "second_choice": None,
                        "reason": "Fallback: batch result incomplete",
                    })
                    failed_lemmata.append(w)

        for entry in results:
            lemma = entry.get("lemma")
            if lemma:
                entry["provenance"] = "claude"
                assignments[lemma] = entry

        time.sleep(0.3)

    print(f"  Assigned {len(assignments)} total (including {len(assignments) - len(free_lemmata)} wortgruppen)")
    if failed_lemmata:
        print(f"  WARNING: {len(failed_lemmata)} lemmata fell back to catch-all")

    # Step 4: Validate against reference set.
    agreement_rate, mismatches = validate_against_reference(assignments, reference)
    catch_all = catch_all_pct(assignments, chapters)

    print(f"\n  Agreement rate: {agreement_rate:.1%} (gate: {AGREEMENT_GATE:.0%})")
    print(f"  Catch-all %: {catch_all:.1%} (gate: <=10%)")
    if mismatches:
        print(f"  Mismatches ({len(mismatches)}):")
        for m in mismatches[:10]:
            print(f"    {m['lemma']!r}: ref={m['reference_chapter']!r} vs assigned={m['assigned_chapter']!r}")
        if len(mismatches) > 10:
            print(f"    ... and {len(mismatches) - 10} more")

    # Step 5: Write outputs.
    assignments_list = list(assignments.values())
    with open(assignments_path, "w") as f:
        json.dump(assignments_list, f, ensure_ascii=False, indent=2)
    print(f"\n  Written: {assignments_path} ({len(assignments_list)} entries)")

    chapter_counts = {}
    for a in assignments_list:
        ch = a.get("chapter", "unknown")
        chapter_counts[ch] = chapter_counts.get(ch, 0) + 1

    with open(validation_path, "w") as f:
        f.write(f"Stage 4b validation — {lang} {level}\n")
        f.write(f"{'='*50}\n\n")
        f.write(f"Total lemmata assigned: {len(assignments_list)}\n")
        f.write(f"  Wortgruppen (pre-assigned): {len(assignments) - len(free_lemmata)}\n")
        f.write(f"  Claude-assigned: {len(free_lemmata)}\n")
        f.write(f"  Failed (fell back): {len(failed_lemmata)}\n\n")
        f.write(f"Agreement rate vs reference set: {agreement_rate:.1%}\n")
        f.write(f"Gate: >={AGREEMENT_GATE:.0%} — {'PASS' if agreement_rate >= AGREEMENT_GATE else 'FAIL'}\n\n")
        f.write(f"Catch-all %: {catch_all:.1%}\n")
        f.write(f"Gate: <=10% — {'PASS' if catch_all <= 0.10 else 'FAIL'}\n\n")
        f.write(f"Chapter distribution:\n")
        for ch_name in sorted(chapter_counts, key=lambda k: -chapter_counts[k]):
            pct = chapter_counts[ch_name] / len(assignments_list)
            f.write(f"  {ch_name}: {chapter_counts[ch_name]} ({pct:.1%})\n")
        if mismatches:
            f.write(f"\nMismatches ({len(mismatches)}):\n")
            for m in mismatches:
                f.write(f"  {m['lemma']}: ref={m['reference_chapter']} vs {m['assigned_chapter']}\n")

    print(f"  Written: {validation_path}")
    print(f"\n=== Stage 4b complete: {lang} {level} ===")

    if agreement_rate < AGREEMENT_GATE:
        print(f"\nWARNING: Agreement rate {agreement_rate:.1%} is below gate {AGREEMENT_GATE:.0%}")
        print("Consider adjusting chapter descriptions and re-running.")
        sys.exit(2)
    if catch_all > 0.10:
        print(f"\nWARNING: Catch-all % {catch_all:.1%} exceeds 10% gate")
        sys.exit(3)


if __name__ == "__main__":
    main()
