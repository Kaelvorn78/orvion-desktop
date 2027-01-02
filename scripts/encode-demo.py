#!/usr/bin/env python3
"""
Encodes a captured Electron demo manifest (JPEG frames + real timestamps) into:
  1. 1280x720 H.264 MP4 (faststart) for Reddit (r/LocalLLaMA), Show HN & X
  2. Optimized animated GIF (< 8.5 MB) for inline display in GitHub README
"""

import argparse
import json
import os
from fractions import Fraction

import av
from PIL import Image, ImageDraw, ImageFont


def load_font(candidates, size):
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                pass
    return ImageFont.load_default()


def find_chapter_label(chapters, t_ms):
    for ch in chapters:
        if ch["startMs"] <= t_ms <= ch["endMs"]:
            return ch["label"]
    if chapters:
        if t_ms < chapters[0]["startMs"]:
            return chapters[0]["label"]
        return chapters[-1]["label"]
    return "Orvion v3.0.1 — 100% Local AI Hub"


def draw_overlay(img, label, progress, font_bold, font_reg):
    w, h = img.size
    bar_h = 44
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    # Bottom chapter bar
    draw.rectangle([0, h - bar_h, w, h], fill=(7, 13, 26, 226))
    # Subtle top divider
    draw.line([(0, h - bar_h), (w, h - bar_h)], fill=(56, 189, 248, 70), width=1)
    # Progress track + active cyan bar
    prog_h = 3
    draw.rectangle([0, h - prog_h, w, h], fill=(30, 41, 59, 255))
    prog_w = max(4, int(round(w * max(0.0, min(1.0, progress)))))
    draw.rectangle([0, h - prog_h, prog_w, h], fill=(56, 189, 248, 255))

    # Left chapter text
    draw.text((18, h - bar_h + 10), label, fill=(241, 245, 249, 255), font=font_bold)

    # Right privacy/license badge
    badge_text = "100% Local · GNU GPLv3 · 127.0.0.1"
    bbox = draw.textbbox((0, 0), badge_text, font=font_reg)
    tw = bbox[2] - bbox[0]
    draw.text((w - tw - 18, h - bar_h + 12), badge_text, fill=(125, 211, 252, 235), font=font_reg)

    return Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")


def resample_indices(frames, duration_ms, target_fps):
    total_frames = max(1, int(round((duration_ms / 1000.0) * target_fps)))
    indices = []
    ptr = 0
    n = len(frames)
    for i in range(total_frames):
        target_t = (i / target_fps) * 1000.0
        while ptr + 1 < n and frames[ptr + 1]["t_ms"] <= target_t:
            ptr += 1
        indices.append((ptr, target_t))
    return indices


def encode_mp4(out_mp4, w, h, fps, frame_paths, timestamps, chapters, duration_ms, font_bold, font_reg):
    os.makedirs(os.path.dirname(out_mp4), exist_ok=True)
    container = av.open(out_mp4, mode="w", options={"movflags": "faststart"})
    stream = container.add_stream("libx264", rate=fps)
    stream.width = w
    stream.height = h
    stream.pix_fmt = "yuv420p"
    stream.options = {"crf": "23", "preset": "medium", "profile": "high"}
    stream.time_base = Fraction(1, fps)

    cache_idx = None
    cache_img = None
    for out_i, (src_idx, t_ms) in enumerate(timestamps):
        if src_idx != cache_idx:
            with Image.open(frame_paths[src_idx]) as raw:
                if raw.size != (w, h):
                    cache_img = raw.convert("RGB").resize((w, h), Image.Resampling.LANCZOS)
                else:
                    cache_img = raw.convert("RGB")
            cache_idx = src_idx
        label = find_chapter_label(chapters, t_ms)
        progress = t_ms / max(1.0, float(duration_ms))
        composited = draw_overlay(cache_img, label, progress, font_bold, font_reg)
        vf = av.VideoFrame.from_image(composited)
        vf.pts = out_i
        for pkt in stream.encode(vf):
            container.mux(pkt)

    for pkt in stream.encode():
        container.mux(pkt)
    container.close()
    size_mb = os.path.getsize(out_mp4) / (1024 * 1024)
    return len(timestamps), size_mb


def encode_gif_from_mp4(in_mp4, out_gif, target_w, target_h, src_fps, gif_fps, colors):
    stride = max(1, int(round(src_fps / gif_fps)))
    duration_ms = int(round(1000.0 / (src_fps / stride)))
    frames_q = []

    container = av.open(in_mp4)
    stream = container.streams.video[0]
    for i, frame in enumerate(container.decode(stream)):
        if i % stride != 0:
            continue
        im = frame.to_image().resize((target_w, target_h), Image.Resampling.LANCZOS)
        q = im.quantize(colors=colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        frames_q.append(q)
    container.close()

    if not frames_q:
        raise RuntimeError("No frames decoded from MP4 for GIF encoding")

    frames_q[0].save(
        out_gif,
        format="GIF",
        save_all=True,
        append_images=frames_q[1:],
        duration=duration_ms,
        loop=0,
        optimize=True,
    )
    size_mb = os.path.getsize(out_gif) / (1024 * 1024)
    return len(frames_q), duration_ms, size_mb


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--out-mp4", required=True)
    parser.add_argument("--out-gif", required=True)
    args = parser.parse_args()

    with open(args.manifest, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    w = int(manifest["width"])
    h = int(manifest["height"])
    duration_ms = float(manifest["durationMs"])
    frames_dir = manifest["framesDir"]
    chapters = manifest.get("chapters", [])
    frames = manifest["frames"]
    if not frames:
        raise RuntimeError("Manifest has zero frames")

    frame_paths = [os.path.join(frames_dir, item["file"]) for item in frames]
    bold_candidates = [
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
    ]
    reg_candidates = [
        r"C:\Windows\Fonts\segoeui.ttf",
        r"C:\Windows\Fonts\arial.ttf",
    ]
    font_bold = load_font(bold_candidates, 17)
    font_reg = load_font(reg_candidates, 14)

    mp4_fps = 15
    timestamps = resample_indices(frames, duration_ms, mp4_fps)
    mp4_count, mp4_mb = encode_mp4(
        args.out_mp4, w, h, mp4_fps, frame_paths, timestamps, chapters, duration_ms, font_bold, font_reg
    )
    print(f"[encode] MP4 OK: {args.out_mp4} ({w}x{h}, {mp4_fps} fps, {mp4_count} frames, {duration_ms/1000:.2f}s, {mp4_mb:.2f} MB)")

    # Try high-quality GIF profiles under GitHub's 10 MB README limit (target <= 8.5 MB)
    gif_profiles = [
        (768, 432, 5, 160),
        (768, 432, 5, 128),
        (640, 360, 4, 128),
        (640, 360, 3, 96),
    ]
    for gw, gh, gfps, gcolors in gif_profiles:
        gcount, gdur, gmb = encode_gif_from_mp4(args.out_mp4, args.out_gif, gw, gh, mp4_fps, gfps, gcolors)
        print(f"[encode] GIF candidate: {gw}x{gh} ~{1000.0/gdur:.1f} fps, {gcolors} colors, {gcount} frames -> {gmb:.2f} MB")
        if gmb <= 8.5:
            print(f"[encode] GIF OK: {args.out_gif} ({gw}x{gh}, {gcount} frames, {gmb:.2f} MB)")
            break


if __name__ == "__main__":
    main()
