"""Exports the full 3D Turkish town model into WebGL2-ready binary assets:
  - public/assets/inside/town3d.bin.gz
  - public/assets/inside/town_atlas.webp

Uses the exact same procedural 3D geometry as scripts/town/town.py so every building,
sign, landmark, tree, vehicle, wall, and street lines up 1:1 with the RTS map.
"""
import base64
import gzip
import json
import math
import os
import re
import struct
import sys
import time
from collections import defaultdict
from contextlib import ExitStack
from functools import partial
from unittest.mock import patch

import cv2
import numpy as np
from PIL import Image, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'inside')
os.chdir(HERE)
if HERE not in sys.path:
    sys.path.insert(0, HERE)

# 1. Patch atlas.font gracefully for Linux hosts without Google/Inter fonts
import atlas  # noqa: E402

_FONT_CANDIDATES = [
    '/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf',
    '/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed-Bold.ttf',
    '/usr/share/fonts/truetype/crosextra/Carlito-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',
]
_FALLBACK_FONTS = [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/freefont/FreeSansBold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',
]
_AVAIL_FONTS = [p for p in _FALLBACK_FONTS if os.path.exists(p)]


def _safe_font(sz, w=0):
    p = _FONT_CANDIDATES[w % len(_FONT_CANDIDATES)]
    if os.path.exists(p):
        return ImageFont.truetype(p, sz)
    if _AVAIL_FONTS:
        return ImageFont.truetype(_AVAIL_FONTS[w % len(_AVAIL_FONTS)], sz)
    return ImageFont.load_default()


atlas.font = _safe_font

# Build the sign atlas and export WebP directly to public/assets/inside/town_atlas.webp
os.makedirs(OUT_DIR, exist_ok=True)
atlas.build('/tmp/town_atlas_export.bin')
atlas_png = os.path.join(HERE, 'atlas.png')
if os.path.exists(atlas_png):
    im = Image.open(atlas_png).convert('RGB')
    im.save(os.path.join(OUT_DIR, 'town_atlas.webp'), 'WEBP', quality=88, method=4)
    os.remove(atlas_png)
if os.path.exists('/tmp/town_atlas_export.bin'):
    os.remove('/tmp/town_atlas_export.bin')
print('Saved town_atlas.webp')

# 2. Patch parts.leaves BEFORE buildings/life/town import it so foliage has real-time triangle budgets
#    while keeping lush volumetric silhouettes and smooth spherical canopy normals.
import geo  # noqa: E402
import parts  # noqa: E402
from tea_service import tea_service  # noqa: E402

# Live city coordinates have +Y pointing south. Mirror the individual sign
# regions so that their lettering is readable when seen from the street.
for name, (u0, v0, u1, v1) in parts.UVT.items():
    parts.UVT[name] = (u1, v0, u0, v1)

_orig_leaves = parts.leaves


def _rt_leaves(m, C, R, k, size, col, rng, mat=geo.LEAF, up=.25, sq=1., shell=.55):
    C_arr = np.asarray(C, geo.F).reshape(-1, 3)
    total = len(C_arr) * k
    if total > 90:
        # Scale leaf count down ~6x and enlarge leaf clusters ~2.1x for full-volume real-time canopies
        scale_k = max(0.14, min(0.32, 260.0 / max(total, 1)))
        k_new = max(5, int(round(k * scale_k)))
        size_new = size * min(2.35, math.sqrt(k / max(k_new, 1)) * 0.92)
    else:
        k_new, size_new = k, size
    return _orig_leaves(m, C, R, k_new, size_new, col, rng, mat=mat, up=up, sq=sq, shell=shell)


parts.leaves = _rt_leaves

# 3. Enhance buildings.body & clocktower so walking 360 degrees around the back of every
#    building reveals architectural windows and all 4 clock faces instead of blank walls!
import buildings  # noqa: E402

_orig_body = buildings.body


def _rich_body(m, w, d, z0, z1, col, seed, age, mat=geo.PLASTER):
    h = z1 - z0
    if h < 2.2 or mat == geo.CONC or (w < 3.5 and d < 3.5):
        return _orig_body(m, w, d, z0, z1, col, seed, age, mat)
    rng_b = np.random.default_rng(int(abs(seed * 100000) + w * 13 + d * 29 + z0 * 7) % (1 << 30))
    fh = 2.85
    nf = max(1, int(round(h / fh)))
    step_z = h / nf
    for frm, W in ((m.fnx(0, 0), d), (m.fny(0, 0), w)):
        with frm:
            if W < 3.2:
                parts.rects(m, [(0, W, z0, z1)], 0, col, mat, seed, age)
                continue
            nb = max(1, min(6, int(round((W - 1.0) / 3.2))))
            bw = (W - 0.8) / nb
            ops = []
            for fi in range(nf):
                fz = z0 + fi * step_z
                if fz < 0.4 and nf > 1:
                    # Ground-floor back wall: smaller high windows or utility windows
                    for bi in range(nb):
                        if rng_b.random() < 0.55:
                            c = 0.4 + (bi + 0.5) * bw
                            ops.append((c - 0.5, c + 0.5, fz + 1.25, min(z1 - 0.25, fz + 2.15)))
                else:
                    for bi in range(nb):
                        if rng_b.random() < 0.82:
                            c = 0.4 + (bi + 0.5) * bw
                            ww = min(1.35, bw - 0.9)
                            if ww > 0.5:
                                ops.append((c - ww * 0.5, c + ww * 0.5, fz + 0.92, min(z1 - 0.3, fz + 2.18)))
            parts.wall(m, 0, W, z0, z1, ops, col, mat, seed, age, 0.14)
            for o in ops:
                parts.window(m, *o, rng_b, dep=0.14, fr=parts.WHITE, sill=True, div=2 if (o[1] - o[0]) > 1.0 else 1)


