#!/usr/bin/env python3
"""
First lesson — Iris-only re-render (v3 retimed page, commit 4259462)

Source:   iris repo agent/design/mocks/iris-animated-ads/v3/first-lesson.html
Output:   agent/ads/first-lesson/out/first-lesson-iris-only-11.mp4   (1080x1080)
          agent/ads/first-lesson/out/first-lesson-iris-only-45.mp4   (1080x1350)
          agent/ads/first-lesson/out/first-lesson-iris-only-916.mp4  (1080x1920)

Audio:    Iris lines only. Learner turns are silent (hold-to-talk / listening
          visuals play; no learner voice). Reuses cached iris clips from
          agent/ads/first-lesson/audio/.

Usage:
  python3 render_iris_only.py               # all three ratios
  python3 render_iris_only.py --ratio 11    # 1:1 only
  python3 render_iris_only.py --ratio 45    # 4:5 only
  python3 render_iris_only.py --ratio 916   # 9:16 only
  python3 render_iris_only.py --no-frames   # skip frame capture, reuse cached
"""

import argparse
import re
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

FFMPEG = Path("/home/prmichaelsen/.local/bin/ffmpeg")

# ─── Paths ───────────────────────────────────────────────────────────────────
AD_DIR     = Path(__file__).parent.resolve()
OUT_DIR    = AD_DIR / "out"
AUDIO_DIR  = AD_DIR / "audio"
FRAMES_DIR = AD_DIR / "frames"

IRIS_REPO  = Path("/home/prmichaelsen/.acp/worktrees/iris-ads")
HTML_SRC   = IRIS_REPO / "agent/design/mocks/iris-animated-ads/v3/first-lesson.html"

for d in [OUT_DIR, AUDIO_DIR, FRAMES_DIR]:
    d.mkdir(exist_ok=True)

TOTAL = 47.7   # seconds (window.__total() in v3 HTML)
FPS   = 30

# ─── Iris-only cues ───────────────────────────────────────────────────────────
# Start times from v3/first-lesson.html (commit 4259462).
# Clip filenames match the clips synthesised by render.py for the previous
# render. The HTML now uses Unicode quotes/umlauts; the earlier render.py
# ASCII-normalised them before TTS; the spoken output is equivalent.
IRIS_CUES = [
    {
        "t":    0.3,
        "clip": "iris-hi--i-m-iris--i-ll-help-you-le.mp3",
        "text": "Hi, I'm Iris! I'll help you learn Deutsch. What do you know so far?",
    },
    {
        "t":    4.4,
        "clip": "iris-let-s-start-with-hallo-and-tsc.mp3",
        "text": "Let's start with hallo and tschuess. They mean hello and bye. Can you try saying hallo?",
    },
    {
        "t":    9.2,
        "clip": "iris-yes--there-you-go--now-tschues.mp3",
        "text": "Yes, there you go! Now tschuess?",
    },
    {
        "t":   11.3,
        "clip": "iris-perfect.mp3",
        "text": "Perfect!",
    },
    {
        "t":   19.1,
        "clip": "iris-say-ich-heisse-and-then-your-n.mp3",
        "text": "Say Ich heisse and then your name.",
    },
    {
        "t":   21.9,
        "clip": "iris-schoen--dich-kennenzulernen--p.mp3",
        "text": "Schoen, dich kennenzulernen, Patrick!",
    },
    {
        "t":   27.9,
        "clip": "iris-sure--here-s-a-quick-quiz-on-w.mp3",
        "text": "Sure, here's a quick quiz on what we just practiced.",
    },
    {
        "t":   38.9,
        "clip": "iris-machen-wir-schluss-fuer-heute.mp3",
        "text": "Machen wir Schluss fuer heute!",
    },
    {
        "t":   41.4,
        "clip": "iris-bis-bald--patrick.mp3",
        "text": "Bis bald, Patrick!",
    },
]

# Learner bubble start times (for overlap reporting only; no audio generated).
# From v3/first-lesson.html LINES where who="you".
LEARNER_CUE_TIMES = [3.2, 8.3, 10.4, 17.9, 20.7, 26.7, 37.3, 40.2]


