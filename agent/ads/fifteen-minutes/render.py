#!/usr/bin/env python3
# @scry.entry
# id: code.iris-ad-fifteen-minutes-render~2ffe02a0
# kind: code
# status: active
# weight: 0.5
# summary: >
#   Render pipeline for the "Fifteen minutes" iris ad (9:16, 26 s): storyboard
#   panels screenshotted in the storyboard page, mixed with Iris's cached voice
#   clips. Learner turns are silent: held mic, "listening...", then text.
#   Also: iris ad render, fifteen minutes ad, silent learner turns, Iris only
#   voice, render.py, storyboard screenshot, ffmpeg concat.
# tags: ["topic:iris-ads", "iris-ads", "topic:video", "video", "topic:render", "render"]
# rationale: >
#   The originator chose on 2026-12-26 not to record a learner voice, so viewers
#   can imagine their own.
# applies: re-rendering the fifteen-minutes ad, changing its timing or audio
# seeded_questions:
#   - "How is the fifteen-minutes iris ad rendered?"
#   - "silent learner turns iris ad"
# @scry.entry.end
"""
Fifteen minutes — iris ad render pipeline
Storyboard: iris repo agent/design/mocks/iris-ad-storyboards/
Output:     agent/ads/fifteen-minutes/out/fifteen-minutes.mp4

Audio is Iris's voice only. Learner turns are silent: the mic is held and
reads "listening…", then the words appear as a You bubble.

Usage (from the repo root, under a Chrome slot):
  <reflect>/bin/reflect-chrome-slot run -- <reflect>/.venv/bin/python \
      agent/ads/fifteen-minutes/render.py
"""

import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

# ─── Paths ──────────────────────────────────────────────────────────────────
AD_DIR    = Path(__file__).parent.resolve()
OUT_DIR   = AD_DIR / "out"
AUDIO_DIR = AD_DIR / "audio"
STORYBOARD = Path(__file__).resolve().parents[2] / "design/mocks/iris-ad-storyboards/index.html"

OUT_DIR.mkdir(exist_ok=True)

# ─── Shots ──────────────────────────────────────────────────────────────────
# sb_idx:   0-based panel in the storyboard's "Fifteen minutes" section
# duration: seconds the shot holds
# mic:      "listening" shows the held mic; None keeps the panel's own state
# hide:     turns not on screen yet: "you" = the learner's newest bubble,
#           "reply" = that bubble and Iris's answer to it
# voice:    (cached Iris clip, offset in seconds from the start of the shot)
SHOTS = [
    # Learner turn 1: "I'm completely new to it." (silent)
    {"sb_idx": 0, "duration": 0.8, "mic": "listening", "hide": "you"},
    {"sb_idx": 0, "duration": 0.9, "mic": "listening"},
    {"sb_idx": 0, "duration": 0.8},
    {"sb_idx": 1, "duration": 3.0,
     "voice": ("iris-excellent--you-ve-got-your-fir.mp3", 0.1)},
    {"sb_idx": 2, "duration": 3.0,
     "voice": ("iris-perfect-score---six-out-of-six.mp3", 0.1)},
    # Learner turn 2: "Ich heiße Patrick." (silent), then Iris replies
    {"sb_idx": 3, "duration": 0.7, "mic": "listening", "hide": "reply"},
    {"sb_idx": 3, "duration": 0.7, "mic": "listening", "hide": "answer"},
    {"sb_idx": 3, "duration": 2.1,
     "voice": ("iris-schön--dich-kennenzulernen--pa.mp3", 0.05)},
    {"sb_idx": 4, "duration": 3.0},
    {"sb_idx": 5, "duration": 4.0,
     "voice": ("iris-machen-wir-schluss-für-heute.mp3", 0.2)},
    {"sb_idx": 6, "duration": 4.0,
     "voice": ("iris-perfekt-ausgesprochen--bis-bal.mp3", 0.1)},
    {"sb_idx": 7, "duration": 3.0},
]

TOTAL_DURATION = round(sum(s["duration"] for s in SHOTS), 3)


# ─── Audio ──────────────────────────────────────────────────────────────────

def voice_clips() -> list[dict]:
    """Cached Iris clips with their start time in the finished video."""
    clips, t = [], 0.0
    for shot in SHOTS:
        if "voice" in shot:
            name, offset = shot["voice"]
            path = AUDIO_DIR / name
            if not path.exists():
                sys.exit(f"ERROR: missing voice clip {path}")
            clips.append({"path": path, "start": round(t + offset, 3)})
            print(f"  [clip] t={t + offset:5.2f}s  {name}")
        t += shot["duration"]
    return clips


# ─── Panel screenshots ───────────────────────────────────────────────────────

STAGE_JS = """
({idx, mic, hide}) => {
    const sec = document.querySelectorAll('section')[1];
    const node = sec.querySelectorAll('figure.panel .frame-in')[idx];
    document.body.replaceChildren(node);
    node.style.cssText = 'position:static;transform:none';
    const you = [...node.querySelectorAll('.turn-user')].pop();
    if (hide === 'you') you.style.display = 'none';
    if (hide === 'reply') you.style.display = 'none';
    if (hide === 'reply' || hide === 'answer') {
        for (let n = you.nextElementSibling; n; n = n.nextElementSibling)
            n.style.display = 'none';
    }
    if (mic === 'listening') {
        const b = node.querySelector('button.mic');
        b.className = 'mic mic-listening';
        b.textContent = 'listening…';
    }
    scrolls();   // the storyboard's own scroll positions
}
"""


def screenshot_shots() -> list[Path]:
    """Screenshot every shot at 1080×1920 inside the storyboard page."""
    frames: list[Path] = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(
            viewport={"width": 360, "height": 640},
            device_scale_factor=3,
        )
        page = ctx.new_page()
        for i, shot in enumerate(SHOTS):
            page.goto(f"file://{STORYBOARD}", wait_until="load")
            page.add_style_tag(content="body.sb{margin:0;width:360px;"
                                       "height:640px;overflow:hidden}")
            page.evaluate(STAGE_JS, {"idx": shot["sb_idx"],
                                     "mic": shot.get("mic"),
                                     "hide": shot.get("hide")})
            path = OUT_DIR / f"frame-{i + 1:02d}.png"
            page.screenshot(path=str(path), animations="disabled")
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
        for frame, shot in zip(frames, SHOTS):
            f.write(f"file '{frame}'\n")
            f.write(f"duration {shot['duration']}\n")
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
    """Print ffmpeg's duration and stream lines (this box has no ffprobe)."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path)],
                       capture_output=True, text=True)
    for line in r.stderr.splitlines():
        if "Duration" in line or "Stream" in line:
            print(f"  {line.strip()}")


# ─── Main ────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    output = OUT_DIR / "fifteen-minutes.mp4"

    print(f"=== Storyboard  : {STORYBOARD}")
    print(f"=== Total duration: {TOTAL_DURATION}s")
    print()

    print("=== 1/3  Voice clips ===")
    clips = voice_clips()

    print("\n=== 2/3  Screenshotting panels ===")
    frames = screenshot_shots()

    print("\n=== 3/3  Assembling video ===")
    build_video(frames, clips, output)

    print("\n=== Probe ===")
    probe(output)

    print("\nDone.")
    print(f"Output: {output}")
