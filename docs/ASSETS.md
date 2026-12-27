# Local-only assets

Some content cannot (or should not) live in a public repository:

| asset | why local-only | source |
|---|---|---|
| SMZL case figures `fig1`–`fig7` and the source PDF | © original rights holders (Chinese Medical Association journal) — local teaching use only | Virtual Patient V4 package |
| CMCR original 20 cases: 20 PDFs and 24 figures downloaded; 17 PDFs and 21 figures approved for display | © original rights holders — local teaching use only | The user's own copy of the CMCR corpus; [installation and source mapping](CMCR_CASES.md) |
| CMCR additional cases (57 in the library of the 105 reports selected): 105 PDFs, 101 figures and 9 tables downloaded; for the cases in the library the media review approves 42 figures and 1 PDF, and only those are installed | © original rights holders — local teaching use only | The user's own copy of the CMCR corpus; [installation and review boundaries](CMCR_105_CASES.md) |
| Anatomy model (`anatomy.glb.gz`, 25 MB) + organ catalog | size (Z-Anatomy / BodyParts3D, CC BY-SA 4.0 — attribution kept) | Virtual Patient V4 package |

## Install

```bash
# from the merged V4 html, the .part01/.part02 files, or the two zip archives
clinicalcraft import-v4 "Virtual_Patient_V4(1).html"
clinicalcraft import-v4 Virtual_Patient_V4_Part1.zip Virtual_Patient_V4_Part2.zip
```

(From a repository checkout, `clinicalcraft` is `npm run cc --`.) Zip
archives are read defensively: at most 16 html/`.partNN` entries, 128 MiB per
entry and 256 MiB inflated across all archives, and entries whose data overlap
(one compressed stream listed several times) are rejected. The
importer checks the V4 SHA-256 when the full file can be reconstructed (a
mismatch is only a warning), then writes (default destination
`${CLINICALCRAFT_HOME:-~/.clinicalcraft}/assets`, or `--dest assets/local` inside a repo checkout):

```
<dest>/anatomy/anatomy.glb.gz
<dest>/anatomy/catalog.json
<dest>/cases/smzl-lung-adeno/fig1.png … fig7.png
<dest>/cases/smzl-lung-adeno/source_case_report.pdf
<dest>/manifest.json            # sha256 of every file
```

CMCR case media come from the user's own download, never from the network:
`node scripts/install-cmcr-assets.mjs "<download directory>" [cmcr-20|cmcr-105] [--dry-run]`
copies only the files the collection's cases list (for `cmcr-105`, only those the
media review approves, with a matching checksum) into `assets/local/cases/cmcr-<articleId>/`,
refuses withdrawn files and copies nothing unless every file passes; `--dry-run`
only checks. See [CMCR_CASES.md](CMCR_CASES.md) and [CMCR_105_CASES.md](CMCR_105_CASES.md).

## Serving

Every front-end resolves local assets through one URL scheme:
`/local-assets/anatomy/anatomy.glb.gz`, `/local-assets/cases/<caseId>/<file>`.

* `clinicalcraft serve` and the Vite dev server (plugin in `packages/web/vite.config.ts`)
  search `assets/local/` (repo checkout) then `${CLINICALCRAFT_HOME:-~/.clinicalcraft}/assets/`.
  Only passive types are served (png, jpg/jpeg, webp, gif, pdf, json, gz, glb, mp3, mp4,
  webm), every non-PDF one with a sandboxing `Content-Security-Policy`: an SVG, HTML or
  script file in an asset directory (e.g. from an untrusted checkout) would otherwise run
  with the app's origin. The standalone build embeds the same types only, and the journal
  opens the source PDF only when it is served as `application/pdf`.
* The standalone single-file build (`npm run build:standalone`) embeds them
  only if they are present in the repository's `assets/local/` at build time
  (`~/.clinicalcraft/assets` is not read). Never commit or publish such a
  build; `npm run build:standalone -w @clinicalcraft/web -- --no-local-assets`
  makes one without them.
* Missing assets → the UI shows a placeholder explaining how to import them;
  the case remains fully playable (report text is always available).