buildings.body = _rich_body

_orig_clocktower = buildings.clocktower


def _clocktower_4sides(m, x, y, H=12.5):
    _orig_clocktower(m, x, y, H)
    # Add the remaining two clock faces and arched windows on -y and -x sides
    with m.at(x, y):
        z = H - 3.88
        for fr in (m.fny(-1.25, -1.25), m.fnx(-1.25, -1.25)):
            with fr:
                u0, v0, u1, v1 = parts.UVT['clock']
                n = 28
                P, U = [], []
                c = (1.25, z + 1.34)
                r = 0.95
                for i in range(n):
                    a, b = 2 * np.pi * i / n, 2 * np.pi * (i + 1) / n
                    P.append([
                        (c[0], .05, c[1]),
                        (c[0] + r * math.cos(a), .05, c[1] + r * math.sin(a)),
                        (c[0] + r * math.cos(b), .05, c[1] + r * math.sin(b)),
                    ])
                    g = lambda t, k=1.: ((u0 + u1) / 2 + k * math.cos(t) * (u1 - u0) * .485, (v0 + v1) / 2 - k * math.sin(t) * (v1 - v0) * .485)
                    U.append([g(0, 0), g(a), g(b)])
                m.add(P, U, (255, 255, 255), geo.TEX)
                buildings.archwin(m, 1.25, 4.3, .6, 1.2, .05)
                if H > 11.5:
                    buildings.archwin(m, 1.25, 6.3, .5, 1.0, .05)


buildings.clocktower = _clocktower_4sides

# 4. Now import town.py (it executes scene setup & builds OBJ, LIBS, INST, STREAM, etc.)
t0 = time.time()
import town  # noqa: E402
print(f'Built town model in {time.time() - t0:.1f}s: {len(town.OBJ)} OBJ, {len(town.LIBS)} LIBS, {len(town.INST)} INST')


# 5. Deduplicate rotated library keys -> canonical base mesh + yaw angle!
#    e.g., car3_2 -> ('car3', 90 deg), lamp_90 -> ('lamp', 90 deg), bench_225 -> ('bench', 225 deg)
ROT_8_RE = re.compile(r'^(car\d+|tractor|bus|sheep)_(\d)$')
ROT_DEG_RE = re.compile(r'^(lamp|bench|dumpster|busstop|simitci|pota|direk)_(\d+)(_.*)?$')
TAVUK_RE = re.compile(r'^tavuk_(\d)$')

# Direct builders at rot=0 for rotated furniture so we never duplicate a model across angles
ROT0_BUILDERS = {
    'lamp': lambda M: town.life.lamp(M, 0, 0, 0),
    'bench': lambda M: town.life.bench(M, 0, 0, 0),
    'dumpster': lambda M: town.life.dumpster(M, 0, 0, 0, town.R_(3)),
    'busstop': lambda M: town.life.busstop(M, 0, 0, 0),
    'simitci': lambda M: town.life.simitci(M, 0, 0, 0, town.R_(5)),
    'pota': lambda M: town.life.hoop(M, 0, 0, 0),
}


def canonical_lib(key):
    """Returns (baseKey, yawRad, buildKey) where buildKey is an existing key in town.LIBS or ROT0_BUILDERS."""
    m = ROT_8_RE.match(key)
    if m:
        base, q = m.group(1), int(m.group(2))
        return base, q * (math.pi / 4.0), f'{base}_0'
    m = ROT_DEG_RE.match(key)
    if m:
        name, deg, tail = m.group(1), int(m.group(2)), m.group(3) or ''
        if name == 'direk':
            base = f'direk{tail}'
            bkey = f'direk_0{tail}'
            if bkey in town.LIBS:
                return base, math.radians(deg), bkey
            return key, 0.0, key
        if name in ROT0_BUILDERS:
            return f'{name}{tail}', math.radians(deg), f'__rot0__{name}'
        return key, 0.0, key
    m = TAVUK_RE.match(key)
    if m:
        q = int(m.group(1))
        return 'tavuk', math.radians(q * 90), 'tavuk_0'
    return key, 0.0, key


