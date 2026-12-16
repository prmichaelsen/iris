#!/usr/bin/env python3
"""
First lesson — iris ad render pipeline

Source:   iris repo agent/design/mocks/iris-animated-ads/v3/first-lesson.html
Output:   agent/ads/first-lesson/out/first-lesson-11.mp4   (1080x1080)
          agent/ads/first-lesson/out/first-lesson-45.mp4   (1080x1350)
          agent/ads/first-lesson/out/first-lesson-916.mp4  (1080x1920)

Usage:
  python3 render.py               # render all three ratios
  python3 render.py --ratio 11    # 1:1 only
  python3 render.py --ratio 45    # 4:5 only
  python3 render.py --ratio 916   # 9:16 only
  python3 render.py --no-tts      # skip TTS, reuse cached audio
  python3 render.py --no-frames   # skip frame capture, reuse cached frames
"""

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

import requests
from playwright.sync_api import sync_playwright

# Full path to ffmpeg (static binary; no ffprobe companion)
FFMPEG = Path("/home/prmichaelsen/.local/bin/ffmpeg")

# ─── Paths ───────────────────────────────────────────────────────────────────
AD_DIR     = Path(__file__).parent.resolve()
OUT_DIR    = AD_DIR / "out"
AUDIO_DIR  = AD_DIR / "audio"
FRAMES_DIR = AD_DIR / "frames"

IRIS_REPO  = Path("/home/prmichaelsen/.acp/worktrees/iris-ads")
HTML_SRC   = IRIS_REPO / "agent/design/mocks/iris-animated-ads/v3/first-lesson.html"
KEY_FILE   = Path("/mnt/ext/reflection/agent/secrets/elevenlabs.api_key")

for d in [OUT_DIR, AUDIO_DIR, FRAMES_DIR]:
    d.mkdir(exist_ok=True)

# ─── ElevenLabs voice IDs ────────────────────────────────────────────────────
VOICE_IRIS    = "XB0fDUnXU5powFXDhCwa"   # Helen — Iris
VOICE_LEARNER = "TX3LPaxmHKxFdv7VOQHJ"  # Liam — placeholder learner

TOTAL = 46   # seconds
FPS   = 30

# ─── CUES (verbatim from first-lesson.html CUES array) ───────────────────────
# Unicode quotes replaced with ASCII for TTS readability; content unchanged.
CUES = [
    {"t":  0.3, "who": "iris",
     "text": "Hi, I'm Iris! I'll help you learn Deutsch. What do you know so far?"},
    {"t":  2.5, "who": "you",
     "text": "I'm completely new to it."},
    {"t":  3.7, "who": "iris",
     "text": "Let's start with hallo and tschuess. They mean hello and bye. Can you try saying hallo?"},
    {"t":  6.6, "who": "you",
     "text": "Hallo!"},
    {"t":  7.5, "who": "iris",
     "text": "Yes, there you go! Now tschuess?"},
    {"t":  8.7, "who": "you",
     "text": "Tschuess!"},
    {"t":  9.6, "who": "iris",
     "text": "Perfect!"},
    {"t": 16.2, "who": "you",
     "text": "How do I introduce myself?"},
    {"t": 17.4, "who": "iris",
     "text": "Say Ich heisse and then your name."},
    {"t": 19.0, "who": "you",
     "text": "Ich heisse Patrick."},
    {"t": 20.2, "who": "iris",
     "text": "Schoen, dich kennenzulernen, Patrick!"},
    {"t": 25.0, "who": "you",
     "text": "Can you quiz me?"},
    {"t": 26.2, "who": "iris",
     "text": "Sure, here's a quick quiz on what we just practiced."},
    {"t": 35.6, "who": "you",
     "text": "Let's call it a day. How do I say that in German?"},
    {"t": 37.2, "who": "iris",
     "text": "Machen wir Schluss fuer heute!"},
    {"t": 38.5, "who": "you",
     "text": "Machen wir Schluss fuer heute!"},
    {"t": 39.7, "who": "iris",
     "text": "Bis bald, Patrick!"},
]