## Equipment models (GLB/glTF)

An equipment type may name a 3D model (EMBODIED §11; schema in
`packages/core/src/schema/facility.ts`, rendering rules in
docs/FACILITIES.md "Equipment models"):

```json
"model": {
  "uri": "models/icu-bed.glb",
  "sha256": "<64 lowercase hex>",
  "scale": 1,
  "offset": [0, 0, 0],
  "rot": 0,
  "license": "CC-BY-4.0",
  "attribution": { "en": "ICU bed by A. Author (source URL), scaled to 1 m units", "zh-CN": "ICU 病床模型，作者 A. Author（来源链接），已按米制缩放" },
  "source": { "name": "A. Author on Example3D", "url": "https://example.org/icu-bed", "version": "v2", "retrieved": "2026-10-30", "changes": "re-meshed, scaled to metres" },
  "use": "cleared"
}
```

* **Files are local-only by default.** Put them in `assets/local/models/`
  (repo checkout, git-ignored) or `${CLINICALCRAFT_HOME:-~/.clinicalcraft}/assets/models/`;
  a relative `uri` resolves under `/local-assets/` (served by
  `clinicalcraft serve` and the Vite dev server, `.glb` only). Commit a model
  only when its licence allows redistribution, and never commit one without
  the licence and attribution recorded in the catalog. Prefer single-file
  `.glb` (a `.gltf` with external buffers or images is not served).
* **Built-in models.** Every built-in equipment type ships a model
  (`packages/content/assets/models`, MIT, built from the types' voxel parts by
  `scripts/blender/build.py`: docs/BLENDER.md; a unit test keeps it so) — the
  handheld items too (audit 2026-11-12 P2-12): the medication box, and the blood
  specimen tube, the first built-in model with layers for its looks (`sample`
  and `label`, drawn once it is filled and labelled at the bedside). Both
  `clinicalcraft serve` and the Vite dev server search the built-in content's
  `assets/` last, so a local or pack copy overrides one; a unit test checks
  that every built-in model is pinned, cleared and passes the inspector. The
  standalone single file draws voxels (models are served files).
* **A content pack's own assets.** `clinicalcraft serve` also searches each
  content directory's `assets/` folder (after the local folders, so a local
  copy overrides a pack's), with the same passive types and sandbox: a pack
  that ships `content/assets/models/sc-hybrid-table.glb` references it as
  `"uri": "models/sc-hybrid-table.glb"`. Only `cleared` models belong there.
  Prefix file names with the pack's type ids (packs share one namespace).
* **Licence and attribution.** `license` is an SPDX id (`CC0-1.0`,
  `CC-BY-4.0`, `MIT`, …) or the licence text; "unknown", "none",
  "proprietary" and the like are rejected by the inspector. CC-BY-style
  licences need `attribution` (author, source, changes) in both languages.
* **Sources and use status.** `source` records where the file came from
  (`name`, and `url` or DOI, `version`, `retrieved` as YYYY-MM-DD,
  `changes`), enough to find the exact release again. `use` is one of:

  | `use` | meaning | the inspector |
  |---|---|---|
  | `cleared` | the licence allows redistribution and this use; its conditions (attribution, share-alike…) are recorded | passes (warns when the licence is non-commercial: "cleared" then holds only where every use is non-commercial) |
  | `research-only` | non-commercial, scientific-research or custom terms | warns: keep the file local, out of commits, content packs and published builds |
  | `pending` | licence, release identity, third-party parts or access terms not checked yet | **error** — clear it before the model ships |

  A reference without `use` (or with `use` but no `source`) is noted (info).
  "Use status" is not "approval": approvals gate actions (GLOSSARY).
  docs/BLENDER.md lists the 3D sources surveyed for ClinicalCraft with the
  status each starts from.
* **Hashes.** Pin `sha256` (the inspector prints it). The web renderer
  checks it with WebCrypto and keeps the voxel parts on a mismatch, so a
  replaced file is never loaded silently.