# ─── Audio helpers ────────────────────────────────────────────────────────────

def probe_duration(path: Path) -> float:
    """Return audio duration in seconds via ffmpeg -i stderr."""
    r = subprocess.run(
        [str(FFMPEG), "-i", str(path)],
        capture_output=True, text=True,
    )
    m = re.search(r"Duration:\s*(\d+):(\d+):([\d.]+)", r.stderr)
    if m:
        return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
    return 0.0


def load_clips() -> list[dict]:
    """Load iris clips from disk; compute durations."""
    clips = []
    for c in IRIS_CUES:
        path = AUDIO_DIR / c["clip"]
        if not path.exists():
            print(f"  [MISSING] {path.name} — cannot render", file=sys.stderr)
            sys.exit(1)
        dur = probe_duration(path)
        clips.append({
            "path":     path,
            "start":    c["t"],
            "duration": dur,
            "text":     c["text"],
        })
        print(f"  [clip] t={c['t']:.1f}s  {path.name}  ({dur:.2f}s)")
    return clips


def check_iris_overruns(clips: list[dict]) -> list[str]:
    """Every iris line whose audio runs past the start of the next iris line."""
    warnings = []
    for i, c in enumerate(clips):
        if i + 1 < len(clips):
            next_iris_t = clips[i + 1]["start"]
            gap = next_iris_t - c["start"]
        else:
            gap = TOTAL - c["start"]
        overrun = c["duration"] - gap
        if overrun > 0.05:
            warnings.append(
                f"  t={c['start']}s: \"{c['text'][:50]}\" "
                f"dur={c['duration']:.2f}s  gap_to_next_iris={gap:.2f}s  "
                f"overrun={overrun:.2f}s"
            )
    return warnings


def check_learner_overlaps(clips: list[dict]) -> list[str]:
    """Every iris line still playing when the next learner bubble appears."""
    overlaps = []
    for c in clips:
        iris_end = c["start"] + c["duration"]
        for lt in LEARNER_CUE_TIMES:
            if lt > c["start"] and lt < iris_end:
                overlap = iris_end - lt
                overlaps.append(
                    f"  iris t={c['start']}s: \"{c['text'][:50]}\" "
                    f"ends={iris_end:.2f}s  "
                    f"learner_bubble_at={lt}s  overlap={overlap:.2f}s"
                )
    return overlaps


# ─── Frame capture ────────────────────────────────────────────────────────────

INJECT_JS = """
() => {
    const ctrl = document.getElementById('controls');
    if (ctrl) ctrl.style.display = 'none';
    document.body.style.padding = '0';
    document.body.style.gap = '0';
    document.body.style.alignItems = 'flex-start';
    document.body.style.justifyContent = 'flex-start';
    const frame = document.getElementById('frame');
    if (frame) {
        frame.style.width  = '1080px';
        frame.style.height = H_PX + 'px';
    }
    const stage = document.getElementById('stage');
    if (stage) stage.style.transform = 'scale(1)';
}
""".strip()


