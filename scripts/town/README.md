# The town's pictures

Everything in `public/assets/town` and `src/town/plan.ts` is made by these scripts: the town is modelled in
Python (`scene.py`, `buildings.py`, `parts.py`, `life.py`, `extra.py`, laid out in `town.py`) and rendered with
two small path tracers. Units are metres; one game tile is 2.2 m, so people keep their size and houses get theirs.

Needs Linux, Python 3 with numpy, OpenCV and Pillow, and g++ (AVX2). Run from this folder:

    g++ -O3 -march=native -ffast-math -shared -fPIC -o libground.so ground.cpp -lpthread
    g++ -O3 -march=native -ffast-math -o render render.cpp -lpthread
    g++ -O3 -march=native -ffast-math -o sprite sprite.cpp -lpthread
    python3 bake_all.py        # one picture per building, car, tree ... (skips what exists)
    python3 bake_ground.py     # streets, square, fields
    python3 bake_fields.py     # repeating crops for the country around the town
    python3 town_ts.py         # writes src/town/plan.ts
    python3 pack.py            # texture sheets, public/assets/town
    python3 pack_ground.py
    python3 icons.py ../../public/assets/architecture

Another civilization's town is another `town.py` with its own models.

## First-person street assets

Run `python3 scripts/town/street.py` from the repository root on Linux with g++, NumPy, OpenCV, Pillow
and the DejaVu fonts installed. The exporter builds the ground painter in a temporary directory. It writes
the road and sign textures and a compressed file under `public/assets/inside/street`.

After decompression, the file contains a little-endian 32-bit JSON length, the JSON metadata, a packed
3000 × 3000 obstacle grid (10 cm cells, most significant bit first), then 20-byte vertices. Models are local
to their anchors. The renderer places buildings, their parts and people at runtime. Run
`npm test -- tests/street.test.ts` to check the export and controls.

## Live city assets

Run the following commands in a copy of the project on Linux with g++, NumPy, OpenCV, Pillow and
DejaVu fonts. The generator writes temporary ground and atlas files in its working directory.

```sh
cd scripts/town
g++ -O3 -shared -fPIC -o libground.so ground.cpp -lpthread
python3 export_city3d.py
```

The files `town3d.bin.gz` and `town_atlas.webp` go in `public/assets/inside`. The live city uses
positive Y towards the south. The F2 street uses positive Y towards the north. Both exports record
guest positions relative to the corresponding chairs and stalls. The renderer animates guests
independently from the simulation units that accept orders.
