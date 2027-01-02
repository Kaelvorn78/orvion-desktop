#!/usr/bin/env python3
"""Genere les icônes Windows et macOS sans dependance externe."""

from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path


def png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def encode_png(width: int, height: int, rgba: bytes) -> bytes:
    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)
        raw.extend(rgba[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=9)
    return b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) + png_chunk(b"IDAT", idat) + png_chunk(b"IEND", b"")


def render_icon(size: int) -> bytes:
    buf = bytearray(size * size * 4)
    c = (size - 1) / 2.0
    r_outer = size * 0.46
    corner = size * 0.22

    for y in range(size):
        for x in range(size):
            # Rounded square SDF
            dx = abs(x - c) - (r_outer - corner)
            dy = abs(y - c) - (r_outer - corner)
            dist_box = math.hypot(max(dx, 0.0), max(dy, 0.0)) + min(max(dx, dy), 0.0) - corner

            # Smooth alpha edge
            alpha = max(0.0, min(1.0, 0.5 - dist_box))
            if alpha <= 0.0:
                continue

            u = x / max(size - 1, 1)
            v = y / max(size - 1, 1)

            # Deep indigo/slate background gradient
            bg_r = 12 + (24 - 12) * u + 14 * (1 - v)
            bg_g = 18 + (28 - 18) * u + 10 * v
            bg_b = 34 + (58 - 34) * u + 20 * (1 - v)

            # Radial cyan-violet glow centered slightly up
            gx = (x - c) / (size * 0.34)
            gy = (y - c * 0.96) / (size * 0.34)
            glow = math.exp(-(gx * gx + gy * gy) * 1.35)
            r = bg_r + glow * 45
            g = bg_g + glow * 115
            b = bg_b + glow * 175

            # Outer subtle border ring
            if -size * 0.022 < dist_box < 0.0:
                r = r * 0.6 + 80 * 0.4
                g = g * 0.6 + 170 * 0.4
                b = b * 0.6 + 255 * 0.4

            # Glowing AI orb ring
            d_center = math.hypot(x - c, y - c) / size
            ring = math.exp(-((d_center - 0.25) / 0.032) ** 2)
            # Inner core pulse
            core = math.exp(-((d_center) / 0.115) ** 2)
            # 3 small orbital nodes (Strata / Telegram / Cornelius)
            node_glow = 0.0
            for ang in (-math.pi / 2, math.pi / 6, 5 * math.pi / 6):
                nx = c + math.cos(ang) * size * 0.25
                ny = c + math.sin(ang) * size * 0.25
                dn = math.hypot(x - nx, y - ny) / size
                node_glow = max(node_glow, math.exp(-(dn / 0.055) ** 2))

            r += ring * 55 + core * 140 + node_glow * 120
            g += ring * 185 + core * 225 + node_glow * 240
            b += ring * 255 + core * 255 + node_glow * 255

            idx = (y * size + x) * 4
            buf[idx] = int(max(0, min(255, r)))
            buf[idx + 1] = int(max(0, min(255, g)))
            buf[idx + 2] = int(max(0, min(255, b)))
            buf[idx + 3] = int(max(0, min(255, alpha * 255)))
    return bytes(buf)


def build_ico(sizes: list[int]) -> bytes:
    pngs = [(s, encode_png(s, s, render_icon(s))) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(pngs))
    entries = bytearray()
    payload = bytearray()
    offset = 6 + 16 * len(pngs)
    for s, data in pngs:
        w = 0 if s >= 256 else s
        h = 0 if s >= 256 else s
        entries.extend(struct.pack("<BBBBHHII", w, h, 0, 0, 1, 32, len(data), offset))
        payload.extend(data)
        offset += len(data)
    return header + bytes(entries) + bytes(payload)


def main() -> None:
    out_dir = Path(__file__).resolve().parent.parent / "assets"
    out_dir.mkdir(parents=True, exist_ok=True)
    # Separate native-resolution icon: electron-builder requires at least 512 px on macOS.
    png_mac = encode_png(512, 512, render_icon(512))
    (out_dir / "icon-mac.png").write_bytes(png_mac)
    png_256 = encode_png(256, 256, render_icon(256))
    (out_dir / "icon.png").write_bytes(png_256)
    ico = build_ico([16, 24, 32, 48, 64, 128, 256])
    (out_dir / "icon.ico").write_bytes(ico)
    print(f"Generated {out_dir / 'icon.png'} ({len(png_256)} B) and icon.ico ({len(ico)} B), icon-mac.png ({len(png_mac)} B)")


if __name__ == "__main__":
    main()