# ─── TTS ─────────────────────────────────────────────────────────────────────

def tts(text: str, voice_id: str, out_path: Path) -> None:
    """ElevenLabs TTS → out_path. Skips if already exists."""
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


def probe_duration(path: Path) -> float:
    """Return audio duration in seconds by parsing ffmpeg -i output."""
    # Note: do NOT pass -v error; Duration is printed at info/warning level.
    r = subprocess.run(
        [str(FFMPEG), "-i", str(path)],
        capture_output=True, text=True,
    )
    # ffmpeg prints "Duration: HH:MM:SS.ms" on stderr regardless of -y
    m = re.search(r"Duration:\s*(\d+):(\d+):([\d.]+)", r.stderr)
    if m:
        return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
    return 0.0


def generate_audio() -> list[dict]:
    """Generate TTS for every CUES entry. Returns clip timing list."""
    clips = []
    for c in CUES:
        voice = VOICE_IRIS if c["who"] == "iris" else VOICE_LEARNER
        slug = "".join(ch if ch.isalnum() else "-"
                       for ch in c["text"][:30].lower()).strip("-")
        fname = f"{c['who']}-{slug}.mp3"
        path  = AUDIO_DIR / fname
        tts(c["text"], voice, path)
        dur = probe_duration(path)
        clips.append({
            "path":        path,
            "start":       c["t"],
            "duration":    dur,
            "placeholder": c["who"] == "you",
            "text":        c["text"],
        })
    return clips


def check_overruns(clips: list[dict]) -> list[str]:
    """Return list of overrun descriptions for the report."""
    warnings = []
    for i, c in enumerate(clips):
        if i + 1 < len(clips):
            gap = clips[i + 1]["start"] - c["start"]
        else:
            gap = TOTAL - c["start"]
        overrun = c["duration"] - gap
        if overrun > 0.05:
            warnings.append(
                f"  t={c['start']}s: \"{c['text'][:40]}...\" "
                f"dur={c['duration']:.2f}s gap={gap:.2f}s overrun={overrun:.2f}s"
            )
    return warnings


# ─── Frame capture ────────────────────────────────────────────────────────────

INJECT_JS = """
() => {
    document.getElementById('controls').style.display = 'none';
    document.body.style.padding = '0';
    document.body.style.gap = '0';
    document.body.style.alignItems = 'flex-start';
    document.body.style.justifyContent = 'flex-start';
    const frame = document.getElementById('frame');
    frame.style.width  = '1080px';
    frame.style.height = H_PX + 'px';
    document.getElementById('stage').style.transform = 'scale(1)';
}
""".strip()