def capture_frames(html_path: Path, H: int, ratio_name: str,
                   no_frames: bool) -> Path:
    """Capture all 30fps frames for ratio H into frames/iris-only-{ratio_name}/."""
    frames_dir = FRAMES_DIR / f"iris-only-{ratio_name}"
    frames_dir.mkdir(exist_ok=True)
    total_frames = int(TOTAL * FPS)   # 1431

    if no_frames:
        existing = sorted(frames_dir.glob("frame-*.jpg"))
        if len(existing) >= total_frames:
            print(f"  [skip] {len(existing)} cached frames for iris-only-{ratio_name}")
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
        page.wait_for_timeout(300)

        # Switch ratio
        if H == 1920:
            page.evaluate(
                "() => { if(window.setH) setH(1920); if(window.rebuild) rebuild(false); }"
            )
        elif H == 1350:
            page.evaluate(
                "() => { if(window.setH) setH(1350); if(window.rebuild) rebuild(false); }"
            )
        else:
            page.evaluate(
                "() => { if(window.setH) setH(1080); if(window.rebuild) rebuild(false); }"
            )
        page.wait_for_timeout(200)

        inject = INJECT_JS.replace("H_PX", str(H))
        page.evaluate(inject)
        page.wait_for_timeout(100)

        print(f"  [capture] {total_frames} frames for iris-only-{ratio_name}...")
        for fi in range(total_frames):
            t_sec = fi / FPS
            path  = frames_dir / f"frame-{fi:05d}.jpg"
            if path.exists():
                if fi % 300 == 0:
                    print(f"  [cache] frame {fi}/{total_frames}")
                continue

            page.evaluate(
                """(t) => {
                    window.__seek(t);
                    if (typeof endRender === 'function') endRender(t);
                }""",
                t_sec,
            )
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
    """Encode frames to video and mux iris-only audio."""

    # 1. Silence base track
    silence = AUDIO_DIR / f"silence-{int(TOTAL*10)}.wav"
    if not silence.exists():
        subprocess.run([
            str(FFMPEG), "-y", "-f", "lavfi",
            "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
            "-t", str(TOTAL), str(silence),
        ], check=True, capture_output=True)

    # 2. Video-only from JPEG frames
    video_tmp = AD_DIR / f"video_only_iris_{H}.mp4"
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

    # 3. Audio filter — iris lines only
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

def probe(path: Path) -> dict:
    """Return dict with duration, size_mb, video_info, audio_info."""
    r = subprocess.run(
        [str(FFMPEG), "-i", str(path)],
        capture_output=True, text=True,
    )
    stderr = r.stderr
    info = {}
    dur_m = re.search(r"Duration:\s*(\d+):(\d+):([\d.]+)", stderr)
    if dur_m:
        info["duration"] = (int(dur_m.group(1)) * 3600
                            + int(dur_m.group(2)) * 60
                            + float(dur_m.group(3)))
    info["size_mb"] = path.stat().st_size / 1024 / 1024
    vid_m = re.search(r"Video: (\w+)[^,]*, (\w+), (\d+)x(\d+)", stderr)
    if vid_m:
        info["video"] = (f"{vid_m.group(1)} {vid_m.group(3)}x{vid_m.group(4)} "
                         f"pix_fmt={vid_m.group(2)}")
    aud_m = re.search(r"Audio: (\w+)[^,]*, (\d+) Hz", stderr)
    if aud_m:
        info["audio"] = f"{aud_m.group(1)} {aud_m.group(2)} Hz"
    return info


def capture_beat_frames(html_path: Path, H: int, ratio_name: str,
                        beat_times: list[float]) -> dict[float, Path]:
    """Capture single-frame screenshots at the named beat times."""
    beat_dir = FRAMES_DIR / f"iris-only-{ratio_name}-beats"
    beat_dir.mkdir(exist_ok=True)
    result = {}
    file_url = f"file://{html_path}"

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(
            viewport={"width": 1080, "height": H},
            device_scale_factor=1,
        )
        page = ctx.new_page()
        page.goto(file_url, wait_until="domcontentloaded")
        page.wait_for_timeout(300)

        if H == 1920:
            page.evaluate(
                "() => { if(window.setH) setH(1920); if(window.rebuild) rebuild(false); }"
            )
        elif H == 1350:
            page.evaluate(
                "() => { if(window.setH) setH(1350); if(window.rebuild) rebuild(false); }"
            )
        else:
            page.evaluate(
                "() => { if(window.setH) setH(1080); if(window.rebuild) rebuild(false); }"
            )
        page.wait_for_timeout(200)

        inject = INJECT_JS.replace("H_PX", str(H))
        page.evaluate(inject)
        page.wait_for_timeout(100)

        for t in beat_times:
            slug = str(t).replace(".", "_")
            path = beat_dir / f"beat-{slug}.jpg"
            page.evaluate(
                """(t) => {
                    window.__seek(t);
                    if (typeof endRender === 'function') endRender(t);
                }""",
                t,
            )
            page.evaluate("() => new Promise(r => requestAnimationFrame(r))")
            page.screenshot(
                path=str(path),
                type="jpeg",
                quality=92,
                clip={"x": 0, "y": 0, "width": 1080, "height": H},
            )
            size_kb = path.stat().st_size // 1024
            result[t] = (path, size_kb)
            print(f"  [beat] t={t}s → {path.name} ({size_kb} KB)")

        browser.close()

    return result