* **Units and fit.** glTF is metres, +Y up; the model's front should face +Z
  like the voxel parts. The renderer scales it by `scale` (a number or
  `[x, y, z]`; without it: a uniform fit inside the footprint), turns it by
  `rot` (degrees about Y), centres its bounding box on the footprint, stands
  it on the floor and moves it by `offset` (m, in the equipment's frame).
  The collider stays the footprint, the interaction the equipment type's.
  A model built in place (in the type's frame, as `scripts/blender` does)
  takes `scale: 1` and the `offset` of its own bounding box — centre x, z
  and bottom y — so a ceiling pendant stays at the ceiling.
* **Screens.** Named `screen` parts keep drawing their display (vitals,
  PACS, checklists) over a loaded model, at the part's front face: leave it
  clear. The voxel housing behind the display is hidden with the other parts.
* **Extensions.** Loaded: `EXT_meshopt_compression` (MeshoptDecoder),
  `KHR_mesh_quantization`, `KHR_texture_transform`, `KHR_materials_*`,
  `KHR_lights_punctual`, `EXT_texture_webp`/`avif`,
  `EXT_mesh_gpu_instancing`. `KHR_draco_mesh_compression` only when the
  world is given a DRACO decoder path (`WorldOptions.models.dracoPath`);
  `KHR_texture_basisu` is not supported. A model that needs an unsupported
  extension, fails to load or is missing falls back to the voxel parts (the
  world lists it in its warnings).
* **Compression and the CSP.** The meshopt and DRACO decoders compile
  WebAssembly. The meshopt decoder is imported only when a model declares
  `EXT_meshopt_compression`, so a world without such models never compiles
  WebAssembly; under `clinicalcraft serve`'s strict policy
  (`script-src 'self'`, no `'wasm-unsafe-eval'`) a meshopt- or
  DRACO-compressed model falls back to its voxel parts. Prefer uncompressed
  or `KHR_mesh_quantization` GLBs — equipment models are small.

### Inspecting a model

```bash
clinicalcraft assets inspect assets/local/models/icu-bed.glb
clinicalcraft assets inspect assets/local/models/icu-bed.glb --type icu-bed   # check against the catalog reference
clinicalcraft assets inspect model.glb --json
```

The inspector is pure Node (no renderer; core `parseGlb` /
`checkModelReference`): GLB header and chunks (or a `.gltf` JSON document),
the asset's generator and copyright, counts (scenes, nodes, meshes,
primitives, triangles, vertices, materials, textures, images, animations,
skins), the bounding box from the POSITION accessors' min/max through the
default scene's node transforms, the model's layers (nodes named
`layer:<id>`, BLENDER.md "Layers"), extensions used and required, and the
file's SHA-256. With `--type` it checks the type's `model` reference: a
usable licence (error) and attribution for CC-BY (warning), the pinned hash
(missing: warning; different: error), required extensions the renderer
cannot load (error), and the size of the model as placed against the
footprint (more than 25 % off: warning; more than twice or half: error — e.g.
a model authored in centimetres; without `scale`, the fitted factor is
reported and very different proportions warn; a footprint axis under 5 cm is
an aim allowance — a scalpel lying flat in a 3 cm-high footprint — where only
a larger model is flagged). It also checks the use status and the source,
and the layers against the type's looks (FACILITIES.md "A look for each
state"): one a look shows and the model lacks is an error, one no look shows a
warning (it is never drawn).
Exit code 1 on any error.
`--draco` assumes a configured DRACO decoder.

Tests generate their models in code (`encodeGlb` in core); no binary model
is committed.

To look at a model rather than measure it, `node scripts/preview/render.mjs
models …` draws it as the web world does, in headless Chromium (BLENDER.md
"Looking at the result").

## Bundled: the bedside's body

`packages/web/src/bedside/human.bin` (1.5 MB, in the repository) is one human body: the base mesh, a selection of shape
targets and the rig of [MakeHuman](https://github.com/makehumancommunity/makehuman), whose core assets are released under
CC0 1.0 (public domain). `scripts/people/build-human.mjs` packs it. Everything else at the bedside (skin, hair, cloth, room,
instruments, sounds) is generated by this project's own code; there are no downloaded textures or recordings.