# 6. Vertex packer: converts a geo.Mesh -> deduplicated 32-byte vertices + uint32 indices
#    Vertex stride = 32 bytes:
#      0..11:  float32[3] pos
#      12..14: int8[3]    normal (-127..127)
#      15:     int8       sway (0..127)
#      16..23: float32[2] uv
#      24..26: uint8[3]   rgb
#      27:     uint8      par (0..255)
#      28:     uint8      mat (0..25)
#      29:     uint8      seed (0..255)
#      30:     uint8      ao (0..255)
#      31:     uint8      lit (0..255: 0=none, 160..255=night glow)
def pack_mesh(mesh, origin=(0.0, 0.0, 0.0), is_vehicle=False, is_lamp=False, drop_low_leaves=False):
    if not mesh or not mesh.P:
        return np.zeros((0, 32), np.uint8), np.zeros((0,), np.uint32), [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]

    P = np.concatenate(mesh.P).astype(np.float32)  # (NT, 3, 3)
    UV = np.concatenate(mesh.UV).astype(np.float32)  # (NT, 3, 2)
    C = np.concatenate(mesh.C).astype(np.uint8)  # (NT, 4) -> r, g, b, mat
    S = np.concatenate(mesh.S).astype(np.float32)  # (NT,)
    R = np.concatenate(mesh.R).astype(np.float32)  # (NT,)
    NI = np.concatenate(mesh.NI).astype(np.int32)  # (NT,)
    NR = np.concatenate(mesh.N).astype(np.float32) if mesh.N else np.zeros((0, 3, 3), np.float32)

    ok = np.isfinite(P).all((1, 2))
    if not ok.all():
        P, UV, C, S, R, NI = P[ok], UV[ok], C[ok], S[ok], R[ok], NI[ok]
    if len(P) == 0:
        return np.zeros((0, 32), np.uint8), np.zeros((0,), np.uint32), [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]

    # Translate to anchor-local coordinates
    ox, oy, oz = origin
    if ox != 0.0 or oy != 0.0 or oz != 0.0:
        P = P - np.array([ox, oy, oz], np.float32)

    NT = len(P)
    # Compute face normals
    e1 = P[:, 1] - P[:, 0]
    e2 = P[:, 2] - P[:, 0]
    fn = np.cross(e1, e2)
    fl = np.linalg.norm(fn, axis=1, keepdims=True)
    valid_tri = fl[:, 0] > 1e-8
    if not valid_tri.all():
        P, UV, C, S, R, NI, fn, fl = (
            P[valid_tri], UV[valid_tri], C[valid_tri], S[valid_tri],
            R[valid_tri], NI[valid_tri], fn[valid_tri], fl[valid_tri],
        )
        NT = len(P)
        if NT == 0:
            return np.zeros((0, 32), np.uint8), np.zeros((0,), np.uint32), [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]
    fn = fn / fl

    # Per-vertex normals
    N = np.repeat(fn[:, None, :], 3, axis=1)  # (NT, 3, 3)
    has_n = NI >= 0
    if has_n.any():
        vn = NR[NI[has_n]]
        vl = np.linalg.norm(vn, axis=2, keepdims=True)
        N[has_n] = vn / np.maximum(vl, 1e-6)

    mat = C[:, 3]
    # For LEAF triangles, use the spherical canopy normal stored in UV[:,0,0..1] and UV[:,1,0]
    is_leaf = mat == geo.LEAF
    if is_leaf.any():
        rn = np.stack([UV[is_leaf, 0, 0], UV[is_leaf, 0, 1], UV[is_leaf, 1, 0]], axis=1)
        rl = np.linalg.norm(rn, axis=1, keepdims=True)
        good_rn = rl[:, 0] > 0.1
        if good_rn.any():
            leaf_idx = np.nonzero(is_leaf)[0][good_rn]
            rn_norm = rn[good_rn] / rl[good_rn]
            f_leaf = fn[leaf_idx]
            flip = (f_leaf * rn_norm).sum(axis=1, keepdims=True) < 0
            f_leaf = np.where(flip, -f_leaf, f_leaf)
            blended = rn_norm + f_leaf * 0.35
            blended /= np.maximum(np.linalg.norm(blended, axis=1, keepdims=True), 1e-6)
            N[leaf_idx] = blended[:, None, :]
        # Leaf coordinates for clustered silhouettes at eye level
        UV[is_leaf] = [[0, 0], [1, 0], [.5, 1]]

    # Quantize positions (1/256m ≈ 4mm) and non-atlas UVs (1/64m) to exact binary fractions for clean deduplication & 2x smaller gzip
    P = (np.round(P * 256.0) * (1.0 / 256.0)).astype(np.float32)
    is_atlas = (mat == geo.TEX) | (mat == geo.FLAGM)
    if (~is_atlas).any():
        UV[~is_atlas] = (np.round(UV[~is_atlas] * 64.0) * (1.0 / 64.0)).astype(np.float32)
    if is_atlas.any():
        UV[is_atlas] = (np.round(UV[is_atlas] * 2048.0) * (1.0 / 2048.0)).astype(np.float32)

    # Sway weights (for subtle breeze animation in VS)
    sway = np.zeros((NT, 3), np.int8)
    if is_leaf.any():
        sway[is_leaf] = 75
    is_flag = mat == geo.FLAGM
    if is_flag.any():
        # Use the whole flag width, so adjacent panels sharing a vertex
        # move together. Per-triangle min/max tears the cloth at each seam.
        u0, _, u1, _ = parts.UVT['flag']
        fraction = (UV[is_flag, :, 0] - u0) / (u1 - u0)
        sway[is_flag] = np.clip(fraction * 110., 0, 110).astype(np.int8)
    is_grass = (mat == geo.GRASS) | (mat == geo.STRAW)
    if is_grass.any():
        sway[is_grass] = 55

    # Analytical per-vertex ambient occlusion (grounded contact darkening + underside shading)
    pz = P[:, :, 2]  # (NT, 3)
    nz = N[:, :, 2]
    ao = np.full((NT, 3), 0.94, np.float32)
    ao *= 0.80 + 0.20 * np.clip(pz / 0.85, 0.0, 1.0)
    ao *= np.where(nz < -0.3, 0.72, 1.0)
    if is_leaf.any():
        lz = pz[is_leaf]
        z_lo, z_hi = float(lz.min()), float(lz.max())
        z_frac = (lz - z_lo) / max(0.5, z_hi - z_lo)
        ao[is_leaf] = np.clip(0.62 + 0.38 * z_frac, 0.55, 1.0)
    ao_u8 = np.clip(np.round(ao * 32.0) * 8, 8, 255).astype(np.uint8)

    # Night emissive / window glow flag (aMeta.w)
    lit = np.zeros(NT, np.uint8)
    if is_vehicle:
        cr, cg, cb = C[:, 0].astype(np.int32), C[:, 1].astype(np.int32), C[:, 2].astype(np.int32)
        head = (cr > 235) & (cg > 230) & (cb > 200) & (mat == geo.METAL)
        tail = (cr > 155) & (cg < 35) & (cb < 35) & (mat == geo.DIFF)
        lit[head] = 230
        lit[tail] = 150
    else:
        is_glass = mat == geo.GLASS
        if is_glass.any():
            tid = np.arange(NT, dtype=np.uint32) >> 1
            sd_i = (S * 65535.0).astype(np.uint32)
            h = (sd_i * 2654435761 ^ (tid * 2246822519)) & 0xFFFFFFFF
            h = ((h ^ (h >> 16)) * 0x45d9f3b) & 0xFFFFFFFF
            p_lit = (h & 0xFF) < 98
            bright = (180 + ((h >> 8) & 0x40)).astype(np.uint8)
            lit = np.where(is_glass & p_lit, bright, lit)
        if is_lamp:
            cr, cg, cb = C[:, 0].astype(np.int32), C[:, 1].astype(np.int32), C[:, 2].astype(np.int32)
            bulb = (cr > 225) & (cg > 215) & (cb > 175) & (P[:, :, 2].mean(axis=1) > 2.2)
            lit[bulb] = 255

    if not is_vehicle and not is_lamp:
        cr, cg, cb = C[:, 0].astype(np.int32), C[:, 1].astype(np.int32), C[:, 2].astype(np.int32)
        flood = (cr > 230) & (cg > 232) & (cb > 232) & (P[:, :, 2].mean(axis=1) > 7.8) & (mat == geo.DIFF)
        lit[flood] = 255

    # Assemble flat (NT*3, 32) vertex array
    nv = NT * 3
    vt = np.zeros((nv, 32), np.uint8)
    p_flat = P.reshape(nv, 3)
    n_flat = N.reshape(nv, 3)
    uv_flat = UV.reshape(nv, 2)

    vt[:, 0:12] = p_flat.astype('<f4').view(np.uint8).reshape(nv, 12)
    vt[:, 12:15] = np.clip(np.round(n_flat * 127.0), -127, 127).astype(np.int8).view(np.uint8)
    vt[:, 15] = sway.reshape(nv).view(np.uint8)
    vt[:, 16:24] = uv_flat.astype('<f4').view(np.uint8).reshape(nv, 8)
    vt[:, 24:27] = np.repeat(C[:, :3], 3, axis=0)
    vt[:, 27] = np.repeat(np.clip(np.round(R * 255.0), 0, 255).astype(np.uint8), 3)
    vt[:, 28] = np.repeat(mat, 3)
    vt[:, 29] = np.repeat(np.clip(np.round((S % 1.0) * 16.0) * 16, 0, 255).astype(np.uint8), 3)
    vt[:, 30] = ao_u8.reshape(nv)
    vt[:, 31] = np.repeat(lit, 3)

    # Deduplicate vertices within this mesh
    uniq, inv = np.unique(vt.view(np.dtype((np.void, 32))).ravel(), return_inverse=True)
    u_verts = uniq.view(np.uint8).reshape(-1, 32)
    indices = inv.ravel().astype(np.uint32)

    bmin = [round(float(v), 3) for v in p_flat.min(axis=0)]
    bmax = [round(float(v), 3) for v in p_flat.max(axis=0)]
    return u_verts, indices, bmin, bmax


