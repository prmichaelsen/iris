#!/usr/bin/env python3
"""
Fifteen minutes — iris ad render pipeline
Storyboard: iris repo agent/design/mocks/iris-ad-storyboards/ (caption updated from e3bb752)
Output:     agent/ads/fifteen-minutes/out/fifteen-minutes.mp4

Usage: python3 render.py
"""

import json
import re
import subprocess
import sys
from pathlib import Path

import requests
from playwright.sync_api import sync_playwright

# ─── Paths ──────────────────────────────────────────────────────────────────
AD_DIR    = Path(__file__).parent.resolve()
OUT_DIR   = AD_DIR / "out"
AUDIO_DIR = AD_DIR / "audio"
STORYBOARD = Path(__file__).resolve().parents[2] / "design/mocks/iris-ad-storyboards/index.html"
KEY_FILE  = Path("/mnt/ext/reflection/agent/secrets/elevenlabs.api_key")

OUT_DIR.mkdir(exist_ok=True)
AUDIO_DIR.mkdir(exist_ok=True)

# ─── ElevenLabs voice IDs ───────────────────────────────────────────────────
VOICE_IRIS    = "XB0fDUnXU5powFXDhCwa"   # Helen — Iris character
VOICE_LEARNER = "TX3LPaxmHKxFdv7VOQHJ"  # Liam  — placeholder learner voice

# ─── Storyboard panels ──────────────────────────────────────────────────────
# sb_idx: 0-based index into the Fifteen minutes section panels
# duration: seconds this panel holds on screen
# audio:   list of voice clips timed to absolute seconds in the 27s video
PANELS = [
    {
        "sb_idx": 0, "duration": 3.0, "caption": "Completely new.",
        "audio": [{"role": "learner", "text": "I'm completely new to it.",
                   "start": 0.2, "placeholder": True}],
    },
    {
        "sb_idx": 1, "duration": 3.0, "caption": "First six words, out loud.",
        "audio": [{"role": "iris",
                   "text": "Excellent! You've got your first six Deutsch words.",
                   "start": 3.1, "placeholder": False}],
    },
    {
        "sb_idx": 2, "duration": 3.0, "caption": "Six out of six.",
        "audio": [{"role": "iris", "text": "Perfect score — six out of six!",
                   "start": 6.1, "placeholder": False}],
    },
    {
        "sb_idx": 3, "duration": 4.0, "caption": "Introducing yourself.",
        "audio": [
            {"role": "learner", "text": "Ich heiße Patrick.",
             "start": 9.2, "placeholder": True},
            {"role": "iris",   "text": "Schön, dich kennenzulernen, Patrick!",
             "start": 11.0, "placeholder": False},
        ],
    },
    {
        "sb_idx": 4, "duration": 3.0,
        "caption": "A quiz on what you just practiced.", "audio": [],
    },
    {
        "sb_idx": 5, "duration": 4.0, "caption": "And how to say goodnight.",
        "audio": [{"role": "iris", "text": "Machen wir Schluss für heute.",
                   "start": 16.2, "placeholder": False}],
    },
    {
        "sb_idx": 6, "duration": 4.0, "caption": "Fifteen minutes.",
        "audio": [{"role": "iris",
                   "text": "Perfekt ausgesprochen! Bis bald, Patrick — gute Nacht!",
                   "start": 20.1, "placeholder": False}],
    },
    {
        "sb_idx": 7, "duration": 3.0,
        "caption": "Iris · Your first session starts with hallo. · askiris.chat",
        "audio": [],
    },
]

TOTAL_DURATION = sum(p["duration"] for p in PANELS)  # 27.0 s


# ─── TTS ────────────────────────────────────────────────────────────────────