# ─── Main ─────────────────────────────────────────────────────────────────────

BEAT_LABELS = [
    (0.5,  "Greeting"),
    (13.0, "Flashcard 1 (hallo)"),
    (16.3, "Score (2/2)"),
    (17.9, "Steering"),
    (23.5, "Popover (kennenzulernen)"),
    (29.5, "Quiz Q1"),
    (38.9, "Closing"),
    (45.5, "End panel"),
]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ratio", choices=["11", "45", "916"],
                    help="Render only this ratio (default: all three)")
    ap.add_argument("--no-frames", action="store_true",
                    help="Skip frame capture, reuse cached frames")
    args = ap.parse_args()

    ratios = [("11", 1080), ("45", 1350), ("916", 1920)]
    if args.ratio:
        ratios = [(r, H) for r, H in ratios if r == args.ratio]

    print(f"=== Source    : {HTML_SRC}")
    print(f"=== Total     : {TOTAL}s @ {FPS}fps = {int(TOTAL * FPS)} frames")
    print(f"=== Iris cues : {len(IRIS_CUES)} lines (learner turns silent)")
    print()

    # Load iris clips (verify all present, probe durations)
    print("=== Loading iris audio clips ===")
    clips = load_clips()

    iris_overruns = check_iris_overruns(clips)
    learner_overlaps = check_learner_overlaps(clips)

    if iris_overruns:
        print("\n[warn] Iris-to-iris overruns:")
        for w in iris_overruns:
            print(w)
    else:
        print("\n[ok] No iris-to-iris overruns.")

    if learner_overlaps:
        print("\n[warn] Iris audio still playing when learner bubble appears:")
        for w in learner_overlaps:
            print(w)

    all_probes = {}

    for ratio_name, H in ratios:
        label = {1080: "1:1 (1080x1080)", 1350: "4:5 (1080x1350)",
                 1920: "9:16 (1080x1920)"}[H]
        print(f"\n=== Ratio {ratio_name}: {label} ===")

        print(f"\n--- Frame capture ---")
        frames_dir = capture_frames(HTML_SRC, H, ratio_name, args.no_frames)

        output = OUT_DIR / f"first-lesson-iris-only-{ratio_name}.mp4"
        print(f"\n--- Video encode ---")
        build_video(frames_dir, clips, H, output)

        print(f"\n--- Probe ---")
        p = probe(output)
        all_probes[ratio_name] = p
        print(f"  Duration : {p.get('duration', '?'):.2f}s")
        print(f"  Size     : {p.get('size_mb', 0):.2f} MB")
        print(f"  Video    : {p.get('video', '?')}")
        print(f"  Audio    : {p.get('audio', '?')}")
        print(f"  Output   : {output}")

        print(f"\n--- Beat frames ---")
        beat_times = [t for t, _ in BEAT_LABELS]
        capture_beat_frames(HTML_SRC, H, ratio_name, beat_times)

    print("\n=== Summary ===")
    for ratio_name, H in ratios:
        output = OUT_DIR / f"first-lesson-iris-only-{ratio_name}.mp4"
        p = all_probes.get(ratio_name, {})
        print(f"  {ratio_name}: {output}  dur={p.get('duration', '?'):.2f}s  "
              f"size={p.get('size_mb', 0):.2f}MB")

    print("\n--- Iris-to-iris overruns ---")
    if iris_overruns:
        for w in iris_overruns:
            print(w)
    else:
        print("  None.")

    print("\n--- Learner overlap report ---")
    if learner_overlaps:
        for w in learner_overlaps:
            print(w)
    else:
        print("  None.")

    print("\nDone.")


if __name__ == "__main__":
    main()
