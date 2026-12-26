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