def capture_frames(html_path: Path, H: int, ratio_name: str,
                   no_frames: bool) -> Path:
    """Capture all 30fps frames for ratio H into frames/{ratio_name}/."""
    frames_dir = FRAMES_DIR / ratio_name
    frames_dir.mkdir(exist_ok=True)
    total_frames = int(TOTAL * FPS)  # 1380

    if no_frames:
        existing = sorted(frames_dir.glob("frame-*.jpg"))
        if len(existing) >= total_frames:
            print(f"  [skip] {len(existing)} cached frames for {ratio_name}")
            return frames_dir
        print(f"  [warn] only {len(existing)}/{total_frames} cached frames; re-capturing")

    file_url = f"file://{html_path}"

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(
            viewport={"width": 1080, "height": H},
            device_scale_factor=1,
        )
        page = ctx.new_page()
        page.goto(file_url, wait_until="domcontentloaded")

        # Let the page fully initialize (animations commit)
        page.wait_for_timeout(300)

        # Switch to the requested ratio if needed
        if H == 1920:
            page.evaluate("() => { if(window.setH) setH(1920); if(window.rebuild) rebuild(false); }")
            page.wait_for_timeout(200)
        elif H == 1350:
            page.evaluate("() => { if(window.setH) setH(1350); if(window.rebuild) rebuild(false); }")
            page.wait_for_timeout(200)
        else:
            page.evaluate("() => { if(window.setH) setH(1080); if(window.rebuild) rebuild(false); }")
            page.wait_for_timeout(200)

        # Inject layout fix (replace H_PX placeholder)
        inject = INJECT_JS.replace("H_PX", str(H))
        page.evaluate(inject)
        page.wait_for_timeout(100)

        print(f"  [capture] {total_frames} frames for {ratio_name}...")
        for fi in range(total_frames):
            t_sec = fi / FPS
            path  = frames_dir / f"frame-{fi:05d}.jpg"
            if path.exists():
                if fi % 300 == 0:
                    print(f"  [cache] frame {fi}/{total_frames}")
                continue

            # Seek and update canvas
            page.evaluate(
                """(t) => {
                    window.__seek(t);
                    if (typeof endRender === 'function') endRender(t);
                }""",
                t_sec,
            )

            # Let rAF flush CSS animation state to compositor
            page.evaluate("() => new Promise(r => requestAnimationFrame(r))")

            page.screenshot(
                path=str(path),
                type="jpeg",
                quality=92,
                clip={"x": 0, "y": 0, "width": 1080, "height": H},
            )
            if fi % 150 == 0:
                print(f"  [frame] {fi:4d}/{total_frames} t={t_sec:.2f}s")

        browser.close()

    print(f"  [capture] done — {total_frames} frames at {frames_dir.name}")
    return frames_dir


# ─── Video encoding ───────────────────────────────────────────────────────────

def build_video(frames_dir: Path, clips: list[dict],
                H: int, output: Path) -> None:
    """Encode frames to video and mux with audio."""

    # 1. Silence base track
    silence = AUDIO_DIR / "silence.wav"
    if not silence.exists():
        subprocess.run([
            str(FFMPEG), "-y", "-f", "lavfi",
            "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
            "-t", str(TOTAL), str(silence),
        ], check=True, capture_output=True)

    # 2. Encode video-only from JPEG frames
    video_tmp = AD_DIR / f"video_only_{H}.mp4"
    subprocess.run([
        str(FFMPEG), "-y",
        "-framerate", str(FPS),
        "-start_number", "0",
        "-i", str(frames_dir / "frame-%05d.jpg"),
        "-c:v", "libx264", "-preset", "fast", "-crf", "22",
        "-profile:v", "high", "-pix_fmt", "yuv420p",
        "-r", str(FPS),
        "-t", str(TOTAL),
        str(video_tmp),
    ], check=True, capture_output=True)
    print(f"  [video] frames encoded → {video_tmp.name}")

    # 3. Build audio filter
    audio_inputs = ["-i", str(silence)]
    filter_parts = []
    for j, clip in enumerate(clips):
        audio_inputs += ["-i", str(clip["path"])]
        delay_ms = int(clip["start"] * 1000)
        filter_parts.append(
            f"[{j + 2}:a]adelay={delay_ms}|{delay_ms}[a{j}]"
        )

    if filter_parts:
        mix_labels = "".join(f"[a{j}]" for j in range(len(clips)))
        fc = (";".join(filter_parts)
              + f";[1:a]{mix_labels}amix=inputs={len(clips) + 1}:"
                "duration=first:normalize=0[amix]")
        amap = "[amix]"
    else:
        fc, amap = None, "1:a"

    # 4. Mux
    mux_args = [str(FFMPEG), "-y", "-i", str(video_tmp), *audio_inputs]
    if fc:
        mux_args += ["-filter_complex", fc]
    mux_args += [
        "-map", "0:v", "-map", amap,
        "-c:v", "copy", "-c:a", "aac", "-b:a", "128k",
        "-t", str(TOTAL),
        "-movflags", "+faststart",
        str(output),
    ]
    subprocess.run(mux_args, check=True, capture_output=True)
    print(f"  [mux] → {output.name}")


