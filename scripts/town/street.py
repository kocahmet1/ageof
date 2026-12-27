"""Export the town model for street-level WebGL. Run with python3 scripts/town/street.py."""
from functools import partial
import gzip
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
from unittest.mock import patch

import cv2
import numpy as np
from PIL import Image, ImageFont
import atlas

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / 'public/assets/inside/street'
OUT.mkdir(exist_ok=True)

# town.py creates an atlas and loads the ground painter in the current directory.
# Isolate those intermediates and use fonts available on stock Linux.
def font(size, style=0):
    family = ['Sans', 'SansCondensed', 'SansCondensed', 'Sans', 'Serif'][style]
    return ImageFont.truetype('DejaVu' + family + '-Bold.ttf', size)

with tempfile.TemporaryDirectory() as tmp:
    cwd = os.getcwd()
    os.chdir(tmp)
    atlas.font = font
    shutil.copy(HERE / 'scene.py', 'scene.py')
    subprocess.run(['g++', '-O3', '-shared', '-fPIC', '-o', 'libground.so',
                    str(HERE / 'ground.cpp'), '-lpthread'], check=True)
    import town as city
    Image.open('atlas.png').save(OUT / 'signs.webp', quality=95)
    os.chdir(cwd)

# Geometry is local to each model. XYZ in 2 mm units, UV, tint/material,
# window drape/seed and optional smooth normals. Repeated meshes share data.
chunks = []
models = {}
instances = []
first = 0
def model(key, mesh, x=0., y=0.):
    global first
    P = np.concatenate(mesh.P)
    uv = np.concatenate(mesh.UV)
    color = np.concatenate(mesh.C)
    mat = color[:, 3]
    normal = np.zeros_like(P)
    ni = np.concatenate(mesh.NI)
    smooth = ni >= 0
    if smooth.any():
        normal[smooth] = np.concatenate(mesh.N)[ni[smooth]]
    leaf = mat == city.LEAF
    normal[leaf] = uv[leaf].reshape(-1, 6)[:, None, :3]
    uv[leaf] = [[0, 0], [1, 0], [.5, 1]]
    local = P - [x, y, 0]
    assert np.max(np.abs(local)) < 65, key
    data = np.empty((len(P), 3), dtype=[
        ('p','<i2',3), ('uv','<i2',2), ('color','u1',4),
        ('curtain','u1'), ('seed','u1'), ('normal','i1',3), ('pad','u1')])
    data['p'] = np.rint(local * [500, -500, 500])
    scale = np.where(np.isin(mat, [city.TEX, city.FLAGM]), 32000, 256)
    data['uv'] = np.rint(uv * scale[:, None, None])
    data['color'] = color[:, None, :]
    data['curtain'] = np.clip(np.concatenate(mesh.R) * 255, 0, 255)[:, None]
    data['seed'] = np.concatenate(mesh.S)[:, None] * 255
    data['normal'] = np.rint(normal * [127, -127, 127]).clip(-127, 127)
    data['pad'] = 0
    radius = np.linalg.norm(local[:, :, :2], axis=2).max()
    models[key] = [first, data.size, round(float(radius), 2), round(float(P[:,:,2].max()), 2)]
    chunks.append(data.tobytes())
    first += data.size
    return P

# 10 cm grid of obstacles at walking height, excluding live buildings.
mask = np.zeros((3000, 3000), np.uint8)
def obstacle(p, x=0., y=0., scale=1.):
    z = p[:,:,2] * scale
    low = p[(z.min(1) < 1.85) & (z.max(1) > .24)]
    for tri in np.rint((low[:,:,:2] * scale + [x+150, y+150]) * 10).astype(np.int32):
        cv2.fillConvexPoly(mask, tri, 255)

def instance(key, x, y, s=1.):
    return [key, round(float(x), 3), round(float(-y), 3), round(float(s), 3)]

# The map generator bakes guests into the props. Keep their poses instead,
# so the same chairs and stalls can be populated with animated characters.
guests = {}
def record_guest(key, mesh, x, y, rot, rng, kind, sit=False):
    guests.setdefault(key, []).append([round(float(x),3), round(float(-y),3),
                                      round(float(-np.radians(rot)),4), str(kind), sit])