# Accumulators for the single combined vertex & index buffer
ALL_V = []
ALL_I = []
v_cursor = 0
i_cursor = 0


def append_mesh(u_verts, indices):
    global v_cursor, i_cursor
    if len(u_verts) == 0 or len(indices) == 0:
        return 0, 0
    first = i_cursor
    count = int(len(indices))
    ALL_V.append(u_verts)
    ALL_I.append(indices + np.uint32(v_cursor))
    v_cursor += int(len(u_verts))
    i_cursor += count
    return first, count


# 7. Export named buildings (anchor-local coordinates matching PLAN_BUILDINGS & TownArt 1:1)
buildings_meta = {}
for o in town.OBJ:
    if o.kind != 'building':
        continue
    x0, y0, x1, y1 = o.rect
    ax, ay = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    entry = {}
    if o.mesh and o.mesh.P:
        uv, idx, bmin, bmax = pack_mesh(o.mesh, origin=(ax, ay, 0.0))
        first, count = append_mesh(uv, idx)
        entry.update(first=first, count=count, min=bmin, max=bmax)
    else:
        entry.update(first=0, count=0, min=[round(x0 - ax, 2), round(y0 - ay, 2), 0.0], max=[round(x1 - ax, 2), round(y1 - ay, 2), 3.0])
    # Composite player-built open buildings (kucukpazar, caybahcesi) carry parts list
    if hasattr(o, 'parts') and o.parts:
        plist = []
        for p in o.parts:
            bkey, yaw, _ = canonical_lib(p.key)
            plist.append([bkey, round(p.x - ax, 3), round(p.y - ay, 3), round(yaw, 4), round(float(p.s), 3)])
        entry['parts'] = plist
    buildings_meta[o.name] = entry

