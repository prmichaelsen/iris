#!/usr/bin/env python3
"""
Regenerate Iris voice clips for the first-lesson ad.

Uses app TTS settings (from worker/streaming-tts.ts):
  model:            eleven_v4_turbo
  language_code:    de
  stability:        0.5
  similarity_boost: 0.75
  speed:            0.9  (slower than app default per originator)

Sentence splitting matches app extractSegments logic:
  SENTENCE_BOUNDARY_RE = /[.!?-]["']?\\s+/g   (em-dash = U+2014)
  MIN_SEGMENT_CHARS = 25
  Segments < 25 chars accumulate with the next boundary.
  Final remaining text is always sent.

Output: audio/iris-v2-01.mp3 .. iris-v2-09.mp3
"""

import re
import subprocess
import sys
import tempfile
from pathlib import Path

import requests

FFMPEG    = Path("/home/prmichaelsen/.local/bin/ffmpeg")
AD_DIR    = Path(__file__).parent.resolve()
AUDIO_DIR = AD_DIR / "audio"
KEY_FILE  = Path("/mnt/ext/reflection/agent/secrets/elevenlabs.api_key")

VOICE_IRIS = "XB0fDUnXU5powFXDhCwa"
MODEL      = "eleven_v4_turbo"
LANG_CODE  = "de"
STABILITY  = 0.5
SIMILARITY = 0.75
SPEED      = 0.9

MIN_SEGMENT_CHARS = 25
# App sentence-boundary regex (matches TS: /[.!?—]["']?\s+/g)
# Using non-raw string to avoid raw-string single-quote escaping issues.
SENTENCE_BOUNDARY_RE = re.compile('[.!?—][\"\']?\\s+')

# Iris-only lines from v3/first-lesson.html CUES, verbatim Unicode text
IRIS_LINES = [
    {
        "clip": "iris-v2-01.mp3",
        "text": "Hi, I’m Iris! I’ll help you learn Deutsch. What do you know so far?",
    },
    {
        "clip": "iris-v2-02.mp3",
        "text": (
            "Let’s start with “hallo” and “tschüss.” "
            "They mean ‘hello’ and ‘bye’. Can you try saying hallo?"
        ),
    },
    {
        "clip": "iris-v2-03.mp3",
        "text": "Yes, there you go! Now tschüss?",
    },
    {
        "clip": "iris-v2-04.mp3",
        "text": "Perfect!",
    },
    {
        "clip": "iris-v2-05.mp3",
        "text": "Say “Ich heiße” and then your name.",
    },
    {
        "clip": "iris-v2-06.mp3",
        "text": "Schön, dich kennenzulernen, Patrick!",
    },
    {
        "clip": "iris-v2-07.mp3",
        "text": "Sure, here’s a quick quiz on what we just practiced.",
    },
    {
        "clip": "iris-v2-08.mp3",
        "text": "Machen wir Schluss für heute!",
    },
    {
        "clip": "iris-v2-09.mp3",
        "text": "Bis bald, Patrick!",
    },
]

# German words to verify in transcription check (lowercase)
GERMAN_CHECK = {
    "iris-v2-02.mp3": ["hallo", "tsch"],        # tschüss — partial match in case of STT variance
    "iris-v2-03.mp3": ["tsch"],                  # tschüss
    "iris-v2-05.mp3": ["ich", "hei"],            # Ich heiße
    "iris-v2-06.mp3": ["sch", "kennenzulernen"], # Schön
    "iris-v2-08.mp3": ["schluss", "heute"],
}

# Old clips to delete
OLD_IRIS_CLIPS = [
    "iris-hi--i-m-iris--i-ll-help-you-le.mp3",
    "iris-let-s-start-with-hallo-and-tsc.mp3",
    "iris-yes--there-you-go--now-tschues.mp3",
    "iris-perfect.mp3",
    "iris-say-ich-heisse-and-then-your-n.mp3",
    "iris-schoen--dich-kennenzulernen--p.mp3",
    "iris-sure--here-s-a-quick-quiz-on-w.mp3",
    "iris-machen-wir-schluss-fuer-heute.mp3",
    "iris-bis-bald--patrick.mp3",
]


def extract_segments(text: str) -> list[str]:
    """Split text using the app's extractSegments boundary logic."""
    segments = []
    pos = 0
    for m in SENTENCE_BOUNDARY_RE.finditer(text):
        end = m.end()
        segment = text[pos:end].strip()
        if len(segment) >= MIN_SEGMENT_CHARS:
            segments.append(segment)
            pos = end
    remaining = text[pos:].strip()
    if remaining:
        segments.append(remaining)
    return segments if segments else [text.strip()]