# Subdivide the five primary forks of each shade tree. These small branches
# make the canopy read as a volume from underneath at eye level.
def twigs(mesh):
    rng = np.random.default_rng(703)
    forks = []
    for p, colour in zip(mesh.P, mesh.C):
        if len(p) == 50 and colour[0, 3] == city.BARK:
            forks = p.reshape(5, 10, 3, 3)
            break
    start, end, widths = [], [], []
    for fork in forks:
        a = fork[::2, 0].mean(axis=0)
        b = fork[::2, 2].mean(axis=0)
        for j in range(5):
            t = .31 + .16*j
            origin = a + (b-a)*t
            mid = origin + .21*(b-a) + rng.uniform([-.37, -.37, .05], [.37, .37, .3])
            start.append(origin)
            end.append(mid)
            widths.append(.026)
            for _ in range(3):
                start.append(mid)
                end.append(mid + (mid-origin)*.57 + rng.uniform(-.25, .25, 3))
                widths.append(.012)
    if widths:
        mesh.beams(start, end, widths, (112, 91, 67), city.BARK, 4, r1=np.array(widths)*.28)

def car_trim(mesh, key):
    number, angle = map(int, key[3:].split('_'))
    kind = city.CARK[number][0]
    if kind not in ('sedan', 'hatch', 'wagon'):
        return
    rear = -1.82 if kind == 'hatch' else -2.1
    charcoal, chrome = (24, 25, 27), (162, 168, 170)
    with mesh.at(rot=angle*45, sc=1.06):
        mesh.box(2.08,-.46,.578,2.103,.46,.793,charcoal)
        for z in np.linspace(.584,.78,6):
            mesh.box(2.103,-.456,z,2.109,.456,z+.009,chrome,city.METAL)
        mesh.box(2.108,-.071,.646,2.119,.071,.731,(72,81,100),city.METAL)
        mesh.box(2.15,-.69,.349,2.154,.69,.369,charcoal)
        for x, facing in ((2.158,1), (rear-.069,-1)):
            # The plate material uses local coordinates and the car's position.
            mesh.quad((x,-.24*facing,.38),(x,.24*facing,.38),(x,.24*facing,.49),(x,-.24*facing,.49),
                      (244,244,244),26,uv=[(1,0),(0,0),(0,1),(1,1)])
        for side in (-1,1):
            low, high = sorted([side*.789,side*.832])
            for x in (-.8,.085):
                mesh.box(x,low,.815,x+.17,high,.85,charcoal)
                mesh.box(x+.015,low-.002,.84,x+.155,high+.002,.854,chrome,city.METAL)
            for x in (-.902,-.005,.854):
                mesh.beam((x,side*.794,.415),(x,side*.772,.90),.006,charcoal)
            mesh.cbox(2.097,side*.73,.60,.01,.082,.155,(245,146,42),city.METAL)
            mesh.cbox(rear-.015,side*.60,.657,.008,.31,.045,(243,135,29),city.METAL)
            mesh.cbox(2.153,side*.60,.40,.009,.14,.064,(162,165,159),city.METAL)
            mesh.beam((.96,side*.62,.978),(.89,-side*.05,1.03),.012,charcoal,6)
            for x in (1.30, -1.22 if kind == 'sedan' else -1.12):
                ring = np.linspace(0,2*np.pi,25)
                q = np.stack([x+.30*np.cos(ring),np.full_like(ring,side*.816),.30+.30*np.sin(ring)],1)
                mesh.add(np.stack([np.broadcast_to([x,side*.816,.30],q[:-1].shape),q[1:],q[:-1]],1),
                         np.stack([np.zeros_like(q[1:,:2]),(q[1:,::2]-[x,.30])/.30,(q[:-1,::2]-[x,.30])/.30],1),
                         charcoal,27)