# 8. Export static non-building objects grouped into 6x6 spatial chunks (50m x 50m)
CHUNK_N = 6
CHUNK_SZ = 300.0 / CHUNK_N
chunk_meshes = defaultdict(list)

for o in town.OBJ:
    if o.kind == 'building' or not o.mesh or not o.mesh.P:
        continue
    cx = (o.rect[0] + o.rect[2]) * 0.5
    cy = (o.rect[1] + o.rect[3]) * 0.5
    ix = max(0, min(CHUNK_N - 1, int((cx + 150.0) / CHUNK_SZ)))
    iy = max(0, min(CHUNK_N - 1, int((cy + 150.0) / CHUNK_SZ)))
    chunk_meshes[(ix, iy)].append(o.mesh)


def merge_meshes(mlist):
    out = geo.Mesh(1)
    for q in mlist:
        for k in ('P', 'UV', 'C', 'S', 'R'):
            getattr(out, k).extend(getattr(q, k))
        off = out.nn
        for ni in q.NI:
            out.NI.append(np.where(ni >= 0, ni + off, -1).astype(np.int32))
        out.N.extend(q.N)
        out.nn += q.nn
    return out


chunks_meta = []
for (ix, iy), mlist in sorted(chunk_meshes.items()):
    merged = merge_meshes(mlist)
    uv, idx, bmin, bmax = pack_mesh(merged, origin=(0.0, 0.0, 0.0))
    first, count = append_mesh(uv, idx)
    if count > 0:
        chunks_meta.append(dict(id=f'c_{ix}_{iy}', first=first, count=count, min=bmin, max=bmax))

# Also add bridge deck slab (which scene.py puts in terrain, not OBJ) into the chunk containing x=103, y=22
bridge_m = geo.Mesh(1)
bridge_m.box(95.5, 15.2, -0.8, 110.5, 28.8, 0.02, (176, 170, 160), geo.CONC, 0.2, 0.5, f='XxYy')
uv, idx, bmin, bmax = pack_mesh(bridge_m)
first, count = append_mesh(uv, idx)
if count > 0:
    chunks_meta.append(dict(id='bridge_sides', first=first, count=count, min=bmin, max=bmax))

# 9. Export deduplicated shared library models (LIBS)
libs_meta = {}
built_bases = {}
# Ensure every canonical key referenced by INST, buildings_meta parts, traffic, train, walls/gates is built
needed_bases = {}
for inst in town.INST:
    base, yaw, bkey = canonical_lib(inst.key)
    needed_bases.setdefault(base, bkey)
for entry in buildings_meta.values():
    for p in entry.get('parts', []):
        base, _, bkey = canonical_lib(p[0])
        needed_bases.setdefault(base, bkey)