def call_tts(text: str, api_key: str, out_path: Path) -> None:
    """Call ElevenLabs non-streaming TTS; write MP3 bytes to out_path."""
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{VOICE_IRIS}"
    headers = {"xi-api-key": api_key, "Content-Type": "application/json"}
    body = {
        "text": text,
        "model_id": MODEL,
        "language_code": LANG_CODE,
        "voice_settings": {
            "stability": STABILITY,
            "similarity_boost": SIMILARITY,
            "speed": SPEED,
        },
    }
    r = requests.post(url, headers=headers, json=body, timeout=60)
    r.raise_for_status()
    out_path.write_bytes(r.content)
    print(f"      [tts] {out_path.name} ({len(r.content) // 1024} KB)")


def probe_duration(path: Path) -> float:
    """Return audio duration in seconds via ffmpeg."""
    r = subprocess.run([str(FFMPEG), "-i", str(path)],
                       capture_output=True, text=True)
    m = re.search(r"Duration:\s*(\d+):(\d+):([\d.]+)", r.stderr)
    if m:
        return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
    return 0.0


def concat_audio(seg_paths: list[Path], out_path: Path) -> None:
    """Concatenate segment MP3s in order using ffmpeg concat demuxer."""
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False) as f:
        for p in seg_paths:
            f.write(f"file '{p.resolve()}'\n")
        list_path = Path(f.name)
    try:
        subprocess.run([
            str(FFMPEG), "-y",
            "-f", "concat", "-safe", "0",
            "-i", str(list_path),
            "-c", "copy",
            str(out_path),
        ], check=True, capture_output=True)
    finally:
        list_path.unlink(missing_ok=True)
    for p in seg_paths:
        p.unlink(missing_ok=True)
    print(f"      [concat] {len(seg_paths)} segs → {out_path.name}")


def transcribe_stt(path: Path, api_key: str) -> str:
    """Call ElevenLabs Scribe STT; return transcribed text or error message."""
    url = "https://api.elevenlabs.io/v1/speech-to-text"
    headers = {"xi-api-key": api_key}
    try:
        with open(path, "rb") as fh:
            files = {"file": (path.name, fh, "audio/mpeg")}
            data  = {"model_id": "scribe_v1", "language_code": "de"}
            r = requests.post(url, headers=headers, files=files, data=data,
                              timeout=60)
        if not r.ok:
            return f"[STT {r.status_code}: {r.text[:200]}]"
        return r.json().get("text", "[no text field]")
    except Exception as exc:
        return f"[STT exception: {exc}]"


def main() -> None:
    api_key = KEY_FILE.read_text().strip()

    # 1. Delete old iris clips
    deleted: list[str] = []
    for name in OLD_IRIS_CLIPS:
        p = AUDIO_DIR / name
        if p.exists():
            p.unlink()
            deleted.append(name)
    if deleted:
        print(f"Deleted {len(deleted)} old iris clips:")
        for n in deleted:
            print(f"  - {n}")
    else:
        print("No old iris clips found to delete.")

    # 2. Generate new clips
    print(f"\nGenerating {len(IRIS_LINES)} iris clips "
          f"(model={MODEL}, lang={LANG_CODE}, speed={SPEED})\n")
    clip_durations: dict[str, float] = {}

    for line in IRIS_LINES:
        clip = line["clip"]
        text = line["text"]
        out  = AUDIO_DIR / clip
        print(f"  [{clip}]")
        print(f"    text: {text!r}")

        segments = extract_segments(text)
        print(f"    segments ({len(segments)}):")
        for i, seg in enumerate(segments):
            print(f"      [{i+1}] {seg!r}")

        if len(segments) == 1:
            call_tts(segments[0], api_key, out)
        else:
            seg_paths: list[Path] = []
            for i, seg in enumerate(segments):
                seg_p = AUDIO_DIR / f"_seg_{clip}_{i}.mp3"
                call_tts(seg, api_key, seg_p)
                seg_paths.append(seg_p)
            concat_audio(seg_paths, out)

        dur = probe_duration(out)
        clip_durations[clip] = dur
        print(f"    duration: {dur:.2f}s\n")

    # 3. Transcription checks
    print("=== Transcription checks ===\n")
    stt_results: dict[str, str] = {}
    for line in IRIS_LINES:
        clip = line["clip"]
        if clip not in GERMAN_CHECK:
            continue
        keywords = GERMAN_CHECK[clip]
        path = AUDIO_DIR / clip
        print(f"  [{clip}]")
        transcript = transcribe_stt(path, api_key)
        stt_results[clip] = transcript
        print(f"    transcript: {transcript!r}")
        for kw in keywords:
            found = kw.lower() in transcript.lower()
            mark  = "[ok]" if found else "[MISSING]"
            print(f"    {mark} keyword {kw!r}")
        print()

    # 4. Summary
    print("=== Clip summary ===")
    for line in IRIS_LINES:
        clip = line["clip"]
        dur  = clip_durations.get(clip, 0.0)
        txt  = line["text"]
        print(f"  {clip}  {dur:.2f}s  {txt[:60]!r}")

    print("\nDone.")


if __name__ == "__main__":
    main()