def tts(text: str, voice_id: str, out_path: Path) -> None:
    """ElevenLabs TTS → out_path.  Skips if already exists."""
    if out_path.exists():
        print(f"  [cache] {out_path.name}")
        return
    api_key = KEY_FILE.read_text().strip()
    url     = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
    headers = {"xi-api-key": api_key, "Content-Type": "application/json"}
    body    = {
        "text": text,
        "model_id": "eleven_multilingual_v2",
        "voice_settings": {"stability": 0.5, "similarity_boost": 0.8},
    }
    r = requests.post(url, headers=headers, json=body, timeout=30)
    r.raise_for_status()
    out_path.write_bytes(r.content)
    print(f"  [tts] {out_path.name} ({len(r.content) // 1024} KB)")


def generate_audio() -> list[dict]:
    """Generate TTS for every audio clip.  Returns list of timing dicts."""
    clips = []
    for p in PANELS:
        for clip in p["audio"]:
            voice = VOICE_LEARNER if clip["role"] == "learner" else VOICE_IRIS
            slug  = "".join(
                c if c.isalnum() else "-"
                for c in clip["text"][:30].lower()
            ).strip("-")
            fname = f"{clip['role']}-{slug}.mp3"
            path  = AUDIO_DIR / fname
            tts(clip["text"], voice, path)
            clips.append({
                "path": path,
                "start": clip["start"],
                "placeholder": clip.get("placeholder", False),
            })
    return clips


# ─── Panel screenshots ───────────────────────────────────────────────────────

def screenshot_panels() -> list[Path]:
    """Screenshot each of the 8 Fifteen minutes panels at 1080×1920."""
    sb_html = STORYBOARD.read_text()
    css_match = re.search(r"<style>(.*?)</style>", sb_html, re.DOTALL)
    if not css_match:
        sys.exit("ERROR: could not extract CSS from storyboard")
    css = css_match.group(1)

    frames: list[Path] = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(
            viewport={"width": 360, "height": 640},
            device_scale_factor=3,
        )
        page = ctx.new_page()
        # Load once to extract panel HTML via DOM
        page.goto(f"file://{STORYBOARD}", wait_until="domcontentloaded")
        panels_html: list[str] = page.evaluate("""
        () => {
            const sections = document.querySelectorAll('section');
            const sec = sections[1];   // index 1 = Fifteen minutes
            const figs = sec.querySelectorAll('figure.panel');
            return Array.from(figs).map(f => f.querySelector('.frame-in').innerHTML);
        }
        """)
        if len(panels_html) < 8:
            browser.close()
            sys.exit(f"ERROR: expected 8 panels, got {len(panels_html)}")

        for i, panel in enumerate(PANELS):
            inner = panels_html[panel["sb_idx"]]
            page.set_content(f"""<!DOCTYPE html>
<html><head><meta charset="utf-8">
<style>
*{{margin:0;padding:0;box-sizing:border-box}}
html,body{{width:360px;height:640px;overflow:hidden;background:#15130f}}
{css}
</style>
</head>
<body><div class="frame-in">{inner}</div></body></html>""",
                wait_until="domcontentloaded")
            path = OUT_DIR / f"frame-{i + 1:02d}.png"
            page.screenshot(path=str(path))
            frames.append(path)
            print(f"  [frame] {path.name}")

        browser.close()
    return frames


# ─── Video assembly ──────────────────────────────────────────────────────────

