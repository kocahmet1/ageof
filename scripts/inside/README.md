# The places one can go into

These tools build the people and places in `public/assets/inside`. The street is exported separately
by [the town scripts](../town/README.md). Units are metres with x forward, y left and z up.

* `people/`  – C++ generator of the townspeople seen from close by: bodies, heads, hair, clothes, two levels of detail each.
  Run `bash scripts/inside/people/build.sh` from the repository root to rebuild `public/assets/inside/people.bin.gz`.
* `rooms/`   – the rooms and yards, modelled in Python (`room.py` and `props.py` hold the building blocks, one file per place:
  `kahve.py`, `kafe.py`, `dukkan.py`, `ev.py`, `disari.py`), textures (`tex.py`, `atlas2.py`) and `bake.cpp`, which works out
  the daylight and the lamplight of every place beforehand. `bash all.sh` makes them all.
* `pano/`    – what is seen through the windows and round the yards, rendered from the town model in `scripts/town`.
* `sync.sh`  – copies the results into `public/assets/inside`.

They need Linux, Python 3 with numpy, OpenCV and Pillow, Node with esbuild, and g++ (AVX2). The folders in the older room and panorama scripts
(`/home/claude/...`) are those of the machine they were made on.

The game side is in `src/inside` (loaded only when somebody goes in), `src/town/Places.ts` (which building holds which place)
and `src/ui/VisitUI.ts` (the cards on the map). Who is where at any hour is decided in `src/inside/Scenes.ts` from the clock
alone, so nothing has to run while nobody looks.