# ─── Probe ────────────────────────────────────────────────────────────────────

def probe(path: Path) -> None:
    """Parse ffmpeg -i output for duration/codec info."""
    r = subprocess.run(
        [str(FFMPEG), "-i", str(path)],
        capture_output=True, text=True,
    )
    stderr = r.stderr
    dur_m = re.search(r"Duration:\s*(\d+):(\d+):([\d.]+)", stderr)
    dur = 0.0
    if dur_m:
        dur = (int(dur_m.group(1)) * 3600 + int(dur_m.group(2)) * 60
               + float(dur_m.group(3)))
    size_mb = path.stat().st_size / 1024 / 1024
    print(f"  Duration : {dur:.2f}s")
    print(f"  Size     : {size_mb:.2f} MB")
    vid_m = re.search(r"Video: (\w+)[^,]*, (\w+), (\d+)x(\d+)", stderr)
    if vid_m:
        print(f"  Video    : {vid_m.group(1)} {vid_m.group(3)}x{vid_m.group(4)} "
              f"pix_fmt={vid_m.group(2)}")
    aud_m = re.search(r"Audio: (\w+)[^,]*, (\d+) Hz", stderr)
    if aud_m:
        print(f"  Audio    : {aud_m.group(1)} {aud_m.group(2)} Hz")


# ─── Main ─────────────────────────────────────────────────────────────────────

def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ratio", choices=["11", "45", "916"],
                    help="Render only this ratio (default: all three)")
    ap.add_argument("--no-tts", action="store_true",
                    help="Skip TTS generation, reuse cached audio")
    ap.add_argument("--no-frames", action="store_true",
                    help="Skip frame capture, reuse cached frames")
    args = ap.parse_args()

    ratios = [("11", 1080), ("45", 1350), ("916", 1920)]
    if args.ratio:
        ratios = [(r, H) for r, H in ratios if r == args.ratio]

    print(f"=== Source    : {HTML_SRC}")
    print(f"=== Total     : {TOTAL}s @ {FPS}fps = {TOTAL * FPS} frames")
    print()

    # TTS (shared between ratios)
    if args.no_tts:
        print("=== TTS: skipped (--no-tts) ===")
        clips = []
        for c in CUES:
            slug  = "".join(ch if ch.isalnum() else "-"
                            for ch in c["text"][:30].lower()).strip("-")
            fname = f"{c['who']}-{slug}.mp3"
            path  = AUDIO_DIR / fname
            dur   = probe_duration(path) if path.exists() else 0.0
            clips.append({"path": path, "start": c["t"], "duration": dur,
                           "placeholder": c["who"] == "you", "text": c["text"]})
    else:
        print("=== 1/3  Generating TTS audio ===")
        clips = generate_audio()

    overruns = check_overruns(clips)
    if overruns:
        print("\n[warn] Line overruns (audio longer than gap to next cue):")
        for w in overruns:
            print(w)

    for ratio_name, H in ratios:
        if H == 1080:
            label = f"1:1 ({H}x{H})"
        elif H == 1350:
            label = f"4:5 (1080x{H})"
        else:
            label = f"9:16 (1080x{H})"
        print(f"\n=== Ratio {ratio_name}: {label} ===")

        print(f"\n--- Frame capture ---")
        frames_dir = capture_frames(HTML_SRC, H, ratio_name, args.no_frames)

        output = OUT_DIR / f"first-lesson-{ratio_name}.mp4"
        print(f"\n--- Video encode ---")
        build_video(frames_dir, clips, H, output)

        print(f"\n--- Probe ---")
        probe(output)
        print(f"  Output   : {output}")

    print("\nDone.")


if __name__ == "__main__":
    main()