def build_video(frames: list[Path], clips: list[dict], output: Path) -> None:
    """ffmpeg: slideshow from frames + mixed audio → output mp4."""

    # 1. Silent base track
    silence = AUDIO_DIR / "silence.wav"
    if not silence.exists():
        subprocess.run([
            "ffmpeg", "-y", "-f", "lavfi",
            "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
            "-t", str(TOTAL_DURATION), str(silence),
        ], check=True, capture_output=True)

    # 2. Build concat list
    concat_file = AD_DIR / "concat.txt"
    with concat_file.open("w") as f:
        for frame, panel in zip(frames, PANELS):
            f.write(f"file '{frame}'\n")
            f.write(f"duration {panel['duration']}\n")
        f.write(f"file '{frames[-1]}'\n")  # required trailing entry

    # 3. Encode video-only
    video_tmp = AD_DIR / "video_only.mp4"
    subprocess.run([
        "ffmpeg", "-y",
        "-f", "concat", "-safe", "0", "-i", str(concat_file),
        "-vf", "scale=1080:1920:force_original_aspect_ratio=decrease,"
               "pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x15130f",
        "-c:v", "libx264", "-preset", "fast", "-crf", "22",
        "-profile:v", "high", "-pix_fmt", "yuv420p",
        "-r", "30", str(video_tmp),
    ], check=True, capture_output=True)
    print(f"  [video] raw frames encoded")

    # 4. Build audio filter: delay each clip to its timestamp, mix with silence
    # input 0 = video_only.mp4 (no audio), input 1 = silence, inputs 2+ = clips
    audio_inputs: list[str] = ["-i", str(silence)]
    filter_parts: list[str] = []
    for j, clip in enumerate(clips):
        audio_inputs += ["-i", str(clip["path"])]
        delay_ms = int(clip["start"] * 1000)
        filter_parts.append(
            f"[{j + 2}:a]adelay={delay_ms}|{delay_ms}[a{j}]"  # clips start at input 2
        )

    if filter_parts:
        mix_labels = "".join(f"[a{j}]" for j in range(len(clips)))
        fc = (";".join(filter_parts)
              + f";[1:a]{mix_labels}amix=inputs={len(clips) + 1}:"  # silence=[1:a]
                "duration=first:normalize=0[amix]")
        amap = "[amix]"
    else:
        fc, amap = None, "1:a"  # silence only

    # 5. Mux video + audio
    mux_args = [
        "ffmpeg", "-y",
        "-i", str(video_tmp),
        *audio_inputs,
    ]
    if fc:
        mux_args += ["-filter_complex", fc]
    mux_args += [
        "-map", "0:v", "-map", amap,
        "-c:v", "copy", "-c:a", "aac", "-b:a", "128k",
        "-t", str(TOTAL_DURATION),
        "-movflags", "+faststart",
        str(output),
    ]
    subprocess.run(mux_args, check=True, capture_output=True)
    print(f"  [video] muxed → {output.name}")


# ─── Probe ───────────────────────────────────────────────────────────────────

def probe(path: Path) -> None:
    r = subprocess.run(
        ["ffprobe", "-v", "quiet", "-show_format", "-show_streams",
         "-of", "json", str(path)],
        capture_output=True, text=True, check=True,
    )
    info = json.loads(r.stdout)
    fmt = info.get("format", {})
    dur  = float(fmt.get("duration", 0))
    size = int(fmt.get("size", 0)) / 1024 / 1024
    print(f"  Duration : {dur:.2f}s")
    print(f"  Size     : {size:.1f} MB")
    for s in info.get("streams", []):
        ct = s["codec_type"]
        if ct == "video":
            print(f"  Video    : {s['codec_name']} "
                  f"{s['width']}x{s['height']} @ {s.get('r_frame_rate', '?')} fps "
                  f"pix_fmt={s.get('pix_fmt', '?')}")
        elif ct == "audio":
            print(f"  Audio    : {s['codec_name']} {s.get('sample_rate','?')} Hz")


# ─── Main ────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    output = OUT_DIR / "fifteen-minutes.mp4"

    print(f"=== Storyboard  : {STORYBOARD}")
    print(f"=== Total duration: {TOTAL_DURATION}s")
    print()

    print("=== 1/3  Generating TTS audio ===")
    clips = generate_audio()

    print("\n=== 2/3  Screenshotting panels ===")
    frames = screenshot_panels()

    print("\n=== 3/3  Assembling video ===")
    build_video(frames, clips, output)

    print("\n=== Probe ===")
    probe(output)

    print("\nDone.")
    print(f"Output: {output}")
