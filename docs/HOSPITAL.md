# The hospital page

A page of its own where someone walks one of the two hospitals (`general-hospital`, `teaching-hospital`), stops at a
patient, and works the same bedside view (docs/BEDSIDE.md) and the same operations (docs/PROCEDURE.md) as everywhere
else. Nothing clinical is decided here: the world draws and moves, the engine does the rest.

```
npx tsx --conditions=source packages/web/scripts/hospital-page.ts --out /tmp/hospital
```

builds a folder: `index.html`, the program, both hospitals with their catalogs, the list of patients, their
cases in a few files fetched when someone opens one, and one page per operation. It reads `packages/content` only, leaves the
recorded answer path out, and never reads `local-assets/`.

## Who is where

`src/hospital/rounds.ts`. Every bed space says which case settings it takes. The hospital opens full, the patients with
an operation among them. Anyone else is admitted on request, in place of a patient nobody has started on. What was done
with a patient stays with them (in the page's storage) until they are started again.

## Playing

| | Walk | Look | Use | Patients | Map | Menu |
|---|---|---|---|---|---|---|
| Keyboard, mouse | W A S D, Shift | click, then move; or drag | E or click | P | M | Esc |
| Touch | the round pad | drag the picture | tap the prompt | button | button | button |
| Controller | left stick | right stick | A | Y | View | Start |

One controller plays beside the keyboard as the same person. A second one joins as a second person when its holder
presses A, and the picture splits in two. "Two players" in the menu hands a single controller to the second person.
Once a patient or an operation is open it fills the picture, and both controllers work there (bedside/pad.ts). Doors
open by themselves. A button held while a window opens does nothing in that window until it has come up.

`src/hospital/walk-pads.ts` reads the controllers; the world takes sticks through `WorldApi.steer` and a second player
through `WorldApi.second` (`src/world/guest.ts`).

## How it looks

`createWorld({ look: "lifelike" })` draws the same facilities — the same walls, doors, colliders, placements and sizes —
as real rooms. The voxel look stays the default everywhere else.

- `lifelike/surfaces.ts`: each catalog material as what it stands for (plaster, sheet vinyl, tile, wall guard, timber,
  steel, grass…), worked out in the shader from where a point is in the world. No image is loaded.
- `lifelike/rooms.ts`, `walls.ts`: a suspended ceiling with light panels, shafts under the skylights, skirting, handrails,
  door frames and leaves, bed-head lights, pictures.
- `lifelike/equipment.ts`: the equipment from the same catalog parts, as wheels, tubes, discs, scanner rings, folding
  curtains, cushions and leaves, with every edge eased. Sizes and screens do not change.
- `lifelike/finish.ts`: light in high dynamic range, contact shading, a little glow, a filmic curve.
- A computer that draws in software, or falls behind, gets a plainer picture at once (`Stage.draw`).

## Checks

`src/hospital/*.test.ts` (every bed of both hospitals, every case; the controllers), and `e2e/hospital-page.spec.ts` in
a real browser: walk to a patient, examine them and walk on; a controller opens and works an operation; two people on a
divided picture; the stairs and the lift; a phone. The controllers there are simulated.
