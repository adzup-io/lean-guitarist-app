# Chord hand 3D: notes for every change

A realistic 3D fretting hand that changes chords in time with music. Made 26 Dec 2026 in a Claude chat as a
working test. It is the source for the hand in play-along. Nothing here is loaded by the app.
**The job and its rules: `docs/005-hand3d-in-playalong.md` in the repo root.**

## What is here

| Folder | What it is |
|---|---|
| `web/` | The working page. No build step. `index.html` holds all the code; the other files are its data |
| `web/hand.json` | The hand: mesh, 25 bones, weights, UVs (base64 inside JSON) |
| `web/moves.json` | Hand positions for all 10 chord pairs, 9 frames each, and fingertip spots |
| `web/guitar.json` | Neck, frets, headstock (a GLB in base64). Strings are drawn by the page |
| `web/hand_<chord>.jpg`, `body_<chord>.jpg` | Light and shadow baked in Blender, one pair per chord |
| `blender/` | Python scripts that make all of the above. Blender runs as a Python package, no app needed |
| `blender/poses/` | The approved hand poses. **Do not overwrite these by accident** |

## Run it

    cd web && python3 -m http.server 8080     # then open http://localhost:8080

It needs a web server (not a double-click) and the internet, for three.js 0.170.0 from jsDelivr.

## Remake the 3D files

    cd blender && python3.13 -m venv .venv && .venv/bin/pip install -r requirements.txt    # bpy 5.3.1 needs Python 3.13
    .venv/bin/python render.py 1080 810 40 close,front Em    # still pictures, into blender/out/
    .venv/bin/python anim.py                                 # web/moves.json, from the saved poses
    for c in Em Am C G D; do .venv/bin/python bake.py $c; done   # light for each chord (about 3 minutes each on 2 cores)

`solve.py` finds a new pose: `solve.py G 1.5` (chord, then how hard to keep the wrist straight). It writes to
`poses/` straight away, so commit first. Saved poses used: Em, Am and C with 0.8, G with 1.5, D with `solve_d.py D 3`.

## Traps

1. **`hand.json` and the five `hand_*.jpg` are one set.** The picture layout is worked out from the Em pose. Change that
   pose or the mesh and every `hand_*.jpg` must be baked again, or the skin looks scrambled.
2. Never name a script `inspect.py` (or any Python standard library name). Blender crashes on import.
3. Nail faces must point outwards, or they bake black.
4. Units: scripts work in mm, the page in units of 100 mm. x = 0 is the nut and the body is at minus x. +y is towards
   the low E string. +z is towards the audience.
5. String numbers: 1 is the high E, 6 is the low E. The app's own chord arrays run low E to high E.
6. `body_*.jpg` needs `flipY = false`; `hand_*.jpg` does not.

## Add a chord

1. Add it to `CH` in `blender/chords.py` and `blender/solve.py` (string, x in mm from the nut, fret).
2. Run `solve.py`, look at `render.py` pictures from the front, the player's side and behind the neck.
3. Add it to `C` in `anim.py`, run that, then bake the new chord.
4. Add it to `NAMES` and `CH` in the page.

Barre chords (F) and four-finger chords need new solver code: it presses one string with each fingertip and only uses
the first three fingers. G7 needs only the present three.