# Dynamic runtime traffic, train, walls, gates
for dyn in (
    [f'car{i}_0' for i in range(len(town.CARK))]
    + ['bus_0', 'tractor_0', 'loco', 'vagon_0', 'vagon_1', 'vagon_2', 'vagon_3',
       'dvr_px', 'dvr_nx', 'dvr_py', 'dvr_ny', 'dvr_post',
       'kapi_x0', 'kapi_x1', 'kapi_y0', 'kapi_y1', 'kiosk',
       'tree_2', 'tree_3', 'tree_4', 'tree_5', 'tree_6', 'pine_1', 'pine_2', 'pine_3']
):
    if dyn in town.LIBS:
        base, _, bkey = canonical_lib(dyn)
        needed_bases.setdefault(base, bkey)

# Keep seats and vendors attached to their prop, including player-built markets.
# The renderer animates them independently of the player and simulation NPCs.
guests = defaultdict(list)


def record_guest(key, mesh, x, y, rot, rng, kind, sit=False):
    guests[key].append([round(float(x), 3), round(float(y), 3),
                        round(float(np.radians(rot)), 4), str(kind), sit])


for base, bkey in sorted(needed_bases.items()):
    qm = geo.Mesh(1)
    if bkey.startswith('__rot0__'):
        ROT0_BUILDERS[bkey[8:]](qm)
    elif bkey in town.LIBS and town.LIBS[bkey].fn is not None:
        with ExitStack() as stack:
            if base.startswith(('tea_', 'stall_')):
                stack.enter_context(patch.object(town.life, 'person', partial(record_guest, base)))
            if base.startswith('tea_'):
                stack.enter_context(tea_service(qm))
            town.LIBS[bkey].fn(qm)
    else:
        continue
    is_veh = base.startswith('car') or base in ('bus', 'tractor', 'loco') or base.startswith('vagon_')
    is_lmp = base.startswith('lamp') or base.startswith('globelamp')
    uv, idx, bmin, bmax = pack_mesh(qm, origin=(0.0, 0.0, 0.0), is_vehicle=is_veh, is_lamp=is_lmp)
    first, count = append_mesh(uv, idx)
    if count > 0:
        libs_meta[base] = dict(first=first, count=count, min=bmin, max=bmax)

# 10. Collect all static instances with canonical base key + exact yaw
insts_meta = []
lamps_meta = []

for inst in town.INST:
    base, yaw, _ = canonical_lib(inst.key)
    if base not in libs_meta:
        continue
    tag = getattr(inst, 'of', '') or ''
    rec = [base, round(float(inst.x), 3), round(float(inst.y), 3), 0.0, round(yaw, 4), round(float(inst.s), 3)]
    if tag:
        rec.append(tag)
    insts_meta.append(rec)
    # Collect streetlamp / globe lamp positions for dynamic night lighting
    if base == 'lamp':
        # Lamp fixture is at end of arm (1.3m along local +x, z=6.0m)
        lx = inst.x + math.cos(yaw) * 1.25
        ly = inst.y + math.sin(yaw) * 1.25
        lamps_meta.append([round(lx, 2), round(ly, 2), 5.8, 16.0, 1.0, 0.78, 0.45])
    elif base == 'globelamp':
        lamps_meta.append([round(float(inst.x), 2), round(float(inst.y), 2), 3.6, 13.0, 1.0, 0.84, 0.56])

# Add halı saha floodlights (4 poles at corners of cage (-38.4,-75.4,-25.1,-46.6))
for fx, fy in ((-38.8, -75.4), (-24.7, -75.4), (-24.7, -46.6), (-38.8, -46.6)):
    lamps_meta.append([fx, fy, 8.3, 24.0, 0.95, 0.97, 1.0])

# 11. Build static non-building 2D collision bitmap (0.5m resolution over [-150, +150]^2 -> 600x600)
#     Buildings themselves are checked dynamically against engine.buildings at runtime!
NAV_X0, NAV_Y0, NAV_S, NAV_W, NAV_H = -150.0, -150.0, 0.5, 600, 600
nav_img = np.zeros((NAV_H, NAV_W), np.uint8)


def nav_pt(x, y):
    return int(round((x - NAV_X0) / NAV_S)), int(round((y - NAV_Y0) / NAV_S))


def block_rect(x0, y0, x1, y1, pad=0.25):
    ax, ay = nav_pt(x0 - pad, y0 - pad)
    bx, by = nav_pt(x1 + pad, y1 + pad)
    ax, bx = max(0, min(NAV_W - 1, ax)), max(0, min(NAV_W - 1, bx))
    ay, by = max(0, min(NAV_H - 1, ay)), max(0, min(NAV_H - 1, by))
    if bx >= ax and by >= ay:
        nav_img[ay:by + 1, ax:bx + 1] = 1


def block_circle(cx, cy, r):
    px, py = nav_pt(cx, cy)
    cv2.circle(nav_img, (px, py), max(1, int(round(r / NAV_S))), 1, -1)