# At eye height the hexagonal cups of the map become small tea glasses.
# Keep the random draws of teatable unchanged so each guest keeps their seat.
def tea_service(mesh):
    cylinder = mesh.cyl
    def turn(p0, p1, radius, *args, **kwargs):
        x, y, z = p0
        if z == .735 and radius == .03:
            # Narrow waist, flared rim, dark surface and a spoon.
            mesh.lathe([(.022,0),(.029,.015),(.023,.043),(.024,.057),(.031,.085),(.028,.085),(.027,.079),(0,.079)],
                       x, y, .744, 18, (140,48,12), city.PAINT)
            mesh.lathe([(.030,.081),(.032,.089),(.030,.090),(.028,.081)],
                       x, y, .744, 18, (186,172,154), city.METAL)
            cylinder((x-.01,y,.82),(x+.031,y-.004,.872),.0026,(192,184,177),city.METAL,6)
        elif z == .732 and radius == .06:
            mesh.lathe([(.026,0),(.058,.012),(.057,.016),(.035,.010),(0,.01)],
                       x, y, .733, 18, (235,228,217), city.PAINT)
            mesh.lathe([(.046,.0135),(.050,.015)],x, y, .733, 18, (163,37,25), city.PAINT)
        else:
            cylinder(p0, p1, radius, *args, **kwargs)
    return patch.object(mesh, 'cyl', turn)

shared = {}
def prop(key):
    if key not in shared:
        mesh = city.Mesh(1)
        if key.startswith('tea_'):
            with patch.object(city.life, 'person', partial(record_guest, key)), tea_service(mesh):
                city.LIBS[key].fn(mesh)
        elif key.startswith('stall_'):
            with patch.object(city.life, 'person', partial(record_guest, key)):
                city.LIBS[key].fn(mesh)
        else:
            city.LIBS[key].fn(mesh)
        if key.startswith('tree_'):
            twigs(mesh)
        if key.startswith('car'):
            car_trim(mesh, key)
        shared[key] = model(key, mesh)
    return shared[key]

# Open buildings consist of props. Keep their positions relative to the plot
# so that demolition, reconstruction and multiple new plots all work.
parts = {}
footprints = {}
for obj in city.OBJ:
    if obj.kind != 'building':
        continue
    a, b, c, d = obj.rect
    footprints[obj.name] = [round(float(c-a)*.5,3), round(float(d-b)*.5,3)]
    items = getattr(obj, 'parts', [])
    if obj.name == 'kahve':
        items = [q for q in city.INST if q.key.startswith('tea_') and a < q.x < c and b < q.y < d]
    if obj.name == 'pazar':
        items = [q for q in city.INST if getattr(q, 'of', '') == 'pazar']
    if items:
        parts[obj.name] = []
        for q in items:
            prop(q.key)
            q.attached = True
            parts[obj.name].append(instance(q.key, q.x-(a+c)*.5, q.y-(b+d)*.5, q.s))

for key in city.LIBS:
    if key.startswith(('dvr_', 'kapi_')):
        prop(key)

for obj in city.INST:
    if getattr(obj, 'attached', False):
        continue
    instances.append(instance(obj.key, obj.x, obj.y, obj.s))
    obstacle(prop(obj.key), obj.x, obj.y, obj.s)

for idx, obj in enumerate(city.OBJ):
    if not obj.mesh:
        continue
    a,b,c,d = obj.rect
    x, y = (a+c)*.5, (b+d)*.5
    building = obj.kind == 'building'
    key = obj.name if building else '@'+str(idx)
    p = model(key, obj.mesh, x, y)
    if not building:
        instances.append(instance(key, x, y))
        obstacle(p, x, y)

# Keep contact shading for small objects below the shadow map resolution.
ground = cv2.resize(city.G, (4096,4096), interpolation=cv2.INTER_AREA)
shade = cv2.GaussianBlur(mask, (0,0), 3.0) * (.42/255) + cv2.GaussianBlur(mask, (0,0), 11.0) * (.25/255)
ground = (ground * (1 - cv2.resize(shade, (4096,4096)))[:,:,None]).astype('uint8')
Image.fromarray(ground).save(OUT / 'ground.webp', quality=88)
mask = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(7,7)))
header = json.dumps(dict(models=models, instances=instances, guests=guests, footprints=footprints, parts=parts), separators=(',',':')).encode()
with open(OUT / 'town.bin.gz','wb') as file, gzip.GzipFile(filename='', fileobj=file, mode='wb', mtime=0) as f:
    f.write(struct.pack('<I', len(header)))
    f.write(header)
    f.write(np.packbits(mask).tobytes())
    f.writelines(chunks)
print(len(models), 'models,', first // 3, 'triangles')
