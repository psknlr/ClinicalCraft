# The laparoscopic view without a browser

Renders and plays the lifelike laparoscopic view (`packages/web/src/laparoscopy`) in node: a headless-gl WebGL2
context under Xvfb, and the stand-alone operation page in jsdom, worked by real pointer events. Software
rendering: right for looking at pictures and for playing an operation through, never for judging speed.

Once, outside this repository (its dependencies stay as they are):

```bash
mkdir -p /tmp/offscreen && cd /tmp/offscreen && npm init -y && npm i gl@9.0.0-rc.10 jsdom@31 pngjs@7
```

Then, from the repository root (needs `xvfb-run`):

```bash
export CC_OFFSCREEN=/tmp/offscreen PAGE=/tmp/operation.html W=1200 H=750
node packages/web/scripts/build-surgery-showcase.mjs --case <case.json> --model <anatomy.glb> --out $PAGE   # --model is optional
scripts/preview/laparoscopy/run.sh scripts/preview/laparoscopy/stages.ts /tmp 6,16,28,34    # stills after so many reference steps
```

`page.ts` is the harness: `run(seconds)`, `pointer(type, x, y)`, `click(selector)`, `still(file)`, and `view()` —
`hitAt(x, y)` (what is under a point), `tubeAt(handle, u)` (where a duct or vessel is on the canvas), `regionOf(hit)`.

## The demonstration film of Case 126

`film.sh out.mp4` plays the operation once from start to finish (`film-script.ts`: real clicks and pointer moves, so
nothing the page cannot do), draws every frame at 1080p, and adds captions and the page's own instrument sounds. About
an hour on four cores without a graphics card. `run.sh film.ts plan 12,33.5` keeps stills at those seconds instead.

```bash
OUT=/tmp/film scripts/preview/laparoscopy/film.sh /tmp/case-126-operation-demo.mp4
```