def block_seg(p, q, half_w=0.35):
    p0, p1 = nav_pt(*p), nav_pt(*q)
    cv2.line(nav_img, p0, p1, 1, max(1, int(round(half_w * 2 / NAV_S))))


def clear_circle(cx, cy, r):
    px, py = nav_pt(cx, cy)
    cv2.circle(nav_img, (px, py), max(1, int(round(r / NAV_S))), 0, -1)


# Static non-building OBJ obstacles
SKIP_NAV_PREFIX = ('hat_', 'asma', 'camasir_', 'pazartabela', 'camikapi', 'kale')
for o in town.OBJ:
    if o.kind == 'building' or o.kind == 'wire':
        continue
    if o.name.startswith(SKIP_NAV_PREFIX):
        continue
    if o.kind == 'wall' and hasattr(o, 'seg'):
        # Leave gate openings clear!
        if getattr(o, 'gate', False) and getattr(o, 'gp', None):
            p, q = np.array(o.seg[0], float), np.array(o.seg[1], float)
            gp = np.array(o.gp, float)
            d = q - p
            L = np.linalg.norm(d)
            if L > 0.1:
                u = d / L
                t_gp = float(np.dot(gp - p, u))
                if t_gp - 1.5 > 0.2:
                    block_seg(p, p + u * (t_gp - 1.5), 0.35)
                if L - (t_gp + 1.5) > 0.2:
                    block_seg(p + u * (t_gp + 1.5), q, 0.35)
        else:
            block_seg(o.seg[0], o.seg[1], 0.35)
    elif o.name in ('kopru_a', 'kopru_b'):
        block_rect(*o.rect, pad=0.15)
    elif o.name.startswith(('anit', 'sadirvan', 'cayocagi', 'cesme', 'trafo', 'odun_', 'kumes_', 'kum', 'cakil', 'betoniyer', 'bicerdover', 'pulluk', 'oyunparki', 'cit')):
        block_rect(*o.rect, pad=0.2)

# Carve clean entrance openings into the halı saha pitch cage on its east side (facing schoolyard)
# and schoolyard/mosque gates so the player can walk right into every yard and pitch!
clear_circle(-25.1, -49.5, 2.2)  # Halı saha east gate near street/schoolyard
clear_circle(-3.5, -43.8, 2.6)   # Schoolyard front gate
# Mosque front gate (local (0, 17.5)) & east gate (local (20, 1))
mcx, mcy = town.MC
ma = town.MA
for lx, ly in ((0.0, 17.5), (20.0, 1.0)):
    wx = mcx + lx * math.cos(ma) - ly * math.sin(ma)
    wy = mcy + lx * math.sin(ma) + ly * math.cos(ma)
    clear_circle(wx, wy, 2.2)

# Static instance obstacles (tree trunks, parked cars, dumpsters, bus stops, simitçi carts, poles)
# Note: market stalls ('pazar') & tea tables are kept compact so aisles stay smoothly walkable!
for rec in insts_meta:
    base, x, y, _, yaw, sc = rec[:6]
    if base.startswith(('tree_', 'poplar_', 'pine_')):
        block_circle(x, y, 0.45)
    elif base.startswith('car'):
        # Oriented bounding box of parked car
        c, s = math.cos(yaw), math.sin(yaw)
        pts = [nav_pt(x + dx * c - dy * s, y + dx * s + dy * c) for dx, dy in ((-2.2, -0.95), (2.2, -0.95), (2.2, 0.95), (-2.2, 0.95))]
        cv2.fillPoly(nav_img, [np.array(pts, np.int32)], 1)
    elif base in ('tractor', 'bus'):
        block_circle(x, y, 1.8)
    elif base == 'dumpster':
        block_circle(x, y, 0.95)
    elif base == 'busstop':
        block_circle(x, y, 0.8)
    elif base == 'simitci':
        block_circle(x, y, 0.7)
    elif base == 'tugla':
        block_rect(x, y, x + 1.1, y + 1.1, pad=0.15)
    elif base.startswith('stall_'):
        # Compact center block of stall table (w=3.5, d=2.7 -> keep 2.6x1.3 center so 2.5m aisles are super smooth)
        block_rect(x - 1.35, y - 0.65, x + 1.35, y + 0.65, pad=0.1)
    elif base.startswith('tea_'):
        block_circle(x, y, 0.55)
    elif base.startswith('bench'):
        c, s = math.cos(yaw), math.sin(yaw)
        pts = [nav_pt(x + dx * c - dy * s, y + dx * s + dy * c) for dx, dy in ((-0.85, -0.35), (0.85, -0.35), (0.85, 0.35), (-0.85, 0.35))]
        cv2.fillPoly(nav_img, [np.array(pts, np.int32)], 1)
    elif base.startswith('vagon_'):
        block_rect(x - 5.5, y - 1.5, x + 5.5, y + 1.5, pad=0.2)

