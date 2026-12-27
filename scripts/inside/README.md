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

## Rebuilding the surface maps

The [source credits and licences](../../public/assets/inside/materials/CREDITS.md) list the original maps.
The game ships with the packed WebP files. To rebuild them, put the source files in one directory.

* Each Poly Haven surface needs its 1K JPEG maps named `<asset>_diff_1k.jpg`,
  `<asset>_nor_gl_1k.jpg` and `<asset>_arm_1k.jpg`. Fine Grained Wood uses `col` in place of `diff`.
* The two skies use the Radiance files `<asset>_2k.hdr`.
* The head scan uses `Map-COL.jpg`, `Map-SPEC.jpg` and `Infinite-Level_02_Disp_NoSmoothUV-4096.jpg`.

Install the optional packing tool with `npm install --no-save --package-lock=false sharp`, then run
`node scripts/inside/materials.cjs /path/to/source/maps`. The layer order in the script matches the
material indices in both exterior shaders. Each 768-pixel square gets its own mipmaps in WebGL.
