"""
Processes raw generated Türkiye isometric sprites into crisp alpha-transparent,
edge-defringed, daylight-baked WebP architecture assets and PNG unit sprites.
"""

from __future__ import annotations

import math
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ARTIFACT_DIR = Path(
    r"C:\Users\Test1\.gemini\antigravity\brain\f3758c13-92e5-460f-88cb-e4ddaf7328e0"
)
ARCH_OUT = ROOT / "public" / "assets" / "architecture"
UNIT_OUT = ROOT / "public" / "assets" / "sprites" / "units"
RAW_OUT = ROOT / "raw_sprites" / "turkiye"

BUILDING_NAMES = [
    "belediye",
    "mustakil_ev",
    "apartman_eski",
    "apartman_orta",
    "apartman_modern",
    "esnaf_dukkani",
    "is_merkezi",
    "avm",
    "mahalle_camii",
    "cay_bahcesi",
    "sanayi_atolyesi",
    "karakol",
    "nobet_kulesi",
    "beton_duvar",
    "nizamiye_kapisi",
    "hukumet_konagi",
    "ilkokul",
    "pazar_yeri",
    "tmo_silo",
    "tren_istasyonu",
    "su_deposu",
    "saat_kulesi",
    "meydan_havuzu",
    "konak_ev",
    "apartman_carsi",
    "insaat_binasi",
]

UNIT_NAMES = [
    "piyade",
    "makineli_tufekci",
    "vatandas",
]

MAX_DIM_BUILDING = 560
MAX_DIM_UNIT = 256


def find_latest_artifact(prefix: str) -> Path | None:
    if prefix == "belediye":
        pref = sorted(ARTIFACT_DIR.glob("belediye_cumhuriyet_*.jpg")) + sorted(
            ARTIFACT_DIR.glob("belediye_cumhuriyet_*.png")
        )
        if pref:
            return pref[-1]
    matches = sorted(ARTIFACT_DIR.glob(f"{prefix}_*.jpg")) + sorted(
        ARTIFACT_DIR.glob(f"{prefix}_*.png")
    )
    if matches:
        return matches[-1]
    raw_matches = sorted(RAW_OUT.glob(f"{prefix}.*"))
    return raw_matches[-1] if raw_matches else None


def chroma_key_magenta(im: Image.Image, max_dim: int) -> Image.Image:
    rgba = im.convert("RGBA")
    w, h = rgba.size
    work_max = max(max_dim * 2, 768)
    if max(w, h) > work_max:
        scale = work_max / max(w, h)
        rgba = rgba.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)

    arr = np.asarray(rgba, dtype=np.float32).copy()
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]

    border = np.concatenate(
        [arr[0, :, :3], arr[-1, :, :3], arr[:, 0, :3], arr[:, -1, :3]], axis=0
    )
    bg = np.median(border, axis=0)
    is_magenta = (bg[0] > 175) and (bg[2] > 175) and (bg[1] < 110)

    if is_magenta:
        rb_min = np.minimum(r, b)
        magenta_excess = rb_min - g
        dist_bg = np.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2)

        hard_bg = (dist_bg < 90.0) | (
            (magenta_excess > 70.0) & (r > 135.0) & (b > 135.0)
        )
        soft_factor = np.clip((76.0 - magenta_excess) / (76.0 - 22.0), 0.0, 1.0)
        soft_factor = np.where(hard_bg, 0.0, soft_factor)
        new_a = a * soft_factor

        # Despill any magenta fringe on edges
        spill = np.maximum(0.0, magenta_excess - 12.0)
        despill_mask = (spill > 0.0) & (new_a > 0.0)
        if np.any(despill_mask):
            target_rb = g + 14.0
            r = np.where(despill_mask, np.minimum(r, target_rb), r)
            b = np.where(despill_mask, np.minimum(b, target_rb), b)

        new_a = np.where(new_a < 22.0, 0.0, new_a)
        arr[:, :, 0] = np.clip(r, 0, 255)
        arr[:, :, 1] = np.clip(g, 0, 255)
        arr[:, :, 2] = np.clip(b, 0, 255)
        arr[:, :, 3] = np.clip(new_a, 0, 255)
    else:
        dist_bg = np.sqrt((r - bg[0]) ** 2 + (g - bg[1]) ** 2 + (b - bg[2]) ** 2)
        soft_factor = np.clip((dist_bg - 35.0) / 35.0, 0.0, 1.0)
        arr[:, :, 3] = np.where(a * soft_factor < 22.0, 0.0, a * soft_factor)

    out = Image.fromarray(arr.astype(np.uint8), mode="RGBA")
    bbox = out.getbbox()
    if bbox is not None:
        ow, oh = out.size
        pad = 4
        out = out.crop(
            (
                max(0, bbox[0] - pad),
                max(0, bbox[1] - pad),
                min(ow, bbox[2] + pad),
                min(oh, bbox[3] + pad),
            )
        )

    cw, ch = out.size
    if max(cw, ch) > max_dim:
        scale = max_dim / max(cw, ch)
        out = out.resize(
            (max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))),
            Image.Resampling.LANCZOS,
        )
    return out


