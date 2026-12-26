"""
Fast NumPy-accelerated Sprite Processing Pipeline for Age of Empires II — Web Edition.

Processes raw generated isometric sprites in `raw_sprites/` into crisp, alpha-transparent,
edge-defringed, tightly cropped PNGs inside `public/assets/sprites/`.
"""

from __future__ import annotations

from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "raw_sprites"
OUT_DIR = ROOT / "public" / "assets" / "sprites"

MAX_SIZE_BY_FOLDER = {
    "units": 256,
    "buildings": 512,
    "resources": 256,
    "ui": 256,
}


def process_image(im: Image.Image, max_dim: int) -> Image.Image:
    rgba = im.convert("RGBA")
    # Downscale giant 1024+ raw images slightly first for crisp LANCZOS quality & speed
    w, h = rgba.size
    work_max = max(max_dim * 2, 512)
    if max(w, h) > work_max:
        scale = work_max / max(w, h)
        rgba = rgba.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)

    arr = np.asarray(rgba, dtype=np.float32).copy()
    r = arr[:, :, 0]
    g = arr[:, :, 1]
    b = arr[:, :, 2]
    a = arr[:, :, 3]

    # Sample borders to detect background color
    border = np.concatenate([
        arr[0, :, :3],
        arr[-1, :, :3],
        arr[:, 0, :3],
        arr[:, -1, :3],
    ], axis=0)
    bg = np.median(border, axis=0)
    is_magenta = (bg[0] > 175) and (bg[2] > 175) and (bg[1] < 110)

    if is_magenta:
        # Magenta-ness score: how far R and B exceed G (robust to JPEG artifacts & soft edges)
        rb_min = np.minimum(r, b)
        magenta_excess = rb_min - g
        dist_bg = np.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2)

        # Hard background mask (high magenta excess or close to pure magenta backdrop)
        hard_bg = (dist_bg < 92.0) | ((magenta_excess > 72.0) & (r > 135.0) & (b > 135.0))

        # Soft alpha ramp for anti-aliased boundary pixels
        # Maps magenta_excess in [24 .. 78] -> alpha [1 .. 0]
        soft_factor = np.clip((78.0 - magenta_excess) / (78.0 - 24.0), 0.0, 1.0)
        soft_factor = np.where(hard_bg, 0.0, soft_factor)
        new_a = a * soft_factor

        # Despill magenta fringe on semi-transparent / edge pixels so no pink halo remains
        spill = np.maximum(0.0, magenta_excess - 14.0)
        despill_mask = (spill > 0.0) & (new_a > 0.0)
        if np.any(despill_mask):
            # Clamp R and B closer to G on magenta-contaminated edge pixels
            target_rb = g + 16.0
            r = np.where(despill_mask, np.minimum(r, target_rb), r)
            b = np.where(despill_mask, np.minimum(b, target_rb), b)

        # Clean near-zero alpha dust
        new_a = np.where(new_a < 22.0, 0.0, new_a)
        arr[:, :, 0] = np.clip(r, 0, 255)
        arr[:, :, 1] = np.clip(g, 0, 255)
        arr[:, :, 2] = np.clip(b, 0, 255)
        arr[:, :, 3] = np.clip(new_a, 0, 255)
    else:
        # Generic solid background fallback
        dist_bg = np.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2)
        soft_factor = np.clip((dist_bg - 35.0) / 35.0, 0.0, 1.0)
        arr[:, :, 3] = np.where(a * soft_factor < 22.0, 0.0, a * soft_factor)

    out = Image.fromarray(arr.astype(np.uint8), mode="RGBA")
    bbox = out.getbbox()
    if bbox is not None:
        ow, oh = out.size
        pad = 4
        out = out.crop((
            max(0, bbox[0] - pad),
            max(0, bbox[1] - pad),
            min(ow, bbox[2] + pad),
            min(oh, bbox[3] + pad),
        ))

    cw, ch = out.size
    if max(cw, ch) > max_dim:
        scale = max_dim / max(cw, ch)
        out = out.resize((max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))), Image.Resampling.LANCZOS)

    return out


def process_all() -> None:
    if not RAW_DIR.exists():
        print(f"No raw_sprites directory found at {RAW_DIR}")
        return

    count = 0
    for src_path in sorted(RAW_DIR.rglob("*")):
        if not src_path.is_file() or src_path.suffix.lower() not in {".png", ".jpg", ".jpeg", ".webp"}:
            continue
        rel = src_path.relative_to(RAW_DIR)
        category = rel.parts[0] if len(rel.parts) > 1 else "units"
        max_dim = MAX_SIZE_BY_FOLDER.get(category, 256)
        dst_path = (OUT_DIR / rel).with_suffix(".png")
        dst_path.parent.mkdir(parents=True, exist_ok=True)

        with Image.open(src_path) as im:
            final = process_image(im, max_dim)
            final.save(dst_path, "PNG", optimize=True)
            print(f"[OK] {rel} -> {dst_path.relative_to(ROOT)} ({final.size[0]}x{final.size[1]})", flush=True)
            count += 1

    print(f"Processed {count} sprites cleanly.", flush=True)


if __name__ == "__main__":
    process_all()