# Stream water collision (block deep stream channel except the bridge at x in [95.5, 110.5], y in [16.0, 28.0])
gx = NAV_X0 + (np.arange(NAV_W) + 0.5) * NAV_S
gy = NAV_Y0 + (np.arange(NAV_H) + 0.5) * NAV_S
GX, GY = np.meshgrid(gx, gy)
sd_grid = town.sdist(GX, GY)
on_bridge = (GX >= 95.2) & (GX <= 110.8) & (GY >= 16.0) & (GY <= 28.0)
nav_img[(sd_grid < 2.95) & (~on_bridge)] = 1

# Stream polyline subsampled (~75 points) for runtime groundZ & water mesh
stream_pts = [[round(float(p[0]), 2), round(float(p[1]), 2)] for p in town.STREAM[::2]]
if stream_pts[-1] != [round(float(town.STREAM[-1][0]), 2), round(float(town.STREAM[-1][1]), 2)]:
    stream_pts.append([round(float(town.STREAM[-1][0]), 2), round(float(town.STREAM[-1][1]), 2)])

# Verify reachability via BFS from Cumhuriyet Meydanı (0, 2) to key landmarks across the city!
walk_check = nav_img.copy()
for o in town.OBJ:
    if o.kind == 'building' and o.typ not in ('pazar_yeri', 'cay_bahcesi') and not getattr(o, 'cat', 0):
        x0, y0, x1, y1 = o.rect
        ax, ay = nav_pt(x0, y0)
        bx, by = nav_pt(x1, y1)
        ax, bx = max(0, min(NAV_W - 1, ax)), max(0, min(NAV_W - 1, bx))
        ay, by = max(0, min(NAV_H - 1, ay)), max(0, min(NAV_H - 1, by))
        walk_check[ay:by + 1, ax:bx + 1] = 1
_, labels = cv2.connectedComponents(1 - walk_check, connectivity=4)
sq_x, sq_y = nav_pt(0.0, 8.0)
main_lab = labels[sq_y, sq_x]
landmarks = {
    'Cumhuriyet Meydanı': (0.0, 8.0),
    'Atatürk Caddesi East': (60.0, 16.5),
    'Atatürk Caddesi West': (-60.0, 16.5),
    'Bridge Deck': (103.0, 22.0),
    'East of Stream': (116.0, 22.0),
    'Mosque Courtyard': (-3.0, 53.0),
    'Pazar Yeri Aisle': (58.0, 40.5),
    'Çay Bahçesi': (14.0, 48.0),
    'School Basketball Court': (-8.0, -54.0),
    'Halı Saha Pitch': (-31.5, -58.0),
    'Old Quarter': (-62.0, 42.0),
    'Train Station': (-20.0, -96.0),
    'South Homestead Road': (0.0, 72.0),
}
for lname, (lx, ly) in landmarks.items():
    px, py = nav_pt(lx, ly)
    ok_l = labels[py, px] == main_lab and main_lab > 0
    print(f'  Reachability [{lname:24s}] at ({lx:6.1f}, {ly:6.1f}): {"OK" if ok_l else "BLOCKED!"}')

# 12. Serialize binary file public/assets/inside/town3d.bin.gz
V_buf = np.concatenate(ALL_V, axis=0) if ALL_V else np.zeros((0, 32), np.uint8)
I_buf = np.concatenate(ALL_I, axis=0).astype('<u4') if ALL_I else np.zeros((0,), np.uint32)

header = dict(
    v=int(len(V_buf)),
    i=int(len(I_buf)),
    buildings=buildings_meta,
    chunks=chunks_meta,
    libs=libs_meta,
    guests=guests,
    insts=insts_meta,
    lamps=lamps_meta,
    stream=stream_pts,
    nav=dict(
        x0=NAV_X0,
        y0=NAV_Y0,
        s=NAV_S,
        w=NAV_W,
        h=NAV_H,
        b=base64.b64encode(np.packbits(nav_img.ravel())).decode('ascii'),
    ),
)

js = json.dumps(header, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
js += b' ' * (-len(js) % 4)
raw = struct.pack('<I', len(js)) + js + V_buf.tobytes() + I_buf.tobytes()
gz = gzip.compress(raw, compresslevel=9, mtime=0)
out_path = os.path.join(OUT_DIR, 'town3d.bin.gz')
with open(out_path, 'wb') as f:
    f.write(gz)

print(
    f'Exported {out_path}:\n'
    f'  buildings: {len(buildings_meta)}, chunks: {len(chunks_meta)}, libs: {len(libs_meta)}, '
    f'insts: {len(insts_meta)}, lamps: {len(lamps_meta)}\n'
    f'  verts: {len(V_buf):,}, tris: {len(I_buf)//3:,}\n'
    f'  raw: {len(raw)/1e6:.2f} MB, gzip: {len(gz)/1e6:.2f} MB, total {time.time() - t0:.1f}s'
)