def daylight_bake(im: Image.Image, stone_like: bool = False) -> Image.Image:
    """Matches scripts/bake-architecture.mjs warm directional daylight shading."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    data = np.asarray(rgba, dtype=np.float32)

    fine = np.asarray(
        rgba.filter(ImageFilter.GaussianBlur(radius=1.2)), dtype=np.float32
    )
    medium = np.asarray(
        rgba.filter(ImageFilter.GaussianBlur(radius=4.8)), dtype=np.float32
    )
    wide = np.asarray(
        rgba.filter(ImageFilter.GaussianBlur(radius=18.0)), dtype=np.float32
    )

    def lum(a: np.ndarray) -> np.ndarray:
        return a[:, :, 0] * 0.259 + a[:, :, 1] * 0.636 + a[:, :, 2] * 0.105

    def smooth(x: np.ndarray) -> np.ndarray:
        c = np.clip(x, 0.0, 1.0)
        return c * c * (3.0 - 2.0 * c)

    alpha = data[:, :, 3]
    mask = alpha > 0

    l = lum(data)
    plane = lum(wide)
    mid = lum(medium)
    edge = l - lum(fine)

    u = np.linspace(0.0, 1.0, w, dtype=np.float32)[None, :]
    v = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]

    sky = smooth((0.86 - v) / 0.78)
    side = smooth((u - 0.29) * 2.4)
    exposure = 0.59 * smooth((plane - 49.0) / 94.0) + 0.41 * smooth((mid - 45.0) / 103.0)
    rim = 1.0 - (fine[:, :, 3] / 255.0)

    nx = np.roll(mid, -2, axis=1)
    nx[:, -2:] = mid[:, -2:]
    ny = np.roll(mid, 2, axis=0)
    ny[:2, :] = mid[:2, :]
    bevel = np.clip((nx + ny - mid * 2.0) * 0.26, -10.0, 12.0)

    lift = sky * 10.0 + side * 5.0 - 5.0 + (exposure - 0.38) * 18.0
    ao = smooth((plane - mid - 7.0) / 44.0) * 0.16 + smooth((v - 0.76) * 4.0) * 0.14
    face = 0.91 + 0.17 * sky + 0.13 * side + 0.13 * exposure - ao
    spec = (edge * 0.15 + (l - mid) * 0.065 + bevel + lift + rim * (10.0 + 38.0 * sky)) * (
        0.4 + 0.6 * smooth(l / 78.0)
    )
    shadow = 1.0 - exposure
    warmth = (side * 0.36 + sky * 0.30 + exposure * 0.42) * 0.095
    sat_boost = 1.08 if stone_like else 1.12

    out = data.copy()
    tones = [1.0 + warmth - 0.06 * shadow, 1.0 + 0.22 * warmth, 1.0 - 0.62 * warmth + 0.10 * shadow]
    bounces = [0.0, 3.0 * shadow, 6.5 * shadow]

    for c in range(3):
        ch = l + (data[:, :, c] - l) * sat_boost
        lit = ch * face * tones[c] + spec + bounces[c]
        val = np.maximum(0.0, lit + (data[:, :, c] - lit) * (0.14 + 0.28 * smooth((l - 85.0) / 106.0)))
        hi = val > 214.0
        val = np.where(hi, 214.0 + 41.0 * (1.0 - np.exp(-(val - 214.0) / 52.0)), val)
        out[:, :, c] = np.where(mask, np.clip(np.round(val), 0, 255), 0)

    out[:, :, 3] = alpha
    return Image.fromarray(out.astype(np.uint8), mode="RGBA")


def main() -> None:
    ARCH_OUT.mkdir(parents=True, exist_ok=True)
    UNIT_OUT.mkdir(parents=True, exist_ok=True)
    RAW_OUT.mkdir(parents=True, exist_ok=True)

    done_b = 0
    for name in BUILDING_NAMES:
        src = find_latest_artifact(name)
        if not src:
            print(f"[MISSING BUILDING] {name}")
            continue
        max_dim = 640 if name in ("apartman_modern", "avm", "belediye", "hukumet_konagi", "ilkokul", "pazar_yeri", "tmo_silo") else MAX_DIM_BUILDING
        with Image.open(src) as im:
            keyed = chroma_key_magenta(im, max_dim)
            baked = daylight_bake(keyed, stone_like=name in ("mahalle_camii", "nobet_kulesi", "beton_duvar", "nizamiye_kapisi", "belediye", "tmo_silo", "su_deposu", "saat_kulesi", "meydan_havuzu"))
            dst = ARCH_OUT / f"turkiye_{name}.webp"
            baked.save(dst, "WEBP", quality=94, method=4)
            print(f"[OK BUILDING] {name} -> {dst.name} ({baked.size[0]}x{baked.size[1]})")
            done_b += 1

    done_u = 0
    for name in UNIT_NAMES:
        src = find_latest_artifact(name)
        if not src:
            print(f"[MISSING UNIT] {name}")
            continue
        with Image.open(src) as im:
            keyed = chroma_key_magenta(im, MAX_DIM_UNIT)
            dst = UNIT_OUT / f"{name}.png"
            keyed.save(dst, "PNG", optimize=True)
            print(f"[OK UNIT] {name} -> {dst.name} ({keyed.size[0]}x{keyed.size[1]})")
            done_u += 1

    print(f"Summary: {done_b}/{len(BUILDING_NAMES)} buildings, {done_u}/{len(UNIT_NAMES)} units.")


if __name__ == "__main__":
    main()
